from __future__ import annotations

from datetime import datetime
from typing import Optional, Sequence
from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.infrastructure.database.models import (
    Company,
    DashboardStatistic,
    Job,
    Notification,
    Resume,
    SearchHistory,
    Skill,
    User,
)


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, user_id: UUID) -> Optional[User]:
        result = await self.session.execute(
            select(User).options(selectinload(User.resume)).where(User.id == user_id)
        )
        return result.scalar_one_or_none()

    async def get_by_email(self, email: str) -> Optional[User]:
        result = await self.session.execute(select(User).where(User.email == email.lower()))
        return result.scalar_one_or_none()

    async def get_by_google_id(self, google_id: str) -> Optional[User]:
        result = await self.session.execute(select(User).where(User.google_id == google_id))
        return result.scalar_one_or_none()

    async def create(self, user: User) -> User:
        self.session.add(user)
        await self.session.flush()
        return user

    async def list_active_with_resume(self) -> Sequence[User]:
        result = await self.session.execute(
            select(User)
            .join(Resume, Resume.user_id == User.id)
            .where(User.is_active.is_(True), Resume.is_active.is_(True))
            .options(selectinload(User.resume).selectinload(Resume.skills))
        )
        return result.scalars().unique().all()


class ResumeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_user(self, user_id: UUID) -> Optional[Resume]:
        result = await self.session.execute(
            select(Resume)
            .options(selectinload(Resume.skills))
            .where(Resume.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def create(self, resume: Resume) -> Resume:
        self.session.add(resume)
        await self.session.flush()
        return resume

    async def replace_skills(self, resume: Resume, skills: list[Skill]) -> None:
        resume.skills.clear()
        await self.session.flush()
        for skill in skills:
            resume.skills.append(skill)
        await self.session.flush()


class CompanyRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_or_create(self, name: str, logo_url: Optional[str] = None) -> Company:
        result = await self.session.execute(select(Company).where(Company.name == name))
        company = result.scalar_one_or_none()
        if company:
            if logo_url and not company.logo_url:
                company.logo_url = logo_url
            return company
        company = Company(name=name, logo_url=logo_url)
        self.session.add(company)
        await self.session.flush()
        return company


class JobRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def fingerprint_exists(self, user_id: UUID, fingerprint: str) -> bool:
        result = await self.session.execute(
            select(Job.id).where(Job.user_id == user_id, Job.fingerprint == fingerprint).limit(1)
        )
        return result.scalar_one_or_none() is not None

    async def create(self, job: Job) -> Job:
        self.session.add(job)
        await self.session.flush()
        return job

    async def get_by_id(self, user_id: UUID, job_id: UUID) -> Optional[Job]:
        result = await self.session.execute(
            select(Job)
            .options(selectinload(Job.company))
            .where(Job.id == job_id, Job.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def list_jobs(
        self,
        user_id: UUID,
        *,
        status: Optional[str] = None,
        platform: Optional[str] = None,
        top_only: bool = False,
        search_date: Optional[datetime] = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[Sequence[Job], int]:
        filters = [Job.user_id == user_id]
        if status:
            filters.append(Job.status == status)
        if platform:
            filters.append(Job.platform == platform)
        if top_only:
            filters.append(Job.is_top_match.is_(True))
        if search_date:
            filters.append(func.date(Job.search_date) == search_date.date())

        count_q = select(func.count()).select_from(Job).where(*filters)
        total = (await self.session.execute(count_q)).scalar_one()

        stmt: Select = (
            select(Job)
            .options(selectinload(Job.company))
            .where(*filters)
            .order_by(Job.match_score.desc(), Job.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        result = await self.session.execute(stmt)
        return result.scalars().all(), total

    async def latest_top_jobs(self, user_id: UUID, limit: int = 10) -> Sequence[Job]:
        result = await self.session.execute(
            select(Job)
            .options(selectinload(Job.company))
            .where(Job.user_id == user_id, Job.is_top_match.is_(True))
            .order_by(Job.search_date.desc(), Job.match_score.desc())
            .limit(limit)
        )
        return result.scalars().all()


class SearchHistoryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, history: SearchHistory) -> SearchHistory:
        self.session.add(history)
        await self.session.flush()
        return history

    async def get_latest(self, user_id: UUID) -> Optional[SearchHistory]:
        result = await self.session.execute(
            select(SearchHistory)
            .where(SearchHistory.user_id == user_id)
            .order_by(SearchHistory.started_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def list_for_user(self, user_id: UUID, limit: int = 30) -> Sequence[SearchHistory]:
        result = await self.session.execute(
            select(SearchHistory)
            .where(SearchHistory.user_id == user_id)
            .order_by(SearchHistory.started_at.desc())
            .limit(limit)
        )
        return result.scalars().all()


class NotificationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, notification: Notification) -> Notification:
        self.session.add(notification)
        await self.session.flush()
        return notification

    async def list_for_user(self, user_id: UUID, limit: int = 50) -> Sequence[Notification]:
        result = await self.session.execute(
            select(Notification)
            .where(Notification.user_id == user_id)
            .order_by(Notification.created_at.desc())
            .limit(limit)
        )
        return result.scalars().all()

    async def mark_read(self, user_id: UUID, notification_id: UUID) -> Optional[Notification]:
        result = await self.session.execute(
            select(Notification).where(
                Notification.id == notification_id, Notification.user_id == user_id
            )
        )
        notification = result.scalar_one_or_none()
        if notification:
            notification.is_read = True
        return notification


class DashboardRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def upsert(self, stat: DashboardStatistic) -> DashboardStatistic:
        result = await self.session.execute(
            select(DashboardStatistic).where(
                DashboardStatistic.user_id == stat.user_id,
                func.date(DashboardStatistic.stat_date) == stat.stat_date.date(),
            )
        )
        existing = result.scalar_one_or_none()
        if existing:
            for field in (
                "total_jobs",
                "applied",
                "saved",
                "ignored",
                "pending",
                "avg_match_score",
                "platform_distribution",
                "top_skills",
                "top_companies",
                "top_roles",
            ):
                setattr(existing, field, getattr(stat, field))
            await self.session.flush()
            return existing
        self.session.add(stat)
        await self.session.flush()
        return stat

    async def counts_by_status(self, user_id: UUID) -> dict[str, int]:
        result = await self.session.execute(
            select(Job.status, func.count()).where(Job.user_id == user_id).group_by(Job.status)
        )
        return {row[0]: row[1] for row in result.all()}
