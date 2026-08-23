from celery import Celery
from celery.schedules import crontab

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "ai_job_finder",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
    include=["app.workers.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone=settings.scheduler_timezone,
    enable_utc=True,
    task_track_started=True,
    worker_prefetch_multiplier=1,
    beat_schedule={
        "daily-job-search-ist": {
            "task": "app.workers.tasks.run_daily_job_search_all_users",
            "schedule": crontab(
                hour=settings.daily_search_hour,
                minute=settings.daily_search_minute,
            ),
            "options": {"expires": 3600},
        },
        "daily-email-summary-ist": {
            "task": "app.workers.tasks.send_pending_email_summaries",
            "schedule": crontab(
                hour=settings.email_summary_hour,
                minute=settings.email_summary_minute,
            ),
            "options": {"expires": 3600},
        },
    },
)
