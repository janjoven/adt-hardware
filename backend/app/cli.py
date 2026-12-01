"""Admin commands, run inside the api container.

  docker compose exec api python -m app.cli create-user admin --role manager --name "Store Manager"
  docker compose exec api python -m app.cli reset-password admin
  docker compose exec api python -m app.cli list-users
"""

import argparse
import asyncio
import getpass
import sys

from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import User
from app.services.auth import hash_password


def _ask_password() -> str:
    pw = getpass.getpass("Password (min 6 chars): ")
    if len(pw) < 6:
        sys.exit("Password too short.")
    if getpass.getpass("Repeat password: ") != pw:
        sys.exit("Passwords don't match.")
    return pw


async def create_user(username: str, name: str, role: str, password: str | None) -> None:
    username = username.strip().lower()
    async with SessionLocal() as s:
        if await s.scalar(select(User.id).where(func.lower(User.username) == username)):
            sys.exit(f"User {username!r} already exists. Use reset-password.")
        s.add(User(username=username, full_name=name, role=role, password_hash=hash_password(password or _ask_password())))
        await s.commit()
    print(f"Created {role} {username!r}.")


async def reset_password(username: str, password: str | None) -> None:
    async with SessionLocal() as s:
        user = await s.scalar(select(User).where(func.lower(User.username) == username.strip().lower()))
        if user is None:
            sys.exit(f"No user {username!r}.")
        user.password_hash = hash_password(password or _ask_password())
        user.is_active = True
        await s.commit()
    print(f"Password reset for {user.username!r}.")


async def list_users() -> None:
    async with SessionLocal() as s:
        for u in (await s.scalars(select(User).order_by(User.username))).all():
            print(f"{u.id:>4}  {u.username:<20} {u.role:<8} {'active' if u.is_active else 'disabled':<8} {u.full_name}")


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-user")
    c.add_argument("username")
    c.add_argument("--name", default="")
    c.add_argument("--role", choices=["cashier", "manager"], default="cashier")
    c.add_argument("--password", help="omit to be prompted")
    r = sub.add_parser("reset-password")
    r.add_argument("username")
    r.add_argument("--password", help="omit to be prompted")
    sub.add_parser("list-users")
    a = p.parse_args()

    if a.cmd == "create-user":
        asyncio.run(create_user(a.username, a.name, a.role, a.password))
    elif a.cmd == "reset-password":
        asyncio.run(reset_password(a.username, a.password))
    else:
        asyncio.run(list_users())


if __name__ == "__main__":
    main()
