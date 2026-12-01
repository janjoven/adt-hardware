"""Cashier passwords (scrypt, stdlib) and session tokens (JWT, HS256 with JWT_SECRET)."""

import base64
import hashlib
import hmac
import os
import time
from datetime import datetime, timedelta, timezone

import jwt

from app.config import settings

TOKEN_HOURS = 14  # one long shift; the cashier logs in again after that
_SCRYPT = {"n": 2**14, "r": 8, "p": 1, "dklen": 32}

# Failed logins per username: after 5 within 5 minutes, refuse for the rest of the window.
_FAILS: dict[str, list[float]] = {}
MAX_FAILS = 5
FAIL_WINDOW = 300


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(digest).decode()


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_b64, digest_b64 = stored.split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    digest = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt_b64), **_SCRYPT)
    return hmac.compare_digest(digest, base64.b64decode(digest_b64))


# A hash to check against when the username doesn't exist, so timing doesn't reveal valid names.
DUMMY_HASH = hash_password("not-a-real-password")


def create_token(user_id: int, role: str) -> str:
    now = datetime.now(timezone.utc)
    claims = {"sub": str(user_id), "role": role, "iat": now, "exp": now + timedelta(hours=TOKEN_HOURS)}
    return jwt.encode(claims, settings.jwt_secret, algorithm="HS256")


def decode_token(token: str) -> int | None:
    """User id from a valid token, else None."""
    try:
        claims = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"], options={"require": ["sub", "exp"]})
        return int(claims["sub"])
    except (jwt.PyJWTError, ValueError):
        return None


def login_blocked(username: str) -> bool:
    now = time.monotonic()
    recent = [t for t in _FAILS.get(username, []) if now - t < FAIL_WINDOW]
    _FAILS[username] = recent
    return len(recent) >= MAX_FAILS


def record_login_failure(username: str) -> None:
    _FAILS.setdefault(username, []).append(time.monotonic())


def clear_login_failures(username: str) -> None:
    _FAILS.pop(username, None)
