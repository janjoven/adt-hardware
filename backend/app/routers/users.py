"""Manager-only: cashier accounts."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import require_manager
from app.models import User
from app.schemas.auth import UserCreate, UserOut, UserUpdate
from app.services.auth import hash_password

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_model=list[UserOut])
async def list_users(_: User = Depends(require_manager), session: AsyncSession = Depends(get_session)):
    return (await session.scalars(select(User).order_by(User.is_active.desc(), User.username))).all()


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(body: UserCreate, _: User = Depends(require_manager), session: AsyncSession = Depends(get_session)):
    username = body.username.strip().lower()
    if await session.scalar(select(User.id).where(func.lower(User.username) == username)):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Username {username!r} is taken.")
    user = User(username=username, full_name=body.full_name.strip(), password_hash=hash_password(body.password), role=body.role)
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


@router.patch("/{user_id}", response_model=UserOut)
async def update_user(
    user_id: int,
    body: UserUpdate,
    me: User = Depends(require_manager),
    session: AsyncSession = Depends(get_session),
):
    user = await session.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found.")
    changes = body.model_dump(exclude_unset=True)
    if user.id == me.id and (changes.get("is_active") is False or changes.get("role") == "cashier"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "You can't deactivate or demote yourself.")
    if "password" in changes:
        password = changes.pop("password")
        if password:
            user.password_hash = hash_password(password)
    if "full_name" in changes:
        changes["full_name"] = (changes["full_name"] or "").strip()
    for key, value in changes.items():
        if value is not None:
            setattr(user, key, value)
    await session.commit()
    await session.refresh(user)
    return user
