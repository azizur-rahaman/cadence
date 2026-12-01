"""JWT access token signing/verification and opaque token hashing utilities."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

import jwt
from jwt import InvalidTokenError as PyJWTInvalidTokenError


class InvalidTokenError(ValueError):
    """Raised when a token is missing, malformed, expired, or fails signature verification."""


@dataclass(frozen=True)
class TokenPayload:
    user_id: str
    role: str
    session_id: str
    jti: str
    issued_at: int
    expires_at: int


def create_access_token(
    *,
    user_id: str,
    role: str,
    session_id: str,
    secret: str,
    issuer: str,
    audience: str,
    issued_at: datetime,
    ttl_minutes: int = 15,
) -> str:
    """Create a short-lived HS256 JWT access token anchored to deterministic Clock time."""
    exp_dt = issued_at + timedelta(minutes=ttl_minutes)
    claims = {
        "iss": issuer,
        "aud": audience,
        "sub": user_id,
        "role": role,
        "sid": session_id,
        "jti": uuid.uuid4().hex,
        "type": "access",
        "iat": int(issued_at.timestamp()),
        "exp": int(exp_dt.timestamp()),
    }
    return jwt.encode(claims, secret, algorithm="HS256")


def verify_access_token(
    token: str,
    *,
    secret: str,
    issuer: str,
    audience: str,
    now: datetime,
) -> TokenPayload:
    """Verify JWT signature, issuer/audience, claims, and expiry against `now`."""
    raw = token.strip()
    if not raw:
        raise InvalidTokenError("Missing token")

    try:
        decoded = jwt.decode(
            raw,
            secret,
            algorithms=["HS256"],
            issuer=issuer,
            audience=audience,
            options={
                "require": ["iss", "aud", "sub", "role", "sid", "jti", "type", "iat", "exp"],
                "verify_exp": False,
                "verify_nbf": False,
                "verify_iat": False,
            },
        )
    except PyJWTInvalidTokenError as exc:
        raise InvalidTokenError("Invalid token signature or claims") from exc

    if decoded.get("type") != "access":
        raise InvalidTokenError("Invalid token type")

    sub = decoded.get("sub")
    role = decoded.get("role")
    sid = decoded.get("sid")
    jti = decoded.get("jti")
    iat = decoded.get("iat")
    exp = decoded.get("exp")

    if (
        not isinstance(sub, str)
        or not isinstance(role, str)
        or not isinstance(sid, str)
        or not isinstance(jti, str)
        or not isinstance(iat, int)
        or not isinstance(exp, int)
    ):
        raise InvalidTokenError("Malformed token claim types")

    now_ts = int(now.timestamp())
    if now_ts >= exp:
        raise InvalidTokenError("Access token expired")
    if iat > now_ts + 30:
        raise InvalidTokenError("Access token issued in the future")

    return TokenPayload(
        user_id=sub,
        role=role,
        session_id=sid,
        jti=jti,
        issued_at=iat,
        expires_at=exp,
    )


def generate_opaque_token() -> str:
    """Generate a high-entropy URL-safe 256-bit opaque token for refresh cookies or WS tickets."""
    return secrets.token_urlsafe(32)


def hash_opaque_token(raw_token: str) -> str:
    """Compute SHA-256 hex digest of an opaque token for database storage."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))
