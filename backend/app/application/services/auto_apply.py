"""AutoApply service — orchestrates queue creation, status updates, and AI question classification.

Architecture:
  Chrome Extension  →  FastAPI (this service)  →  PostgreSQL
  Chrome Extension  →  FastAPI  →  OpenAI  (question classification only)

The extension drives the actual browser automation; the backend is the source of truth
for application state and provides the AI question-answering layer.
"""

from __future__ import annotations

import json
from typing import Any, Optional
from uuid import UUID

from openai import AsyncOpenAI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.logging import get_logger
from app.domain.enums.application import ApplicationStatus
from app.infrastructure.database.models import ApplicationRecord
from app.infrastructure.repositories.application_repo import ApplicationRepository

logger = get_logger(__name__)
settings = get_settings()

# Status transitions that are valid (prevents out-of-order updates from the extension)
_VALID_TRANSITIONS: dict[str, set[str]] = {
    ApplicationStatus.QUEUED: {
        ApplicationStatus.OPENED,
        ApplicationStatus.SKIPPED,
        ApplicationStatus.FAILED,
    },
    ApplicationStatus.OPENED: {
        ApplicationStatus.IN_PROGRESS,
        ApplicationStatus.NEEDS_USER_INPUT,
        ApplicationStatus.FAILED,
        ApplicationStatus.SKIPPED,
    },
    ApplicationStatus.IN_PROGRESS: {
        ApplicationStatus.NEEDS_USER_INPUT,
        ApplicationStatus.SUBMITTED,
        ApplicationStatus.FAILED,
        ApplicationStatus.SKIPPED,
        ApplicationStatus.UNKNOWN,
    },
    ApplicationStatus.NEEDS_USER_INPUT: {
        ApplicationStatus.IN_PROGRESS,
        ApplicationStatus.SKIPPED,
        ApplicationStatus.FAILED,
    },
    # Terminal states — no further transitions
    ApplicationStatus.SUBMITTED: set(),
    ApplicationStatus.FAILED: set(),
    ApplicationStatus.SKIPPED: set(),
    ApplicationStatus.UNKNOWN: set(),
}


