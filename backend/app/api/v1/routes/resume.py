from fastapi import APIRouter, Depends, File, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto.schemas import ResumeResponse, ResumeUpdateRequest
from app.application.services.auth_resume import ResumeService
from app.api.deps.auth import get_current_user
from app.core.exceptions import ValidationError
from app.infrastructure.database.models import User
from app.infrastructure.database.session import get_db

router = APIRouter(prefix="/resume", tags=["Resume"])

MAX_SIZE = 10 * 1024 * 1024


@router.post("/upload", response_model=ResumeResponse, status_code=status.HTTP_201_CREATED)
async def upload_resume(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResumeResponse:
    if not file.filename:
        raise ValidationError("Filename required")
    content = await file.read()
    if len(content) > MAX_SIZE:
        raise ValidationError("File too large (max 10MB)")
    resume = await ResumeService(db).upload(current_user.id, file.filename, content)
    return ResumeResponse.model_validate(resume)


@router.get("/me", response_model=ResumeResponse)
async def get_resume(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResumeResponse:
    resume = await ResumeService(db).get(current_user.id)
    return ResumeResponse.model_validate(resume)


@router.patch("/me", response_model=ResumeResponse)
async def update_resume(
    payload: ResumeUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResumeResponse:
    resume = await ResumeService(db).update_preferences(
        current_user.id,
        preferred_location=payload.preferred_location,
        preferred_role=payload.preferred_role,
        current_company=payload.current_company,
        phone=payload.phone,
    )
    return ResumeResponse.model_validate(resume)
