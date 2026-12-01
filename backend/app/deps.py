from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import AppSettings, Shift, User
from app.services.auth import decode_token

_bearer = HTTPBearer(auto_error=False)


async def get_app_settings(session: AsyncSession = Depends(get_session)) -> AppSettings:
    cfg = await session.get(AppSettings, 1)
    if cfg is None:
        raise HTTPException(status_code=500, detail="Settings row missing; run `alembic upgrade head`.")
    return cfg


async def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    session: AsyncSession = Depends(get_session),
) -> User:
    user_id = decode_token(creds.credentials) if creds else None
    user = await session.get(User, user_id) if user_id else None
    if user is None or not user.is_active:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED, "Please log in.", headers={"WWW-Authenticate": "Bearer"}
        )
    return user


async def require_manager(user: User = Depends(get_current_user)) -> User:
    if user.role != "manager":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only a manager can do this.")
    return user


async def open_shift_for(session: AsyncSession, user: User) -> Shift | None:
    return await session.scalar(select(Shift).where(Shift.user_id == user.id, Shift.status == "open"))


async def require_open_shift(
    user: User = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> Shift:
    shift = await open_shift_for(session, user)
    if shift is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "No open shift. Count the opening cash to start one.")
    return shift