class AutoApplyService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = ApplicationRepository(session)

    # ── Queue creation ─────────────────────────────────────────────────
    async def enqueue_jobs(
        self,
        user_id: UUID,
        jobs: list[dict[str, Any]],
    ) -> list[ApplicationRecord]:
        """Create ApplicationRecord rows (status=queued) for each job in the batch.

        Idempotent: if a record already exists for a job_id in a non-terminal state,
        it is returned as-is instead of creating a duplicate.
        """
        records: list[ApplicationRecord] = []
        for job in jobs:
            job_id_str = job.get("id") or job.get("job_id")
            job_id: Optional[UUID] = None
            if job_id_str:
                try:
                    job_id = UUID(str(job_id_str))
                except ValueError:
                    pass

            # Check for existing non-terminal record
            if job_id:
                existing = await self.repo.get_by_job_id(job_id, user_id)
                if existing and existing.status not in {
                    ApplicationStatus.SUBMITTED,
                    ApplicationStatus.FAILED,
                    ApplicationStatus.SKIPPED,
                    ApplicationStatus.UNKNOWN,
                }:
                    records.append(existing)
                    continue

            record = ApplicationRecord(
                user_id=user_id,
                job_id=job_id,
                job_title=job.get("title", "Unknown"),
                company=job.get("company", "Unknown"),
                job_url=job.get("url") or job.get("job_url", ""),
                platform=job.get("platform"),
                match_score=job.get("match") or job.get("match_score"),
                status=ApplicationStatus.QUEUED,
            )
            await self.repo.create(record)
            records.append(record)

        await self.session.commit()
        logger.info("auto_apply_enqueued", user_id=str(user_id), count=len(records))
        return records

    # ── Status transition ──────────────────────────────────────────────
    async def update_status(
        self,
        record_id: UUID,
        user_id: UUID,
        new_status: str,
        **kwargs: Any,
    ) -> Optional[ApplicationRecord]:
        record = await self.repo.get_by_id(record_id, user_id)
        if not record:
            return None

        valid_next = _VALID_TRANSITIONS.get(record.status, set())
        if new_status not in valid_next:
            logger.warning(
                "invalid_status_transition",
                record_id=str(record_id),
                from_status=record.status,
                to_status=new_status,
            )
            # Allow the update anyway but log it — extension may send stale state
            # We don't hard-reject because network delays can cause out-of-order messages

        updated = await self.repo.update_status(record_id, user_id, new_status, **kwargs)
        await self.session.commit()
        return updated

    # ── Question log ───────────────────────────────────────────────────
    async def log_question(
        self,
        record_id: UUID,
        user_id: UUID,
        question: str,
        answer: Optional[str],
        answered_by: str,  # "profile" | "ai" | "user"
    ) -> Optional[ApplicationRecord]:
        entry = {
            "question": question,
            "answer": answer,
            "answered_by": answered_by,
        }
        updated = await self.repo.append_question_log(record_id, user_id, entry)
        await self.session.commit()
        return updated

    # ── AI question classification ─────────────────────────────────────
    async def classify_question(
        self,
        question: str,
        profile: dict[str, Any],
        application_answers: dict[str, Any],
    ) -> dict[str, Any]:
        """Use OpenAI to classify an unknown application question and suggest an answer.

        Returns:
            {
                "category": str,       # e.g. "years_experience", "work_authorization"
                "skill": str | None,   # relevant skill if category is years_experience
                "answer": str | None,  # suggested answer or None if uncertain
                "confidence": float,   # 0.0 – 1.0
                "needs_user_input": bool,
                "reason": str,
            }

        IMPORTANT: The model is instructed never to invent facts not present in
        ``profile`` or ``application_answers``.
        """
        if not settings.openai_api_key:
            return {
                "category": "unknown",
                "skill": None,
                "answer": None,
                "confidence": 0.0,
                "needs_user_input": True,
                "reason": "OpenAI not configured — cannot classify question.",
            }

        # Build a compact, safe representation of what the candidate actually knows
        safe_profile = {
            "name": profile.get("name"),
            "skills": profile.get("skills", []),
            "experience_years": profile.get("experienceYears") or profile.get("experience_years"),
            "preferred_role": profile.get("preferredRole") or profile.get("preferred_role"),
            "location": profile.get("preferredLocation") or profile.get("preferred_location"),
        }
        safe_answers = {
            "work_authorization": application_answers.get("workAuthorization"),
            "requires_sponsorship": application_answers.get("requiresSponsorship"),
            "expected_salary": application_answers.get("expectedSalaryINR"),
            "willing_to_relocate": application_answers.get("willingToRelocate"),
            "remote_preference": application_answers.get("remotePreference"),
            "notice_period": application_answers.get("noticePeriod"),
            "years_by_skill": application_answers.get("yearsExperienceBySkill", {}),
        }

        system_prompt = (
            "You are an intelligent job application assistant. "
            "Your job is to classify an application question and suggest an answer "
            "using ONLY information present in the candidate profile and application_answers. "
            "NEVER invent qualifications, salary, work authorization, certifications, "
            "education, or any other facts that are not explicitly in the data provided. "
            "If you are uncertain or the required information is missing, set "
            "needs_user_input=true and answer=null. "
            "Respond with ONLY valid JSON, no markdown."
        )
        user_prompt = (
            f"Application question:\n{question}\n\n"
            f"Candidate profile:\n{json.dumps(safe_profile, indent=2)}\n\n"
            f"Application answers configured:\n{json.dumps(safe_answers, indent=2)}\n\n"
            "Respond with JSON:\n"
            '{"category": "...", "skill": null_or_str, "answer": null_or_str, '
            '"confidence": 0.0-1.0, "needs_user_input": true_or_false, "reason": "..."}'
        )

        try:
            client = AsyncOpenAI(api_key=settings.openai_api_key)
            response = await client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=300,
            )
            raw = response.choices[0].message.content or "{}"
            result = json.loads(raw)
            # Safety: force needs_user_input if confidence is low
            if result.get("confidence", 0) < 0.75:
                result["needs_user_input"] = True
                result["answer"] = None
            return result
        except Exception as exc:
            logger.exception("question_classification_failed", question=question)
            return {
                "category": "unknown",
                "skill": None,
                "answer": None,
                "confidence": 0.0,
                "needs_user_input": True,
                "reason": f"Classification error: {exc}",
            }

    # ── History & summaries ────────────────────────────────────────────
    async def history(
        self,
        user_id: UUID,
        status: Optional[str] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[ApplicationRecord], int]:
        records, total = await self.repo.list_for_user(
            user_id, status=status, limit=limit, offset=offset
        )
        return list(records), total

    async def active(self, user_id: UUID) -> list[ApplicationRecord]:
        return list(await self.repo.active_for_user(user_id))

    async def summary(self, user_id: UUID) -> dict[str, int]:
        return await self.repo.status_summary(user_id)
