"""Add user credential columns, auth_sessions (refresh rotation), and ws_tickets tables.

Revision ID: 0002_auth_sessions
Revises: 0001_initial_schema
Create Date: 2026-12-01
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

from app.auth.passwords import hash_password
from app.clock import parse_utc_iso
from app.config import get_settings

revision = "0002_auth_sessions"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    settings = get_settings()
    default_hash = hash_password(settings.seed_default_password)
    default_updated_at = parse_utc_iso(settings.app_now)

    op.add_column("users", sa.Column("password_hash", sa.Text(), nullable=True))
    op.add_column(
        "users",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    op.add_column(
        "users", sa.Column("password_updated_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "users",
        sa.Column("failed_login_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("users", sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True))

    conn = op.get_bind()
    conn.execute(
        sa.text(
            "UPDATE users SET password_hash = :ph, password_updated_at = :ts "
            "WHERE password_hash IS NULL"
        ),
        {"ph": default_hash, "ts": default_updated_at},
    )

    op.alter_column("users", "password_hash", nullable=False)
    op.alter_column("users", "password_updated_at", nullable=False)
    op.create_check_constraint(
        "ck_users_users_password_hash_non_empty", "users", "length(btrim(password_hash)) > 0"
    )
    op.create_check_constraint(
        "ck_users_users_failed_login_non_negative", "users", "failed_login_count >= 0"
    )

    op.create_table(
        "auth_sessions",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("family_id", sa.Text(), nullable=False),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("refresh_token_hash", sa.Text(), nullable=False),
        sa.Column("parent_session_id", sa.Text(), nullable=True),
        sa.Column("replaced_by_session_id", sa.Text(), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.Column("ip_address", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("absolute_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_reason", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "expires_at > created_at", name="ck_auth_sessions_auth_sessions_expires_after_created"
        ),
        sa.CheckConstraint(
            "absolute_expires_at >= expires_at",
            name="ck_auth_sessions_auth_sessions_abs_after_sliding",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_auth_sessions_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["parent_session_id"],
            ["auth_sessions.id"],
            name="fk_auth_sessions_parent_session_id_auth_sessions",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["replaced_by_session_id"],
            ["auth_sessions.id"],
            name="fk_auth_sessions_replaced_by_session_id_auth_sessions",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_auth_sessions"),
        sa.UniqueConstraint("refresh_token_hash", name="uq_auth_sessions_refresh_token_hash"),
    )
    op.create_index("ix_auth_sessions_user_id", "auth_sessions", ["user_id"])
    op.create_index("ix_auth_sessions_family_id", "auth_sessions", ["family_id"])
    op.create_index(
        "ix_auth_sessions_user_active",
        "auth_sessions",
        ["user_id"],
        postgresql_where=sa.text("revoked_at IS NULL"),
    )

    op.create_table(
        "ws_tickets",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("ticket_hash", sa.Text(), nullable=False),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column("meeting_id", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "expires_at > created_at", name="ck_ws_tickets_ws_tickets_expires_after_created"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_ws_tickets_user_id_users", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["meeting_id"],
            ["meetings.id"],
            name="fk_ws_tickets_meeting_id_meetings",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_ws_tickets"),
        sa.UniqueConstraint("ticket_hash", name="uq_ws_tickets_ticket_hash"),
    )
    op.create_index("ix_ws_tickets_user_id", "ws_tickets", ["user_id"])
    op.create_index("ix_ws_tickets_meeting_id", "ws_tickets", ["meeting_id"])


def downgrade() -> None:
    op.drop_index("ix_ws_tickets_meeting_id", table_name="ws_tickets")
    op.drop_index("ix_ws_tickets_user_id", table_name="ws_tickets")
    op.drop_table("ws_tickets")

    op.drop_index("ix_auth_sessions_user_active", table_name="auth_sessions")
    op.drop_index("ix_auth_sessions_family_id", table_name="auth_sessions")
    op.drop_index("ix_auth_sessions_user_id", table_name="auth_sessions")
    op.drop_table("auth_sessions")

    op.drop_constraint("ck_users_users_failed_login_non_negative", "users", type_="check")
    op.drop_constraint("ck_users_users_password_hash_non_empty", "users", type_="check")
    op.drop_column("users", "locked_until")
    op.drop_column("users", "failed_login_count")
    op.drop_column("users", "password_updated_at")
    op.drop_column("users", "is_active")
    op.drop_column("users", "password_hash")
