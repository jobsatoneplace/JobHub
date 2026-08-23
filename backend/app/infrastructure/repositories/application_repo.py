"""Repository for ApplicationRecord — auto-apply history persistence."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional, Sequence
from uuid import UUID

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.infrastructure.database.models import ApplicationRecord


class ApplicationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── Write ──────────────────────────────────────────────────────────
    async def create(self, record: ApplicationRecord) -> ApplicationRecord:
        self.session.add(record)
        await self.session.flush()
        return record

    async def update_status(
        self,
        record_id: UUID,
        user_id: UUID,
        status: str,
        *,
        error_message: Optional[str] = None,
        submission_result: Optional[str] = None,
        steps_completed: Optional[int] = None,
        total_steps: Optional[int] = None,
        current_step_name: Optional[str] = None,
        cover_letter_used: Optional[str] = None,
        notes: Optional[str] = None,
        adapter_used: Optional[str] = None,
    ) -> Optional[ApplicationRecord]:
        record = await self.get_by_id(record_id, user_id)
        if not record:
            return None

        record.status = status

        if status == "opened" and record.opened_at is None:
            record.opened_at = datetime.now(timezone.utc)
        if status == "submitted" and record.submitted_at is None:
            record.submitted_at = datetime.now(timezone.utc)

        if error_message is not None:
            record.error_message = error_message
        if submission_result is not None:
            record.submission_result = submission_result
        if steps_completed is not None:
            record.steps_completed = steps_completed
        if total_steps is not None:
            record.total_steps = total_steps
        if current_step_name is not None:
            record.current_step_name = current_step_name
        if cover_letter_used is not None:
            record.cover_letter_used = cover_letter_used
        if notes is not None:
            record.notes = notes
        if adapter_used is not None:
            record.adapter_used = adapter_used

        await self.session.flush()
        return record

    async def append_question_log(
        self, record_id: UUID, user_id: UUID, entry: dict
    ) -> Optional[ApplicationRecord]:
        record = await self.get_by_id(record_id, user_id)
        if not record:
            return None
        log = list(record.questions_log or [])
        log.append(entry)
        record.questions_log = log
        await self.session.flush()
        return record

    # ── Read ───────────────────────────────────────────────────────────
    async def get_by_id(self, record_id: UUID, user_id: UUID) -> Optional[ApplicationRecord]:
        result = await self.session.execute(
            select(ApplicationRecord).where(
                ApplicationRecord.id == record_id,
                ApplicationRecord.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_by_job_id(self, job_id: UUID, user_id: UUID) -> Optional[ApplicationRecord]:
        """Return the most recent application record for a given job."""
        result = await self.session.execute(
            select(ApplicationRecord)
            .where(
                ApplicationRecord.job_id == job_id,
                ApplicationRecord.user_id == user_id,
            )
            .order_by(ApplicationRecord.queued_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def list_for_user(
        self,
        user_id: UUID,
        *,
        status: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[Sequence[ApplicationRecord], int]:
        filters = [ApplicationRecord.user_id == user_id]
        if status:
            filters.append(ApplicationRecord.status == status)

        count_q = (
            select(func.count())
            .select_from(ApplicationRecord)
            .where(*filters)
        )
        total = (await self.session.execute(count_q)).scalar_one()

        result = await self.session.execute(
            select(ApplicationRecord)
            .where(*filters)
            .order_by(ApplicationRecord.queued_at.desc())
            .limit(limit)
            .offset(offset)
        )
        return result.scalars().all(), total

    async def active_for_user(self, user_id: UUID) -> Sequence[ApplicationRecord]:
        """Return records that are currently in-flight (not terminal)."""
        terminal = {"submitted", "failed", "skipped", "unknown"}
        result = await self.session.execute(
            select(ApplicationRecord)
            .where(
                ApplicationRecord.user_id == user_id,
                ApplicationRecord.status.notin_(terminal),
            )
            .order_by(ApplicationRecord.queued_at.asc())
        )
        return result.scalars().all()

    async def status_summary(self, user_id: UUID) -> dict[str, int]:
        """Return {status: count} for all application records of this user."""
        result = await self.session.execute(
            select(ApplicationRecord.status, func.count())
            .where(ApplicationRecord.user_id == user_id)
            .group_by(ApplicationRecord.status)
        )
        return {row[0]: row[1] for row in result.all()}
