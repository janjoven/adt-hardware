from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_app_settings, require_manager
from app.models import AppSettings, PosProfile
from app.erpnext.client import ErpClient, ErpCredentials, ErpError
from app.erpnext.sync import credentials
from app.schemas.settings import ConnectionCheck, ConnectionTestIn, ConnectionTestOut, SettingsOut, SettingsUpdate
from app.services.crypto import encrypt
from app.services.money import CURRENCY

router = APIRouter(prefix="/settings", tags=["settings"])


def to_out(cfg: AppSettings) -> SettingsOut:
    cur = CURRENCY[cfg.currency]
    return SettingsOut(
        mode=cfg.mode,
        site_url=cfg.site_url,
        api_key_hint=f"…{cfg.api_key[-4:]}" if cfg.api_key else "",
        has_api_secret=bool(cfg.api_secret_enc),
        company=cfg.company,
        warehouse=cfg.warehouse,
        currency=cfg.currency,
        pos_profile=cfg.pos_profile,
        pos_opening_entry=cfg.pos_opening_entry,
        vat_account=cfg.vat_account,
        currency_symbol=cur["sym"],
        quick_denoms=cur["denoms"],
    )


@router.get("", response_model=SettingsOut)
async def get_settings(cfg: AppSettings = Depends(get_app_settings)):
    return to_out(cfg)


@router.put("", response_model=SettingsOut, dependencies=[Depends(require_manager)])
async def update_settings(
    body: SettingsUpdate,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
):
    changes = body.model_dump(exclude_unset=True)

    if "api_secret" in changes:
        cfg.api_secret_enc = encrypt(changes.pop("api_secret") or "")
    if "site_url" in changes:
        changes["site_url"] = str(changes["site_url"] or "").rstrip("/")
    if "pos_profile" in changes:
        profile = await session.get(PosProfile, changes["pos_profile"])
        if profile is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown POS profile {changes['pos_profile']!r}")
        # Legacy PROFILE_WH behaviour: switching profile switches warehouse unless one is given.
        changes.setdefault("warehouse", profile.warehouse)

    for key, value in changes.items():
        setattr(cfg, key, value)

    if cfg.mode == "live" and not (cfg.site_url and cfg.api_key and cfg.api_secret_enc):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Live mode needs site_url, api_key and api_secret."
        )

    await session.commit()
    await session.refresh(cfg)
    return to_out(cfg)


@router.post("/test-connection", response_model=ConnectionTestOut, dependencies=[Depends(require_manager)])
async def test_connection(body: ConnectionTestIn | None = None, cfg: AppSettings = Depends(get_app_settings)):
    """Log in to ERPNext with the given (or stored) token and check the configured records exist."""
    stored = credentials(cfg)
    body = body or ConnectionTestIn()
    creds = ErpCredentials(
        site_url=(str(body.site_url).rstrip("/") if body.site_url else "") or stored.site_url,
        api_key=(body.api_key or "").strip() or stored.api_key,
        api_secret=(body.api_secret or "").strip() or stored.api_secret,
    )
    if not creds.complete:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Site URL, API key and API secret are all needed.")

    checks: list[ConnectionCheck] = []
    user = ""
    async with ErpClient(creds) as client:
        try:
            user = await client.logged_user()
            checks.append(ConnectionCheck(label="Token login", ok=True, detail=f"Logged in as {user}"))
        except ErpError as e:
            checks.append(ConnectionCheck(label="Token login", ok=False, detail=str(e)))
        else:
            for doctype, name in (("Company", cfg.company), ("Warehouse", cfg.warehouse), ("POS Profile", cfg.pos_profile)):
                try:
                    await client.get_doc(doctype, name)
                    checks.append(ConnectionCheck(label=doctype, ok=True, detail=name))
                except ErpError as e:
                    detail = f"{name!r} not found in ERPNext" if e.status == 404 else str(e)
                    checks.append(ConnectionCheck(label=doctype, ok=False, detail=detail))
    return ConnectionTestOut(ok=all(c.ok for c in checks), site_url=creds.site_url, user=user, checks=checks)
