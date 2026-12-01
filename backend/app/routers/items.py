from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_app_settings, require_manager
from app.erpnext.mappers import build_item_doc
from app.models import AppSettings, Item, ItemGroup
from app.schemas.catalog import BarcodeOut, ItemCreate, ItemOut, ItemSort, ItemUpdate, NextSkuOut
from app.services.codes import generate_ean13, next_sku
from app.services.sync_queue import enqueue

router = APIRouter(prefix="/items", tags=["items"])

# Legacy behaviour: non-stock (service) items show 999 available.
NON_STOCK_QTY = 999


def _escape_like(q: str) -> str:
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("", response_model=list[ItemOut])
async def list_items(
    q: str = "",
    group: str | None = None,
    in_stock: bool = False,
    sort: ItemSort = "default",
    limit: int = Query(500, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_session),
):
    stmt = select(Item)
    if group and group != "All":
        stmt = stmt.where(Item.item_group == group)
    if in_stock:
        stmt = stmt.where(Item.actual_qty > 0)
    if q.strip():
        pattern = f"%{_escape_like(q.strip())}%"
        haystack = func.concat_ws(
            " ",
            Item.item_name,
            Item.item_code,
            func.coalesce(Item.barcode, ""),
            Item.brand,
            Item.item_group,
            Item.bin_location,
        )
        stmt = stmt.where(haystack.ilike(pattern, escape="\\"))

    order = {
        "name_asc": [Item.item_name.asc()],
        "price_asc": [Item.standard_rate.asc()],
        "price_desc": [Item.standard_rate.desc()],
        "stock_asc": [Item.actual_qty.asc()],
    }.get(sort, [])
    # Tie-break / default: newest items first, then original seed order.
    stmt = stmt.order_by(*order, Item.created_at.desc(), Item.seq.asc()).limit(limit).offset(offset)
    return (await session.scalars(stmt)).all()


@router.get("/next-sku", response_model=NextSkuOut)
async def get_next_sku(group: str, session: AsyncSession = Depends(get_session)):
    grp = await session.get(ItemGroup, group)
    codes = (await session.scalars(select(Item.item_code))).all()
    return NextSkuOut(item_code=next_sku(grp.sku_prefix if grp else "HW", list(codes)))


@router.get("/new-barcode", response_model=BarcodeOut)
async def get_new_barcode(session: AsyncSession = Depends(get_session)):
    return BarcodeOut(barcode=await _unique_barcode(session))


@router.get("/by-barcode/{barcode}", response_model=ItemOut)
async def get_by_barcode(barcode: str, session: AsyncSession = Depends(get_session)):
    item = await session.scalar(select(Item).where(Item.barcode == barcode.strip()))
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"No item with barcode {barcode}")
    return item


@router.get("/{item_code}", response_model=ItemOut)
async def get_item(item_code: str, session: AsyncSession = Depends(get_session)):
    return await _get_or_404(session, item_code)


@router.post("", response_model=ItemOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_manager)])
async def create_item(
    body: ItemCreate,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
):
    await _require_group(session, body.item_group)

    dup = await session.scalar(select(Item.item_code).where(func.lower(Item.item_code) == body.item_code.lower()))
    if dup:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f'Duplicate item_code "{body.item_code}". Use Auto-SKU to generate a unique code.',
        )
    barcode = body.barcode or await _unique_barcode(session)
    await _require_free_barcode(session, barcode)

    item = Item(
        item_code=body.item_code,
        barcode=barcode,
        item_name=body.item_name,
        item_group=body.item_group,
        brand=body.brand or "Generic",
        stock_uom=body.stock_uom,
        standard_rate=body.standard_rate,
        valuation_rate=body.valuation_rate,
        actual_qty=body.opening_stock if body.is_stock_item else NON_STOCK_QTY,
        reorder_level=body.reorder_level,
        bin_location=body.bin_location or "Aisle A-05",
        is_stock_item=body.is_stock_item,
        description=body.description,
        erp_sync_status="Queued",
    )
    session.add(item)
    await session.flush()
    enqueue(
        session,
        doctype="Item",
        method="POST",
        ref_id=item.item_code,
        label=f"{item.item_name} ({item.item_code})",
        payload=build_item_doc(item, cfg),
    )
    await session.commit()
    await session.refresh(item)
    return item


@router.patch("/{item_code}", response_model=ItemOut, dependencies=[Depends(require_manager)])
async def update_item(
    item_code: str,
    body: ItemUpdate,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
):
    item = await _get_or_404(session, item_code)
    changes = body.model_dump(exclude_unset=True)
    if not changes:
        return item

    if "item_group" in changes:
        await _require_group(session, changes["item_group"])
    if "barcode" in changes:
        changes["barcode"] = (changes["barcode"] or "").strip() or None
        if changes["barcode"] and changes["barcode"] != item.barcode:
            await _require_free_barcode(session, changes["barcode"])
    for key in ("item_name", "brand", "stock_uom", "description"):
        if key in changes and changes[key] is not None:
            changes[key] = changes[key].strip()
    if "bin_location" in changes:
        changes["bin_location"] = (changes["bin_location"] or "").strip() or "Aisle A-01"

    for key, value in changes.items():
        setattr(item, key, value)
    item.erp_sync_status = "Queued"
    await session.flush()

    enqueue(
        session,
        doctype="Item",
        method="PUT",
        ref_id=item.item_code,
        label=f"Updated {item.item_name}",
        payload=build_item_doc(item, cfg),
    )
    await session.commit()
    await session.refresh(item)
    return item


async def _get_or_404(session: AsyncSession, item_code: str) -> Item:
    item = await session.get(Item, item_code)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Item {item_code} not found")
    return item


async def _require_group(session: AsyncSession, name: str) -> None:
    if await session.get(ItemGroup, name) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown item_group {name!r}")


async def _require_free_barcode(session: AsyncSession, barcode: str) -> None:
    owner = await session.scalar(select(Item.item_code).where(Item.barcode == barcode))
    if owner:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Barcode {barcode} is already used by {owner}")


async def _unique_barcode(session: AsyncSession) -> str:
    for _ in range(20):
        code = generate_ean13()
        if not await session.scalar(select(Item.item_code).where(Item.barcode == code)):
            return code
    raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Could not allocate a unique barcode")
