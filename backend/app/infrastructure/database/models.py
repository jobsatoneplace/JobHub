from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[Optional[str]] = mapped_column(String(255))
    hashed_password: Mapped[Optional[str]] = mapped_column(String(255))
    google_id: Mapped[Optional[str]] = mapped_column(String(255), unique=True)
    role: Mapped[str] = mapped_column(String(50), default="user")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(512))
    preferred_location: Mapped[Optional[str]] = mapped_column(String(255))
    preferred_role: Mapped[Optional[str]] = mapped_column(String(255))
    notification_email: Mapped[bool] = mapped_column(Boolean, default=True)

    resume: Mapped[Optional["Resume"]] = relationship(back_populates="user", uselist=False)
    jobs: Mapped[list["Job"]] = relationship(back_populates="user")
    search_histories: Mapped[list["SearchHistory"]] = relationship(back_populates="user")
    notifications: Mapped[list["Notification"]] = relationship(back_populates="user")


class Resume(Base, TimestampMixin):
    __tablename__ = "resumes"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True
    )
    original_filename: Mapped[str] = mapped_column(String(255))
    file_path: Mapped[str] = mapped_column(String(512))
    file_type: Mapped[str] = mapped_column(String(20))
    raw_text: Mapped[Optional[str]] = mapped_column(Text)
    name: Mapped[Optional[str]] = mapped_column(String(255))
    email: Mapped[Optional[str]] = mapped_column(String(255))
    phone: Mapped[Optional[str]] = mapped_column(String(50))
    current_company: Mapped[Optional[str]] = mapped_column(String(255))
    preferred_location: Mapped[Optional[str]] = mapped_column(String(255))
    preferred_role: Mapped[Optional[str]] = mapped_column(String(255))
    experience_years: Mapped[Optional[float]] = mapped_column(Numeric(4, 1))
    summary: Mapped[Optional[str]] = mapped_column(Text)
    education: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    projects: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    certifications: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    experience: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    keywords: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    ats_score: Mapped[Optional[float]] = mapped_column(Numeric(5, 2))
    parsed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    user: Mapped["User"] = relationship(back_populates="resume")
    skills: Mapped[list["Skill"]] = relationship(back_populates="resume", cascade="all, delete-orphan")


class Skill(Base, TimestampMixin):
    __tablename__ = "skills"
    __table_args__ = (UniqueConstraint("resume_id", "name", name="uq_resume_skill"),)

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    resume_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("resumes.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100), index=True)
    category: Mapped[Optional[str]] = mapped_column(String(100))
    proficiency: Mapped[Optional[str]] = mapped_column(String(50))
    years: Mapped[Optional[float]] = mapped_column(Numeric(4, 1))
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)

    resume: Mapped["Resume"] = relationship(back_populates="skills")


class Company(Base, TimestampMixin):
    __tablename__ = "companies"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    logo_url: Mapped[Optional[str]] = mapped_column(String(512))
    website: Mapped[Optional[str]] = mapped_column(String(512))
    industry: Mapped[Optional[str]] = mapped_column(String(255))

    jobs: Mapped[list["Job"]] = relationship(back_populates="company")


class Job(Base, TimestampMixin):
    __tablename__ = "jobs"
    __table_args__ = (
        UniqueConstraint("user_id", "fingerprint", name="uq_user_job_fingerprint"),
    )

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    company_id: Mapped[Optional[UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("companies.id", ondelete="SET NULL")
    )
    search_history_id: Mapped[Optional[UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("search_history.id", ondelete="SET NULL")
    )
    title: Mapped[str] = mapped_column(String(255), index=True)
    platform: Mapped[str] = mapped_column(String(50), index=True)
    location: Mapped[Optional[str]] = mapped_column(String(255))
    experience: Mapped[Optional[str]] = mapped_column(String(100))
    salary: Mapped[Optional[str]] = mapped_column(String(100))
    job_url: Mapped[str] = mapped_column(String(1024))
    description: Mapped[Optional[str]] = mapped_column(Text)
    required_skills: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    match_score: Mapped[float] = mapped_column(Numeric(5, 2), default=0)
    why_matched: Mapped[Optional[str]] = mapped_column(Text)
    missing_skills: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    ai_recommendation: Mapped[Optional[str]] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(50), default="new", index=True)
    posted_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    fingerprint: Mapped[str] = mapped_column(String(64), index=True)
    is_top_match: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    search_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    user: Mapped["User"] = relationship(back_populates="jobs")
    company: Mapped[Optional["Company"]] = relationship(back_populates="jobs")
    search_history: Mapped[Optional["SearchHistory"]] = relationship(back_populates="jobs")


class SearchHistory(Base, TimestampMixin):
    __tablename__ = "search_history"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(50), default="running")
    jobs_found: Mapped[int] = mapped_column(Integer, default=0)
    jobs_after_dedupe: Mapped[int] = mapped_column(Integer, default=0)
    top_jobs_selected: Mapped[int] = mapped_column(Integer, default=0)
    platforms_searched: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    excel_report_path: Mapped[Optional[str]] = mapped_column(String(512))
    error_message: Mapped[Optional[str]] = mapped_column(Text)
    search_filters_used: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)
    metadata_json: Mapped[Optional[dict]] = mapped_column("metadata", JSONB, default=dict)

    user: Mapped["User"] = relationship(back_populates="search_histories")
    jobs: Mapped[list["Job"]] = relationship(back_populates="search_history")


