from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto.schemas import RegisterRequest
from app.core.config import get_settings
from app.core.exceptions import ConflictError, NotFoundError, UnauthorizedError, ValidationError
from app.core.logging import get_logger
from app.core.security import (
    create_access_token,
    create_refresh_token,
    hash_password,
    verify_password,
)
from app.infrastructure.ai.resume_parser import ResumeParserService
from app.infrastructure.database.models import Resume, Skill, User
from app.infrastructure.repositories.repositories import ResumeRepository, UserRepository

logger = get_logger(__name__)


class AuthService:
    def __init__(self, session: AsyncSession) -> None:
        self.users = UserRepository(session)
        self.session = session

    async def register(self, payload: RegisterRequest) -> tuple[User, str, str]:
        existing = await self.users.get_by_email(payload.email)
        if existing:
            raise ConflictError("Email already registered")
        user = User(
            email=payload.email.lower(),
            full_name=payload.full_name,
            hashed_password=hash_password(payload.password),
            is_verified=True,
        )
        await self.users.create(user)
        await self.session.commit()
        return user, create_access_token(user.id, user.role), create_refresh_token(user.id)

    async def login(self, email: str, password: str) -> tuple[User, str, str]:
        user = await self.users.get_by_email(email)
        if not user or not user.hashed_password or not verify_password(password, user.hashed_password):
            raise UnauthorizedError("Invalid email or password")
        if not user.is_active:
            raise UnauthorizedError("Account is disabled")
        return user, create_access_token(user.id, user.role), create_refresh_token(user.id)

    async def login_or_register_google(
        self, *, email: str, full_name: str, google_id: str, avatar_url: Optional[str] = None
    ) -> tuple[User, str, str]:
        user = await self.users.get_by_google_id(google_id)
        if not user:
            user = await self.users.get_by_email(email)
            if user:
                user.google_id = google_id
                user.avatar_url = avatar_url or user.avatar_url
                user.is_verified = True
            else:
                user = User(
                    email=email.lower(),
                    full_name=full_name,
                    google_id=google_id,
                    avatar_url=avatar_url,
                    is_verified=True,
                )
                await self.users.create(user)
        await self.session.commit()
        return user, create_access_token(user.id, user.role), create_refresh_token(user.id)


class ResumeService:
    ALLOWED = {"pdf", "docx"}

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.resumes = ResumeRepository(session)
        self.users = UserRepository(session)
        self.parser = ResumeParserService()
        self.settings = get_settings()

    async def upload(self, user_id: UUID, filename: str, content: bytes) -> Resume:
        existing = await self.resumes.get_by_user(user_id)
        if existing:
            raise ConflictError(
                "Resume already uploaded. Profile is permanent — update preferences instead."
            )

        ext = filename.rsplit(".", 1)[-1].lower()
        if ext not in self.ALLOWED:
            raise ValidationError("Only PDF and DOCX resumes are supported")

        storage = Path(self.settings.storage_path) / "resumes" / str(user_id)
        storage.mkdir(parents=True, exist_ok=True)
        file_path = storage / f"resume.{ext}"
        file_path.write_bytes(content)

        parsed = await self.parser.parse(str(file_path), ext)
        resume = Resume(
            user_id=user_id,
            original_filename=filename,
            file_path=str(file_path),
            file_type=ext,
            raw_text=parsed.get("raw_text"),
            name=parsed.get("name"),
            email=parsed.get("email"),
            phone=parsed.get("phone"),
            current_company=parsed.get("current_company"),
            preferred_location=parsed.get("preferred_location"),
            preferred_role=parsed.get("preferred_role"),
            experience_years=parsed.get("experience_years"),
            summary=parsed.get("summary"),
            education=parsed.get("education"),
            projects=parsed.get("projects"),
            certifications=parsed.get("certifications"),
            experience=parsed.get("experience"),
            keywords=parsed.get("keywords"),
            ats_score=parsed.get("ats_score"),
            parsed_at=datetime.now(timezone.utc),
        )
        await self.resumes.create(resume)

        skills = [
            Skill(
                name=s["name"],
                category=s.get("category"),
                proficiency=s.get("proficiency"),
                years=s.get("years"),
                is_primary=bool(s.get("is_primary")),
            )
            for s in parsed.get("skills") or []
        ]
        await self.resumes.replace_skills(resume, skills)

        user = await self.users.get_by_id(user_id)
        if user:
            if parsed.get("preferred_location"):
                user.preferred_location = parsed["preferred_location"]
            if parsed.get("preferred_role"):
                user.preferred_role = parsed["preferred_role"]

        await self.session.commit()
        result = await self.resumes.get_by_user(user_id)
        assert result is not None
        logger.info("resume_uploaded", user_id=str(user_id), skills=len(skills))
        return result

    async def get(self, user_id: UUID) -> Resume:
        resume = await self.resumes.get_by_user(user_id)
        if not resume:
            raise NotFoundError("Resume not found — upload once to continue")
        return resume

    async def update_preferences(self, user_id: UUID, **fields) -> Resume:
        resume = await self.get(user_id)
        for key, value in fields.items():
            if value is not None and hasattr(resume, key):
                setattr(resume, key, value)
        await self.session.commit()
        return await self.get(user_id)
