"""Add Bonus Phase 6 schema: Rock/To-Do Issue sources, OCC version columns, and audit_logs.

Revision ID: 0003_bonus_features
Revises: 0002_auth_sessions
Create Date: 2026-12-01
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003_bonus_features"
down_revision = "0002_auth_sessions"
branch_labels = None
depends_on = None

AUDIT_ACTIONS = (
    "score.upserted",
    "issue.created",
    "issue.escalated_from_measurable",
    "issue.escalated_from_rock",
    "issue.escalated_from_todo",
    "issue.priority_updated",
    "issue.solved",
    "todo.created",
    "todo.completed",
    "todo.reopened",
    "meeting.started",
    "meeting.advanced",
    "meeting.ended",
    "meeting.rated",
)


def upgrade() -> None:
    # 1. Bonus 1: Rock & To-Do escalation source links on `issues`
    op.add_column("issues", sa.Column("source_rock_id", sa.Text(), nullable=True))
    op.add_column("issues", sa.Column("source_todo_id", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_issues_source_rock_id_rocks",
        "issues",
        "rocks",
        ["source_rock_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_issues_source_todo_id_todos",
        "issues",
        "todos",
        ["source_todo_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_check_constraint(
        "ck_issues_issues_single_source_kind",
        "issues",
        "("
        "  (source_measurable_id IS NOT NULL)::int"
        "  + (source_rock_id IS NOT NULL)::int"
        "  + (source_todo_id IS NOT NULL)::int"
        ") <= 1",
    )
    op.create_index(
        "uq_issues_unsolved_source_rock",
        "issues",
        ["source_rock_id"],
        unique=True,
        postgresql_where=sa.text("solved_at IS NULL AND source_rock_id IS NOT NULL"),
    )
    op.create_index(
        "uq_issues_unsolved_source_todo",
        "issues",
        ["source_todo_id"],
        unique=True,
        postgresql_where=sa.text("solved_at IS NULL AND source_todo_id IS NOT NULL"),
    )
    op.create_index(
        "ix_issues_source_rock_id",
        "issues",
        ["source_rock_id"],
        postgresql_where=sa.text("source_rock_id IS NOT NULL"),
    )
    op.create_index(
        "ix_issues_source_todo_id",
        "issues",
        ["source_todo_id"],
        postgresql_where=sa.text("source_todo_id IS NOT NULL"),
    )

    # 2. Bonus 2: Optimistic concurrency version columns on `scores` & `issues`
    op.add_column(
        "scores",
        sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")),
    )
    op.create_check_constraint(
        "ck_scores_scores_version_positive", "scores", "version >= 1"
    )

    op.add_column(
        "issues",
        sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")),
    )
    op.create_check_constraint(
        "ck_issues_issues_version_positive", "issues", "version >= 1"
    )

    # 3. Bonus 3: Append-only `audit_logs` table
    actions_sql = ", ".join(f"'{a}'" for a in AUDIT_ACTIONS)
    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("company_id", sa.Text(), nullable=False),
        sa.Column("team_id", sa.Text(), nullable=False),
        sa.Column("actor_id", sa.Text(), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("entity_type", sa.Text(), nullable=False),
        sa.Column("entity_id", sa.Text(), nullable=False),
        sa.Column("before_state", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("after_state", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("request_id", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            f"action IN ({actions_sql})", name="ck_audit_logs_audit_logs_action_valid"
        ),
        sa.CheckConstraint(
            "entity_type IN ('score', 'issue', 'todo', 'meeting')",
            name="ck_audit_logs_audit_logs_entity_type_valid",
        ),
        sa.CheckConstraint(
            "length(btrim(entity_id)) > 0", name="ck_audit_logs_audit_logs_entity_id_non_empty"
        ),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name="fk_audit_logs_company_id_companies",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["team_id"], ["teams.id"], name="fk_audit_logs_team_id_teams", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["actor_id"], ["users.id"], name="fk_audit_logs_actor_id_users", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_audit_logs"),
    )
    op.create_index(
        "ix_audit_logs_team_created_at",
        "audit_logs",
        ["team_id", sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index(
        "ix_audit_logs_entity",
        "audit_logs",
        ["team_id", "entity_type", "entity_id", sa.text("created_at DESC")],
    )
    op.create_index(
        "ix_audit_logs_company_created_at",
        "audit_logs",
        ["company_id", sa.text("created_at DESC")],
    )


def downgrade() -> None:
    op.drop_index("ix_audit_logs_company_created_at", table_name="audit_logs")
    op.drop_index("ix_audit_logs_entity", table_name="audit_logs")
    op.drop_index("ix_audit_logs_team_created_at", table_name="audit_logs")
    op.drop_table("audit_logs")

    op.drop_constraint("ck_issues_issues_version_positive", "issues", type_="check")
    op.drop_column("issues", "version")
    op.drop_constraint("ck_scores_scores_version_positive", "scores", type_="check")
    op.drop_column("scores", "version")

    op.drop_index("ix_issues_source_todo_id", table_name="issues")
    op.drop_index("ix_issues_source_rock_id", table_name="issues")
    op.drop_index("uq_issues_unsolved_source_todo", table_name="issues")
    op.drop_index("uq_issues_unsolved_source_rock", table_name="issues")
    op.drop_constraint("ck_issues_issues_single_source_kind", "issues", type_="check")
    op.drop_constraint("fk_issues_source_todo_id_todos", "issues", type_="foreignkey")
    op.drop_constraint("fk_issues_source_rock_id_rocks", "issues", type_="foreignkey")
    op.drop_column("issues", "source_todo_id")
    op.drop_column("issues", "source_rock_id")
