"""Argon2id password hashing, constant-time verification, and strength checks."""

from __future__ import annotations

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.config import get_settings


def _build_hasher() -> PasswordHasher:
    settings = get_settings()
    return PasswordHasher(
        time_cost=settings.argon2_time_cost,
        memory_cost=settings.argon2_memory_cost,
        parallelism=settings.argon2_parallelism,
        hash_len=32,
        salt_len=16,
    )


_DUMMY_PASSWORD_HASH: str | None = None


def _get_dummy_hash() -> str:
    global _DUMMY_PASSWORD_HASH
    if _DUMMY_PASSWORD_HASH is None:
        _DUMMY_PASSWORD_HASH = _build_hasher().hash("dummy-timing-equalizer-secret")
    return _DUMMY_PASSWORD_HASH


def hash_password(plain_password: str) -> str:
    """Hash a plain-text password using Argon2id."""
    return _build_hasher().hash(plain_password)


def verify_password(plain_password: str, stored_hash: str) -> bool:
    """Verify a password against its stored Argon2id hash in constant time."""
    if not plain_password or not stored_hash:
        return False
    try:
        return _build_hasher().verify(stored_hash, plain_password)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def verify_dummy_password(plain_password: str) -> None:
    """Run Argon2id verification on a dummy hash to prevent user-enumeration timing leaks."""
    verify_password(plain_password or "x", _get_dummy_hash())


def password_needs_rehash(stored_hash: str) -> bool:
    """Return True if the stored Argon2id hash parameters are weaker than current settings."""
    try:
        return _build_hasher().check_needs_rehash(stored_hash)
    except Exception:
        return True
