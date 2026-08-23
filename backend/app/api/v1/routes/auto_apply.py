"""Auto Apply API endpoints.

The Chrome Extension calls these endpoints to:
1. Enqueue a batch of jobs → creates ApplicationRecord rows (status=queued)
2. Update status as automation progresses → queued→opened→in-progress→submitted|failed
3. Log questions (known, AI-classified, or user-answered)
4. Classify unknown questions via OpenAI (extension never touches the OpenAI key directly)
5. Retrieve live queue + history for the dashboard

All endpoints require JWT authentication (same as the rest of the API).
"""

from __future__ import annotations

from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto.schemas import (
    ApplicationRecordResponse,
    ApplicationStatusUpdate,
    AutoApplySummaryResponse,
    ClassifyQuestionRequest,
    ClassifyQuestionResponse,
    EnqueueRequest,
    MessageResponse,
    QuestionLogRequest,
)
from app.application.services.auto_apply import AutoApplyService
from app.api.deps.auth import get_current_user
from app.core.exceptions import NotFoundError
from app.infrastructure.database.models import User
from app.infrastructure.database.session import get_db

router = APIRouter(prefix="/auto-apply", tags=["Auto Apply"])


def _service(db: AsyncSession) -> AutoApplyService:
    return AutoApplyService(db)


# ── Enqueue ────────────────────────────────────────────────────────────────────
@router.post("/enqueue", response_model=List[ApplicationRecordResponse], status_code=201)
async def enqueue_jobs(
    body: EnqueueRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> List[ApplicationRecordResponse]:
    """Create ApplicationRecord rows for the auto-apply batch.

    Called by the extension immediately after the user clicks ⚡ Auto Apply.
    Returns one record per job — the extension stores these IDs locally
    and uses them for subsequent status updates.
    """
    records = await _service(db).enqueue_jobs(
        current_user.id,
        [j.model_dump() for j in body.jobs],
    )
    return [ApplicationRecordResponse.model_validate(r) for r in records]


# ── Status update ──────────────────────────────────────────────────────────────
@router.patch("/{record_id}/status", response_model=ApplicationRecordResponse)
async def update_status(
    record_id: UUID,
    payload: ApplicationStatusUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ApplicationRecordResponse:
    """Update the lifecycle status for a single application.

    Called by the extension at each stage: opened, in-progress, submitted, etc.
    The backend validates the transition and only records submitted_at when
    status actually reaches 'submitted'.
    """
    svc = _service(db)
    record = await svc.update_status(
        record_id,
        current_user.id,
        payload.status,
        error_message=payload.error_message,
        submission_result=payload.submission_result,
        steps_completed=payload.steps_completed,
        total_steps=payload.total_steps,
        current_step_name=payload.current_step_name,
        cover_letter_used=payload.cover_letter_used,
        notes=payload.notes,
        adapter_used=payload.adapter_used,
    )
    if not record:
        raise NotFoundError("Application record not found")
    return ApplicationRecordResponse.model_validate(record)


# ── Question log ───────────────────────────────────────────────────────────────
@router.post("/{record_id}/questions", response_model=ApplicationRecordResponse)
async def log_question(
    record_id: UUID,
    payload: QuestionLogRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ApplicationRecordResponse:
    """Append one question+answer entry to the application's question log.

    ``answered_by`` must be one of: 'profile', 'ai', 'user'.
    Only 'profile' and 'ai' answers are filled automatically; 'user' means
    the user typed the answer manually in the extension overlay.
    """
    svc = _service(db)
    record = await svc.log_question(
        record_id,
        current_user.id,
        payload.question,
        payload.answer,
        payload.answered_by,
    )
    if not record:
        raise NotFoundError("Application record not found")
    return ApplicationRecordResponse.model_validate(record)


# ── AI question classification ─────────────────────────────────────────────────
@router.post("/classify-question", response_model=ClassifyQuestionResponse)
async def classify_question(
    payload: ClassifyQuestionRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ClassifyQuestionResponse:
    """Classify an unknown application question and suggest an answer.

    The extension sends the raw question text + the candidate's profile and
    application_answers config. The backend calls OpenAI and returns a
    classification + suggested answer (or needs_user_input=true if uncertain).

    The OpenAI API key never leaves the backend.
    """
    svc = _service(db)
    result = await svc.classify_question(
        payload.question,
        payload.profile,
        payload.application_answers,
    )
    return ClassifyQuestionResponse(**result)


# ── Read endpoints ─────────────────────────────────────────────────────────────
@router.get("/active", response_model=List[ApplicationRecordResponse])
async def get_active(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> List[ApplicationRecordResponse]:
    """Return all in-flight (non-terminal) application records for the dashboard."""
    records = await _service(db).active(current_user.id)
    return [ApplicationRecordResponse.model_validate(r) for r in records]


@router.get("/history", response_model=List[ApplicationRecordResponse])
async def get_history(
    status: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> List[ApplicationRecordResponse]:
    """Full application history. Filter by status, paginate with limit/offset."""
    records, _ = await _service(db).history(
        current_user.id, status=status, limit=limit, offset=offset
    )
    return [ApplicationRecordResponse.model_validate(r) for r in records]


@router.get("/summary", response_model=AutoApplySummaryResponse)
async def get_summary(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AutoApplySummaryResponse:
    """Return counts per status — used by the Control Center dashboard."""
    counts = await _service(db).summary(current_user.id)
    return AutoApplySummaryResponse(
        queued=counts.get("queued", 0),
        opened=counts.get("opened", 0),
        in_progress=counts.get("in-progress", 0),
        needs_user_input=counts.get("needs-user-input", 0),
        submitted=counts.get("submitted", 0),
        failed=counts.get("failed", 0),
        skipped=counts.get("skipped", 0),
        unknown=counts.get("unknown", 0),
    )


@router.get("/{record_id}", response_model=ApplicationRecordResponse)
async def get_record(
    record_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ApplicationRecordResponse:
    """Fetch a single application record by ID."""
    from app.infrastructure.repositories.application_repo import ApplicationRepository

    record = await ApplicationRepository(db).get_by_id(record_id, current_user.id)
    if not record:
        raise NotFoundError("Application record not found")
    return ApplicationRecordResponse.model_validate(record)
