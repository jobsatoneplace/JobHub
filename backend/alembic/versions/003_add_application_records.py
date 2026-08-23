"""add application_records table for auto-apply tracking

Revision ID: 003_add_application_records
Revises: 002_add_search_filters_used
Create Date: 2026-08-09
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "003_add_application_records"
down_revision = "002_add_search_filters_used"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "application_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "job_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("jobs.id", ondelete="SET NULL"),
            nullable=True,
            index=True,
        ),
        # Snapshot fields
        sa.Column("job_title", sa.String(255), nullable=False),
        sa.Column("company", sa.String(255), nullable=False),
        sa.Column("job_url", sa.String(1024), nullable=False),
        sa.Column("platform", sa.String(50), nullable=True),
        sa.Column("match_score", sa.Numeric(5, 2), nullable=True),
        # Lifecycle
        sa.Column("status", sa.String(50), nullable=False, default="queued", index=True),
        sa.Column(
            "queued_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        # Progress
        sa.Column("steps_completed", sa.Integer(), nullable=False, default=0),
        sa.Column("total_steps", sa.Integer(), nullable=True),
        sa.Column("current_step_name", sa.String(100), nullable=True),
        # Artifacts
        sa.Column("cover_letter_used", sa.Text(), nullable=True),
        sa.Column("resume_filename", sa.String(255), nullable=True),
        # Outcome
        sa.Column("submission_result", sa.String(50), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "questions_log",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
            default=list,
        ),
        sa.Column("adapter_used", sa.String(100), nullable=True),
        # Timestamps (TimestampMixin)
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
            onupdate=sa.func.now(),
        ),
    )
    op.create_index(
        "ix_application_records_user_id_status",
        "application_records",
        ["user_id", "status"],
    )
    op.create_index(
        "ix_application_records_queued_at",
        "application_records",
        ["queued_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_application_records_queued_at", "application_records")
    op.drop_index("ix_application_records_user_id_status", "application_records")
    op.drop_table("application_records")
