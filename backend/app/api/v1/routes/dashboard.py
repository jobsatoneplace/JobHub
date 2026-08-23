from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto.schemas import DashboardStatsResponse, MessageResponse, NotificationResponse
from app.application.services.job_search import DashboardService
from app.api.deps.auth import get_current_user
from app.core.exceptions import NotFoundError
from app.infrastructure.database.models import User
from app.infrastructure.database.session import get_db
from app.infrastructure.repositories.repositories import NotificationRepository

router = APIRouter(tags=["Dashboard"])


@router.get("/dashboard/stats", response_model=DashboardStatsResponse)
async def dashboard_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DashboardStatsResponse:
    data = await DashboardService(db).get_stats(current_user.id)
    return DashboardStatsResponse(**data)


@router.get("/notifications", response_model=list[NotificationResponse])
async def list_notifications(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NotificationResponse]:
    rows = await NotificationRepository(db).list_for_user(current_user.id)
    return [NotificationResponse.model_validate(r) for r in rows]


@router.post("/notifications/{notification_id}/read", response_model=MessageResponse)
async def mark_notification_read(
    notification_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    row = await NotificationRepository(db).mark_read(current_user.id, notification_id)
    if not row:
        raise NotFoundError("Notification not found")
    await db.commit()
    return MessageResponse(message="Notification marked as read")
