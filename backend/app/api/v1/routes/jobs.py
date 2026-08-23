from datetime import datetime
from pathlib import Path
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto.schemas import (
    JobListResponse,
    JobResponse,
    JobStatusUpdate,
    SearchHistoryResponse,
    TriggerSearchRequest,
    TriggerSearchResponse,
)
from app.application.services.job_search import DailyJobSearchService, next_scheduled_search_iso
from app.api.deps.auth import get_current_user
from app.core.exceptions import NotFoundError
from app.infrastructure.database.models import User
from app.infrastructure.database.session import get_db
from app.infrastructure.repositories.repositories import JobRepository, SearchHistoryRepository

router = APIRouter(prefix="/jobs", tags=["Jobs"])


@router.get("", response_model=JobListResponse)
async def list_jobs(
    status: Optional[str] = None,
    platform: Optional[str] = None,
    top_only: bool = Query(default=True),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JobListResponse:
    jobs, total = await JobRepository(db).list_jobs(
        current_user.id,
        status=status,
        platform=platform,
        top_only=top_only,
        page=page,
        page_size=page_size,
    )
    latest = await SearchHistoryRepository(db).get_latest(current_user.id)
    return JobListResponse(
        items=[JobResponse.model_validate(j) for j in jobs],
        total=total,
        page=page,
        page_size=page_size,
        next_scheduled_search=next_scheduled_search_iso(),
        last_search_at=latest.completed_at if latest else None,
    )


@router.post("/search/trigger", response_model=TriggerSearchResponse)
async def trigger_search(
    body: Optional[TriggerSearchRequest] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TriggerSearchResponse:
    """Manual trigger (also used for demos). Production runs via Celery Beat at 11:00 AM IST.

    Accepts an optional JSON body: { "technologies": ["React", "TypeScript"] }
    Omitting the body or sending {} triggers a resume-only search.
    """
    technologies = body.technologies if body else None
    min_exp = body.min_experience if body else None
    max_exp = body.max_experience if body else None
    role = body.role if body else None
    location = body.location if body else None
    try:
        from app.workers.tasks import run_daily_job_search_for_user

        task = run_daily_job_search_for_user.delay(str(current_user.id))
        return TriggerSearchResponse(
            message="Daily job search queued",
            task_id=task.id,
        )
    except Exception:
        history = await DailyJobSearchService(db).run_for_user(
            current_user.id,
            technologies=technologies,
            min_experience=min_exp,
            max_experience=max_exp,
            role=role,
            location=location,
        )
        return TriggerSearchResponse(
            message="Daily job search completed synchronously",
            search_id=history.id,
        )


@router.get("/reports/latest")
async def download_latest_excel(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    latest = await SearchHistoryRepository(db).get_latest(current_user.id)
    if not latest or not latest.excel_report_path:
        raise NotFoundError("No Excel report available yet")
    path = Path(latest.excel_report_path)
    if not path.exists():
        raise NotFoundError("Excel report file missing")
    return FileResponse(
        path,
        filename="Daily_Job_Report.xlsx",
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@router.get("/history/list", response_model=list[SearchHistoryResponse])
async def search_history(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SearchHistoryResponse]:
    rows = await SearchHistoryRepository(db).list_for_user(current_user.id)
    return [SearchHistoryResponse.model_validate(r) for r in rows]


@router.get("/{job_id}", response_model=JobResponse)
async def get_job(
    job_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JobResponse:
    job = await JobRepository(db).get_by_id(current_user.id, job_id)
    if not job:
        raise NotFoundError("Job not found")
    return JobResponse.model_validate(job)


@router.patch("/{job_id}/status", response_model=JobResponse)
async def update_job_status(
    job_id: UUID,
    payload: JobStatusUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JobResponse:
    job = await JobRepository(db).get_by_id(current_user.id, job_id)
    if not job:
        raise NotFoundError("Job not found")
    job.status = payload.status
    if payload.notes is not None:
        job.notes = payload.notes
    await db.commit()
    await db.refresh(job)
    return JobResponse.model_validate(job)
