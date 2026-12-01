"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://cadence:cadence@db:5432/cadence"
    app_now: str = "2026-11-11T15:00:00Z"
    clock_mode: Literal["live", "frozen"] = "live"
    company_timezone: str = "America/Chicago"
    auth_secret: str = "cadence-local-dev-secret-change-me"
    auth_jwt_issuer: str = "cadence-api"
    auth_jwt_audience: str = "cadence-web"
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 7
    refresh_token_absolute_ttl_days: int = 30
    ws_ticket_ttl_seconds: int = 30
    auth_cookie_name: str = "cadence_refresh_token"
    auth_cookie_secure: bool = False
    auth_cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    auth_cookie_domain: str | None = None
    auth_expose_demo_users: bool = False
    seed_default_password: str = "CadenceDemo!2026"
    argon2_time_cost: int = 2
    argon2_memory_cost: int = 19456
    argon2_parallelism: int = 1
    login_rate_limit_max_attempts: int = 10
    login_rate_limit_window_seconds: int = 300
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    seed_file: str = "seed/seed.json"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
