"""Authentication, session management, user profile, team, and system health DTOs."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

RoleType = Literal["admin", "team_member", "observer"]


class HealthDto(BaseModel):
    status: Literal["ok"] = "ok"
    now: str
    app_now: str


class TeamDto(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str


class TeamListDto(BaseModel):
    items: list[TeamDto]


class UserDto(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    email: str
    role: RoleType


class UserListDto(BaseModel):
    items: list[UserDto]


class UserWithTeamsDto(UserDto):
    teams: list[TeamDto]


class LoginRequestDto(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        trimmed = v.strip().lower()
        if "@" not in trimmed:
            raise ValueError("Please enter a valid email address.")
        return trimmed


class LoginResponseDto(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    session_id: str
    user: UserWithTeamsDto


class AuthSessionDto(BaseModel):
    id: str
    user_agent: str | None
    ip_address: str | None
    created_at: datetime
    last_used_at: datetime
    expires_at: datetime
    is_current: bool


class SessionListDto(BaseModel):
    items: list[AuthSessionDto]


class LogoutResponseDto(BaseModel):
    revoked: bool = True
    revoked_count: int = 1


class WsTicketRequestDto(BaseModel):
    meeting_id: str = Field(..., min_length=1, max_length=128)


class WsTicketResponseDto(BaseModel):
    ticket: str
    expires_in: int
