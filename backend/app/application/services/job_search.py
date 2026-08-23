from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import NotFoundError, ValidationError
from app.core.logging import get_logger
from app.application.services.deduplication import (
    deduplicate_jobs,
    filter_infra_jobs,
    job_fingerprint,
)
from app.infrastructure.ai.matching_engine import MatchingEngine
from app.infrastructure.database.models import (
    DashboardStatistic,
    Job,
    Notification,
    SearchHistory,
)
from app.infrastructure.email.email_service import EmailService
from app.infrastructure.platforms.registry import PlatformRegistry
from app.domain.interfaces.job_platform import JobSearchCriteria
from app.infrastructure.repositories.repositories import (
    CompanyRepository,
    DashboardRepository,
    JobRepository,
    NotificationRepository,
    ResumeRepository,
    SearchHistoryRepository,
    UserRepository,
)
from app.infrastructure.storage.excel_service import ExcelReportService

logger = get_logger(__name__)


def next_scheduled_search_iso() -> str:
    settings = get_settings()
    tz = ZoneInfo(settings.scheduler_timezone)
    now = datetime.now(tz)
    target = now.replace(
        hour=settings.daily_search_hour,
        minute=settings.daily_search_minute,
        second=0,
        microsecond=0,
    )
    if now >= target:
        target = target + timedelta(days=1)
    return target.isoformat()


