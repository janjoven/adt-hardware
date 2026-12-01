"""Cashier login, current session, and shifts (opening / closing cash counts)."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_app_settings, get_current_user, open_shift_for, require_manager, require_open_shift
from app.models import AppSettings, Shift, User
from app.schemas.auth import LoginIn, LoginOut, MeOut, ShiftCloseIn, ShiftOpenIn, ShiftOut, UserOut
from app.services.auth import (
    DUMMY_HASH,
    clear_login_failures,
    create_token,
    login_blocked,
    record_login_failure,
    verify_password,
)
from app.services.shifts import close_shift, open_shift, shift_out

router = APIRouter(tags=["auth"])


@router.post("/auth/login", response_model=LoginOut)
async def login(body: LoginIn, session: AsyncSession = Depends(get_session)):
    username = body.username.strip().lower()
    if login_blocked(username):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many wrong passwords. Wait 5 minutes and try again.")
    user = await session.scalar(select(User).where(func.lower(User.username) == username))
    ok = verify_password(body.password, user.password_hash if user else DUMMY_HASH)
    if not (user and ok and user.is_active):
        record_login_failure(username)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong username or password.")
    clear_login_failures(username)
    shift = await open_shift_for(session, user)
    return LoginOut(
        token=create_token(user.id, user.role),
        user=UserOut.model_validate(user),
        # An unclosed shift (closed browser, expired token) resumes without a new cash count.
        shift=await shift_out(session, shift) if shift else None,
    )


@router.get("/auth/me", response_model=MeOut)
async def me(user: User = Depends(get_current_user), session: AsyncSession = Depends(get_session)):
    shift = await open_shift_for(session, user)
    return MeOut(user=UserOut.model_validate(user), shift=await shift_out(session, shift) if shift else None)


@router.post("/shifts/open", response_model=ShiftOut, status_code=status.HTTP_201_CREATED)
async def start_shift(
    body: ShiftOpenIn,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
):
    shift = await open_shift(session, user, cfg, body.opening_cash)
    await session.commit()
    return await shift_out(session, shift)


@router.get("/shifts/current", response_model=ShiftOut)
async def current_shift(shift: Shift = Depends(require_open_shift), session: AsyncSession = Depends(get_session)):
    return await shift_out(session, shift)


@router.post("/shifts/close", response_model=ShiftOut)
async def end_shift(
    body: ShiftCloseIn,
    shift: Shift = Depends(require_open_shift),
    session: AsyncSession = Depends(get_session),
):
    """Count the drawer and close the shift. The client logs out afterwards."""
    closed = await close_shift(session, shift.id, body.closing_cash, body.note)
    out = await shift_out(session, closed)
    await session.commit()
    return out


@router.get("/shifts", response_model=list[ShiftOut], dependencies=[Depends(require_manager)])
async def list_shifts(limit: int = Query(50, ge=1, le=500), session: AsyncSession = Depends(get_session)):
    rows = (
        await session.execute(
            select(Shift, User).outerjoin(User, User.id == Shift.user_id).order_by(Shift.id.desc()).limit(limit)
        )
    ).all()
    return [await shift_out(session, s, (u.full_name or u.username) if u else "—") for s, u in rows]


@router.post("/shifts/{shift_id}/close", response_model=ShiftOut, dependencies=[Depends(require_manager)])
async def force_close_shift(shift_id: int, body: ShiftCloseIn, session: AsyncSession = Depends(get_session)):
    """Manager closes a shift a cashier left open, with the manager's own cash count."""
    closed = await close_shift(session, shift_id, body.closing_cash, body.note or "Closed by manager")
    out = await shift_out(session, closed)
    await session.commit()
    return out
