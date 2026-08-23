"""add search_filters_used to search_history

Revision ID: 002_add_search_filters_used
Revises: 001_initial
Create Date: 2026-08-09
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "002_add_search_filters_used"
down_revision = "001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "search_history",
        sa.Column("search_filters_used", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("search_history", "search_filters_used")
