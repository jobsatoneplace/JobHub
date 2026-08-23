from functools import lru_cache
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "AI Job Finder"
    app_env: str = "development"
    debug: bool = True
    secret_key: str = "change-me"
    api_v1_prefix: str = "/api/v1"
    frontend_url: str = "http://localhost:3000"
    backend_url: str = "http://localhost:8000"
    allowed_origins: str = "http://localhost:3000"

    database_url: str = (
        "postgresql+asyncpg://aijobfinder:aijobfinder_secret@localhost:5432/ai_job_finder"
    )
    database_url_sync: str = (
        "postgresql://aijobfinder:aijobfinder_secret@localhost:5432/ai_job_finder"
    )

    redis_url: str = "redis://localhost:6379/0"
    celery_broker_url: str = "amqp://guest:guest@localhost:5672//"
    celery_result_backend: str = "redis://localhost:6379/1"

    jwt_secret_key: str = "change-me-jwt"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    refresh_token_expire_days: int = 7

    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/api/v1/auth/google/callback"

    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "noreply@aijobfinder.app"
    email_enabled: bool = False

    aws_access_key_id: str = ""
    aws_secret_access_key: str = ""
    aws_region: str = "ap-south-1"
    s3_bucket: str = "ai-job-finder"
    s3_enabled: bool = False

    scheduler_timezone: str = "Asia/Kolkata"
    daily_search_hour: int = 11
    daily_search_minute: int = 0
    email_summary_hour: int = 11
    email_summary_minute: int = 30
    top_jobs_limit: int = 10

    job_search_mode: str = "mock"
    storage_path: str = "storage"

    target_roles: List[str] = Field(
        default_factory=lambda: [
            "DevOps Engineer",
            "Cloud Engineer",
            "Azure Engineer",
            "AWS Engineer",
            "Platform Engineer",
            "Site Reliability Engineer",
            "SRE",
        ]
    )

    primary_skills: List[str] = Field(
        default_factory=lambda: [
            "AWS",
            "Microsoft Azure",
            "Azure DevOps",
            "Docker",
            "Kubernetes",
            "Terraform",
            "Jenkins",
            "Linux",
            "Git",
            "CI/CD",
            "Ansible",
            "Helm",
            "Bash",
            "Python",
            "Grafana",
            "Prometheus",
        ]
    )

    excluded_roles: List[str] = Field(
        default_factory=lambda: [
            "Java Developer",
            "Angular Developer",
            "React Developer",
            ".NET Developer",
            "Python Developer",
            "Data Analyst",
            "QA",
            "Support Engineer",
            "Manual Testing",
        ]
    )

    @property
    def cors_origins(self) -> List[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
