"""Initial schema

Revision ID: 001_initial
Revises:
Create Date: 2026-07-28
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("full_name", sa.String(255)),
        sa.Column("hashed_password", sa.String(255)),
        sa.Column("google_id", sa.String(255), unique=True),
        sa.Column("role", sa.String(50), server_default="user"),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true")),
        sa.Column("is_verified", sa.Boolean(), server_default=sa.text("false")),
        sa.Column("avatar_url", sa.String(512)),
        sa.Column("preferred_location", sa.String(255)),
        sa.Column("preferred_role", sa.String(255)),
        sa.Column("notification_email", sa.Boolean(), server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_users_email", "users", ["email"])

    op.create_table(
        "companies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False, unique=True),
        sa.Column("logo_url", sa.String(512)),
        sa.Column("website", sa.String(512)),
        sa.Column("industry", sa.String(255)),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "resumes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), unique=True),
        sa.Column("original_filename", sa.String(255), nullable=False),
        sa.Column("file_path", sa.String(512), nullable=False),
        sa.Column("file_type", sa.String(20), nullable=False),
        sa.Column("raw_text", sa.Text()),
        sa.Column("name", sa.String(255)),
        sa.Column("email", sa.String(255)),
        sa.Column("phone", sa.String(50)),
        sa.Column("current_company", sa.String(255)),
        sa.Column("preferred_location", sa.String(255)),
        sa.Column("preferred_role", sa.String(255)),
        sa.Column("experience_years", sa.Numeric(4, 1)),
        sa.Column("summary", sa.Text()),
        sa.Column("education", postgresql.JSONB()),
        sa.Column("projects", postgresql.JSONB()),
        sa.Column("certifications", postgresql.JSONB()),
        sa.Column("experience", postgresql.JSONB()),
        sa.Column("keywords", postgresql.JSONB()),
        sa.Column("ats_score", sa.Numeric(5, 2)),
        sa.Column("parsed_at", sa.DateTime(timezone=True)),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "skills",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("resume_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("resumes.id", ondelete="CASCADE")),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("category", sa.String(100)),
        sa.Column("proficiency", sa.String(50)),
        sa.Column("years", sa.Numeric(4, 1)),
        sa.Column("is_primary", sa.Boolean(), server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("resume_id", "name", name="uq_resume_skill"),
    )

    op.create_table(
        "search_history",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE")),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("status", sa.String(50)),
        sa.Column("jobs_found", sa.Integer()),
        sa.Column("jobs_after_dedupe", sa.Integer()),
        sa.Column("top_jobs_selected", sa.Integer()),
        sa.Column("platforms_searched", postgresql.JSONB()),
        sa.Column("excel_report_path", sa.String(512)),
        sa.Column("error_message", sa.Text()),
        sa.Column("metadata", postgresql.JSONB()),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE")),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("companies.id", ondelete="SET NULL")),
        sa.Column("search_history_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("search_history.id", ondelete="SET NULL")),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("platform", sa.String(50), nullable=False),
        sa.Column("location", sa.String(255)),
        sa.Column("experience", sa.String(100)),
        sa.Column("salary", sa.String(100)),
        sa.Column("job_url", sa.String(1024), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("required_skills", postgresql.JSONB()),
        sa.Column("match_score", sa.Numeric(5, 2)),
        sa.Column("why_matched", sa.Text()),
        sa.Column("missing_skills", postgresql.JSONB()),
        sa.Column("ai_recommendation", sa.Text()),
        sa.Column("status", sa.String(50)),
        sa.Column("posted_date", sa.DateTime(timezone=True)),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("is_top_match", sa.Boolean()),
        sa.Column("notes", sa.Text()),
        sa.Column("search_date", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("user_id", "fingerprint", name="uq_user_job_fingerprint"),
    )

    op.create_table(
        "dashboard_statistics",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE")),
        sa.Column("stat_date", sa.DateTime(timezone=True)),
        sa.Column("total_jobs", sa.Integer()),
        sa.Column("applied", sa.Integer()),
        sa.Column("saved", sa.Integer()),
        sa.Column("ignored", sa.Integer()),
        sa.Column("pending", sa.Integer()),
        sa.Column("avg_match_score", sa.Numeric(5, 2)),
        sa.Column("platform_distribution", postgresql.JSONB()),
        sa.Column("top_skills", postgresql.JSONB()),
        sa.Column("top_companies", postgresql.JSONB()),
        sa.Column("top_roles", postgresql.JSONB()),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("user_id", "stat_date", name="uq_user_stat_date"),
    )

    op.create_table(
        "notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE")),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("type", sa.String(50)),
        sa.Column("channel", sa.String(50)),
        sa.Column("is_read", sa.Boolean()),
        sa.Column("metadata", postgresql.JSONB()),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True)),
        sa.Column("action", sa.String(100)),
        sa.Column("resource", sa.String(100)),
        sa.Column("resource_id", sa.String(100)),
        sa.Column("ip_address", sa.String(64)),
        sa.Column("details", postgresql.JSONB()),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
    )


def downgrade() -> None:
    for table in [
        "audit_logs",
        "notifications",
        "dashboard_statistics",
        "jobs",
        "search_history",
        "skills",
        "resumes",
        "companies",
        "users",
    ]:
        op.drop_table(table)