class DashboardStatistic(Base, TimestampMixin):
    __tablename__ = "dashboard_statistics"
    __table_args__ = (UniqueConstraint("user_id", "stat_date", name="uq_user_stat_date"),)

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    stat_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    total_jobs: Mapped[int] = mapped_column(Integer, default=0)
    applied: Mapped[int] = mapped_column(Integer, default=0)
    saved: Mapped[int] = mapped_column(Integer, default=0)
    ignored: Mapped[int] = mapped_column(Integer, default=0)
    pending: Mapped[int] = mapped_column(Integer, default=0)
    avg_match_score: Mapped[float] = mapped_column(Numeric(5, 2), default=0)
    platform_distribution: Mapped[Optional[dict]] = mapped_column(JSONB, default=dict)
    top_skills: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    top_companies: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)
    top_roles: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)


class Notification(Base, TimestampMixin):
    __tablename__ = "notifications"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(255))
    message: Mapped[str] = mapped_column(Text)
    type: Mapped[str] = mapped_column(String(50), default="info")
    channel: Mapped[str] = mapped_column(String(50), default="in_app")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    metadata_json: Mapped[Optional[dict]] = mapped_column("metadata", JSONB, default=dict)

    user: Mapped["User"] = relationship(back_populates="notifications")


class AuditLog(Base, TimestampMixin):
    __tablename__ = "audit_logs"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[Optional[UUID]] = mapped_column(UUID(as_uuid=True), index=True)
    action: Mapped[str] = mapped_column(String(100), index=True)
    resource: Mapped[Optional[str]] = mapped_column(String(100))
    resource_id: Mapped[Optional[str]] = mapped_column(String(100))
    ip_address: Mapped[Optional[str]] = mapped_column(String(64))
    details: Mapped[Optional[dict]] = mapped_column(JSONB, default=dict)


class ApplicationRecord(Base, TimestampMixin):
    """Tracks every auto-apply attempt — one row per job application attempt.

    Only ``status == 'submitted'`` means the application was actually sent.
    All other terminal states (failed, skipped, unknown) are kept distinct so
    reports never over-count successful applications.
    """

    __tablename__ = "application_records"

    id: Mapped[UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    # Reference to the Job row (nullable — job may have been cleared)
    job_id: Mapped[Optional[UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="SET NULL"), index=True, nullable=True
    )

    # Snapshot fields (preserved even if Job row is deleted)
    job_title: Mapped[str] = mapped_column(String(255))
    company: Mapped[str] = mapped_column(String(255))
    job_url: Mapped[str] = mapped_column(String(1024))
    platform: Mapped[Optional[str]] = mapped_column(String(50))
    match_score: Mapped[Optional[float]] = mapped_column(Numeric(5, 2))

    # Application lifecycle
    status: Mapped[str] = mapped_column(
        String(50), default="queued", index=True
    )  # ApplicationStatus enum values
    queued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    opened_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    submitted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    # Form-filling progress
    steps_completed: Mapped[int] = mapped_column(Integer, default=0)
    total_steps: Mapped[Optional[int]] = mapped_column(Integer)
    current_step_name: Mapped[Optional[str]] = mapped_column(String(100))

    # Artifacts used
    cover_letter_used: Mapped[Optional[str]] = mapped_column(Text)
    resume_filename: Mapped[Optional[str]] = mapped_column(String(255))

    # Outcome
    submission_result: Mapped[Optional[str]] = mapped_column(String(50))  # success|failed|unknown
    error_message: Mapped[Optional[str]] = mapped_column(Text)
    notes: Mapped[Optional[str]] = mapped_column(Text)

    # Questions that needed user input (JSON array of {question, answer, answered_by})
    questions_log: Mapped[Optional[dict]] = mapped_column(JSONB, default=list)

    # Adapter that handled this application
    adapter_used: Mapped[Optional[str]] = mapped_column(String(100))

    user: Mapped["User"] = relationship("User")
    job: Mapped[Optional["Job"]] = relationship("Job")

