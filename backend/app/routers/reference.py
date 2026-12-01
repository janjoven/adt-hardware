"""Read-only reference data: POS profiles, item groups. (Customers live in routers/customers.py.)"""

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import ItemGroup, PosProfile
from app.schemas.catalog import ItemGroupOut
from app.schemas.customer import PosProfileOut

router = APIRouter(tags=["reference"])


@router.get("/pos-profiles", response_model=list[PosProfileOut])
async def list_pos_profiles(session: AsyncSession = Depends(get_session)):
    return (await session.scalars(select(PosProfile).order_by(PosProfile.name))).all()


@router.get("/item-groups", response_model=list[ItemGroupOut])
async def list_item_groups(session: AsyncSession = Depends(get_session)):
    return (await session.scalars(select(ItemGroup).order_by(ItemGroup.sort_order))).all()
