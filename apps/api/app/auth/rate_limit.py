"""Clock-driven sliding-window rate limiting and CSRF origin checks for auth endpoints."""

from __future__ import annotations

from collections import defaultdict, deque
from datetime import datetime, timedelta
from threading import Lock
from urllib.parse import urlparse

from fastapi import Request

from app.config import get_settings
from app.errors import AppError


class SlidingWindowRateLimiter:
    """In-memory per-key sliding-window rate limiter anchored to Clock.now()."""

    def __init__(self) -> None:
        self._buckets: dict[str, deque[datetime]] = defaultdict(deque)
        self._lock = Lock()

    def check_and_record(
        self,
        key: str,
        *,
        now: datetime,
        max_attempts: int,
        window_seconds: int,
    ) -> None:
        cutoff = now - timedelta(seconds=window_seconds)
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= max_attempts:
                retry_after = max(1, int((bucket[0] - cutoff).total_seconds()))
                raise AppError(
                    429,
                    "RATE_LIMITED",
                    "Too many authentication attempts. Please wait and try again.",
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)

    def reset(self, key_prefix: str | None = None) -> None:
        with self._lock:
            if key_prefix is None:
                self._buckets.clear()
                return
            for key in [k for k in self._buckets if k.startswith(key_prefix)]:
                self._buckets.pop(key, None)


login_rate_limiter = SlidingWindowRateLimiter()


def extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def extract_user_agent(request: Request) -> str | None:
    ua = request.headers.get("User-Agent")
    if not ua:
        return None
    cleaned = ua.strip()
    return cleaned[:256] if cleaned else None


def enforce_cookie_csrf(request: Request) -> None:
    """Verify Origin/Referer (when present) and X-Requested-With on cookie-auth endpoints."""
    settings = get_settings()
    allowed_origins = set(settings.cors_origin_list)

    host = request.headers.get("Host")
    if host:
        scheme = request.headers.get("X-Forwarded-Proto") or request.url.scheme or "http"
        allowed_origins.add(f"{scheme}://{host}")

    origin = request.headers.get("Origin")
    if origin:
        if origin not in allowed_origins:
            raise AppError(403, "CSRF_REJECTED", "Cross-origin request rejected.")
    else:
        referer = request.headers.get("Referer")
        if referer:
            parsed = urlparse(referer)
            ref_origin = (
                f"{parsed.scheme}://{parsed.netloc}"
                if parsed.scheme and parsed.netloc
                else ""
            )
            if ref_origin and ref_origin not in allowed_origins:
                raise AppError(403, "CSRF_REJECTED", "Cross-origin referer rejected.")

    if request.headers.get("X-Requested-With") != "XMLHttpRequest":
        raise AppError(
            403,
            "CSRF_REJECTED",
            "Missing required CSRF header on cookie-authenticated endpoint.",
        )