class DailyJobSearchService:
    """Orchestrates: search → filter → dedupe → match → top 10 → store → excel → notify."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.settings = get_settings()
        self.users = UserRepository(session)
        self.resumes = ResumeRepository(session)
        self.jobs = JobRepository(session)
        self.companies = CompanyRepository(session)
        self.history = SearchHistoryRepository(session)
        self.notifications = NotificationRepository(session)
        self.dashboard = DashboardRepository(session)
        self.platforms = PlatformRegistry()
        self.matcher = MatchingEngine()
        self.excel = ExcelReportService()
        self.email = EmailService()

    async def run_for_user(
        self,
        user_id: UUID,
        technologies: Optional[List[str]] = None,
        min_experience: Optional[float] = None,
        max_experience: Optional[float] = None,
        role: Optional[str] = None,
        location: Optional[str] = None,
    ) -> SearchHistory:
        user = await self.users.get_by_id(user_id)
        if not user:
            raise NotFoundError("User not found")
        resume = await self.resumes.get_by_user(user_id)

        user_techs = [t.strip() for t in (technologies or []) if t.strip()]
        user_role = role.strip() if role and role.strip() else None
        user_location = location.strip() if location and location.strip() else None
        search_min_exp = float(min_experience) if min_experience is not None else None
        search_max_exp = float(max_experience) if max_experience is not None else None

        search_filters_used = {
            "technologies": user_techs,
            "min_experience": search_min_exp,
            "max_experience": search_max_exp,
            "role": user_role,
            "location": user_location,
        }

        history = SearchHistory(
            user_id=user_id,
            status="running",
            platforms_searched=self.platforms.names(),
            started_at=datetime.now(timezone.utc),
            search_filters_used=search_filters_used,
        )
        await self.history.create(history)
        await self.session.flush()

        try:
            resume_skills_for_context: List[str] = [s.name for s in resume.skills] if resume else []
            resume_summary_for_context: Optional[str] = resume.summary if resume else None

            criteria = JobSearchCriteria(
                roles=[user_role] if user_role else [],
                skills=user_techs,
                location=user_location,
                min_experience_years=search_min_exp,
                max_experience_years=search_max_exp,
                keywords=list(dict.fromkeys(user_techs)),
            )

            raw_jobs = []
            for adapter in self.platforms.all_enabled():
                listings = await adapter.search(criteria)
                raw_jobs.extend(listings)
                logger.info("platform_search_done", platform=adapter.name, count=len(listings))

            filtered = filter_infra_jobs(raw_jobs)
            unique = deduplicate_jobs(filtered)

            scored: List[Dict[str, Any]] = []
            for listing in unique:
                fp = job_fingerprint(listing.title, listing.company, listing.location)
                if await self.jobs.fingerprint_exists(user_id, fp):
                    continue
                match = self.matcher.score_job(
                    listing,
                    user_selected_skills=user_techs,
                    resume_skills=resume_skills_for_context,
                    preferred_role=user_role,
                    preferred_location=user_location,
                    min_experience_years=search_min_exp,
                    max_experience_years=search_max_exp,
                    resume_summary=resume_summary_for_context,
                )
                scored.append(
                    {
                        "listing": listing,
                        "fingerprint": fp,
                        "match_score": match.match_score,
                        "why_matched": match.why_matched,
                        "missing_skills": match.missing_skills,
                        "ai_recommendation": match.ai_recommendation,
                    }
                )

            top = self.matcher.rank_top(scored, limit=self.settings.top_jobs_limit)
            saved_jobs: List[Dict[str, Any]] = []
            now = datetime.now(timezone.utc)

            for item in top:
                listing = item["listing"]
                company = await self.companies.get_or_create(listing.company, listing.logo_url)
                job = Job(
                    user_id=user_id,
                    company_id=company.id,
                    search_history_id=history.id,
                    title=listing.title,
                    platform=listing.platform,
                    location=listing.location,
                    experience=listing.experience,
                    salary=listing.salary,
                    job_url=listing.job_url,
                    description=listing.description,
                    required_skills=listing.required_skills,
                    match_score=item["match_score"],
                    why_matched=item["why_matched"],
                    missing_skills=item["missing_skills"],
                    ai_recommendation=item["ai_recommendation"],
                    status="new",
                    posted_date=listing.posted_date,
                    fingerprint=item["fingerprint"],
                    is_top_match=True,
                    search_date=now,
                )
                await self.jobs.create(job)
                saved_jobs.append(
                    {
                        "company": listing.company,
                        "title": listing.title,
                        "platform": listing.platform,
                        "location": listing.location,
                        "experience": listing.experience,
                        "salary": listing.salary,
                        "job_url": listing.job_url,
                        "match_score": item["match_score"],
                        "status": "new",
                        "ai_recommendation": item["ai_recommendation"],
                    }
                )

            excel_path = self.excel.generate(user_id=user_id, jobs=saved_jobs, report_date=now)

            history.status = "completed"
            history.completed_at = datetime.now(timezone.utc)
            history.jobs_found = len(raw_jobs)
            history.jobs_after_dedupe = len(unique)
            history.top_jobs_selected = len(saved_jobs)
            history.excel_report_path = excel_path

            await self._update_dashboard(user_id, now)
            await self.notifications.create(
                Notification(
                    user_id=user_id,
                    title="Daily job search complete",
                    message=f"Found {len(saved_jobs)} top job matches. Excel report ready.",
                    type="success",
                    channel="in_app",
                    metadata_json={"search_id": str(history.id)},
                )
            )

            if user.notification_email:
                await self.email.send_daily_summary(
                    to_email=user.email,
                    full_name=user.full_name,
                    jobs_found=len(saved_jobs),
                    top_matches=saved_jobs,
                    dashboard_url=f"{self.settings.frontend_url}/dashboard",
                    excel_path=excel_path,
                )

            await self.session.commit()
            logger.info(
                "daily_search_complete",
                user_id=str(user_id),
                top=len(saved_jobs),
                found=len(raw_jobs),
            )
            return history
        except Exception as exc:  # noqa: BLE001
            history.status = "failed"
            history.error_message = str(exc)
            history.completed_at = datetime.now(timezone.utc)
            await self.session.commit()
            logger.exception("daily_search_failed", user_id=str(user_id), error=str(exc))
            raise

    async def _update_dashboard(self, user_id: UUID, stat_date: datetime) -> None:
        counts = await self.dashboard.counts_by_status(user_id)
        top_jobs = await self.jobs.latest_top_jobs(user_id, limit=50)
        platform_dist: Dict[str, int] = {}
        companies: Dict[str, int] = {}
        roles: Dict[str, int] = {}
        skills: Dict[str, int] = {}
        scores = []
        for job in top_jobs:
            platform_dist[job.platform] = platform_dist.get(job.platform, 0) + 1
            if job.company:
                companies[job.company.name] = companies.get(job.company.name, 0) + 1
            roles[job.title] = roles.get(job.title, 0) + 1
            for skill in job.required_skills or []:
                skills[skill] = skills.get(skill, 0) + 1
            scores.append(float(job.match_score or 0))

        def top_n(d: Dict[str, int], n: int = 5) -> List[Dict[str, Any]]:
            return [{"name": k, "count": v} for k, v in sorted(d.items(), key=lambda x: -x[1])[:n]]

        await self.dashboard.upsert(
            DashboardStatistic(
                user_id=user_id,
                stat_date=stat_date,
                total_jobs=sum(counts.values()),
                applied=counts.get("applied", 0),
                saved=counts.get("saved", 0),
                ignored=counts.get("ignored", 0),
                pending=counts.get("pending", 0) + counts.get("new", 0),
                avg_match_score=round(sum(scores) / len(scores), 2) if scores else 0,
                platform_distribution=platform_dist,
                top_companies=top_n(companies),
                top_roles=top_n(roles),
                top_skills=top_n(skills),
            )
        )


class DashboardService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.jobs = JobRepository(session)
        self.history = SearchHistoryRepository(session)
        self.dashboard = DashboardRepository(session)
        self.resumes = ResumeRepository(session)

    async def get_stats(self, user_id: UUID) -> dict:
        counts = await self.dashboard.counts_by_status(user_id)
        latest = await self.history.get_latest(user_id)
        top_jobs = await self.jobs.latest_top_jobs(user_id, limit=50)
        resume = await self.resumes.get_by_user(user_id)

        platform_dist: Dict[str, int] = {}
        companies: Dict[str, int] = {}
        roles: Dict[str, int] = {}
        skills: Dict[str, int] = {}
        scores = []
        for job in top_jobs:
            platform_dist[job.platform] = platform_dist.get(job.platform, 0) + 1
            if job.company:
                companies[job.company.name] = companies.get(job.company.name, 0) + 1
            roles[job.title] = roles.get(job.title, 0) + 1
            for skill in job.required_skills or []:
                skills[skill] = skills.get(skill, 0) + 1
            scores.append(float(job.match_score or 0))

        def top_n(d: Dict[str, int], n: int = 5) -> List[Dict[str, Any]]:
            return [{"name": k, "count": v} for k, v in sorted(d.items(), key=lambda x: -x[1])[:n]]

        today = datetime.now(timezone.utc).date()
        today_jobs = sum(1 for j in top_jobs if j.search_date and j.search_date.date() == today)

        return {
            "today_jobs": today_jobs or len([j for j in top_jobs if j.is_top_match][:10]),
            "applied": counts.get("applied", 0),
            "saved": counts.get("saved", 0),
            "ignored": counts.get("ignored", 0),
            "pending": counts.get("pending", 0) + counts.get("new", 0),
            "avg_match_score": round(sum(scores) / len(scores), 2) if scores else 0,
            "platform_distribution": platform_dist,
            "top_companies": top_n(companies),
            "top_roles": top_n(roles),
            "top_skills": top_n(skills),
            "next_scheduled_search": next_scheduled_search_iso(),
            "last_search_at": latest.completed_at if latest else None,
            "resume_uploaded": resume is not None,
        }
