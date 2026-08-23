from __future__ import annotations

import asyncio
from uuid import UUID

from app.core.logging import get_logger, setup_logging
from app.infrastructure.database.session import AsyncSessionLocal
from app.application.services.job_search import DailyJobSearchService
from app.infrastructure.repositories.repositories import UserRepository
from app.workers.celery_app import celery_app

setup_logging()
logger = get_logger(__name__)


def _run_async(coro):
    return asyncio.run(coro)


@celery_app.task(name="app.workers.tasks.run_daily_job_search_for_user", bind=True, max_retries=2)
def run_daily_job_search_for_user(self, user_id: str) -> dict:
    async def _inner() -> dict:
        async with AsyncSessionLocal() as session:
            # TODO: Scheduled runs currently pass no filters. A saved user search profile feature
            # will be needed to pass user-configured filters into background/daily scheduled runs.
            service = DailyJobSearchService(session)
            history = await service.run_for_user(UUID(user_id))
            return {
                "search_id": str(history.id),
                "status": history.status,
                "top_jobs": history.top_jobs_selected,
            }

    try:
        result = _run_async(_inner())
        logger.info("celery_user_search_done", user_id=user_id, result=result)
        return result
    except Exception as exc:  # noqa: BLE001
        logger.exception("celery_user_search_failed", user_id=user_id)
        raise self.retry(exc=exc, countdown=60)


@celery_app.task(name="app.workers.tasks.run_daily_job_search_all_users")
def run_daily_job_search_all_users() -> dict:
    async def _inner() -> dict:
        async with AsyncSessionLocal() as session:
            users = await UserRepository(session).list_active_with_resume()
            queued = []
            for user in users:
                task = run_daily_job_search_for_user.delay(str(user.id))
                queued.append({"user_id": str(user.id), "task_id": task.id})
            return {"queued": len(queued), "tasks": queued}

    result = _run_async(_inner())
    logger.info("celery_daily_search_queued", **result)
    return result


@celery_app.task(name="app.workers.tasks.send_pending_email_summaries")
def send_pending_email_summaries() -> dict:
    # Email is sent as part of the search workflow; this beat task is a hook for retries/reminders.
    logger.info("email_summary_beat_tick")
    return {"status": "ok"}
