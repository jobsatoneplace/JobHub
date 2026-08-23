from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- Auth ----------
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=255)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class GoogleAuthRequest(BaseModel):
    id_token: str


class UserResponse(ORMModel):
    id: UUID
    email: EmailStr
    full_name: Optional[str] = None
    role: str
    is_active: bool
    is_verified: bool
    avatar_url: Optional[str] = None
    preferred_location: Optional[str] = None
    preferred_role: Optional[str] = None
    notification_email: bool
    created_at: datetime


# ---------- Resume ----------
class SkillResponse(ORMModel):
    id: UUID
    name: str
    category: Optional[str] = None
    proficiency: Optional[str] = None
    years: Optional[float] = None
    is_primary: bool = False


class ResumeResponse(ORMModel):
    id: UUID
    original_filename: str
    file_type: str
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    current_company: Optional[str] = None
    preferred_location: Optional[str] = None
    preferred_role: Optional[str] = None
    experience_years: Optional[float] = None
    summary: Optional[str] = None
    education: Optional[List[Any]] = None
    projects: Optional[List[Any]] = None
    certifications: Optional[List[Any]] = None
    experience: Optional[List[Any]] = None
    keywords: Optional[List[Any]] = None
    ats_score: Optional[float] = None
    parsed_at: Optional[datetime] = None
    is_active: bool
    skills: List[SkillResponse] = []
    created_at: datetime


class ResumeUpdateRequest(BaseModel):
    preferred_location: Optional[str] = None
    preferred_role: Optional[str] = None
    current_company: Optional[str] = None
    phone: Optional[str] = None


# ---------- Jobs ----------
class CompanyResponse(ORMModel):
    id: UUID
    name: str
    logo_url: Optional[str] = None
    website: Optional[str] = None


class JobResponse(ORMModel):
    id: UUID
    title: str
    platform: str
    location: Optional[str] = None
    experience: Optional[str] = None
    salary: Optional[str] = None
    job_url: str
    description: Optional[str] = None
    required_skills: Optional[List[str]] = None
    match_score: float
    why_matched: Optional[str] = None
    missing_skills: Optional[List[str]] = None
    ai_recommendation: Optional[str] = None
    status: str
    posted_date: Optional[datetime] = None
    is_top_match: bool
    notes: Optional[str] = None
    search_date: datetime
    company: Optional[CompanyResponse] = None
    created_at: datetime


class JobStatusUpdate(BaseModel):
    status: str = Field(pattern="^(new|saved|ignored|applied|pending)$")
    notes: Optional[str] = None


class JobListResponse(BaseModel):
    items: List[JobResponse]
    total: int
    page: int
    page_size: int
    next_scheduled_search: Optional[str] = None
    last_search_at: Optional[datetime] = None


# ---------- Dashboard ----------
class DashboardStatsResponse(BaseModel):
    today_jobs: int
    applied: int
    saved: int
    ignored: int
    pending: int
    avg_match_score: float
    platform_distribution: Dict[str, int]
    top_companies: List[Dict[str, Any]]
    top_roles: List[Dict[str, Any]]
    top_skills: List[Dict[str, Any]]
    next_scheduled_search: str
    last_search_at: Optional[datetime] = None
    resume_uploaded: bool


class SearchHistoryResponse(ORMModel):
    id: UUID
    started_at: datetime
    completed_at: Optional[datetime] = None
    status: str
    jobs_found: int
    jobs_after_dedupe: int
    top_jobs_selected: int
    platforms_searched: Optional[List[str]] = None
    excel_report_path: Optional[str] = None
    search_filters_used: Optional[Dict[str, Any]] = None
    created_at: datetime


class NotificationResponse(ORMModel):
    id: UUID
    title: str
    message: str
    type: str
    channel: str
    is_read: bool
    created_at: datetime


class TriggerSearchRequest(BaseModel):
    technologies: Optional[List[str]] = None
    min_experience: Optional[float] = Field(None, ge=0)
    max_experience: Optional[float] = Field(None, ge=0)
    role: Optional[str] = None
    location: Optional[str] = None

    @model_validator(mode="after")
    def validate_experience_range(self) -> "TriggerSearchRequest":
        if (
            self.min_experience is not None
            and self.max_experience is not None
            and self.min_experience > self.max_experience
        ):
            raise ValueError("min_experience must be <= max_experience")
        return self


class TriggerSearchResponse(BaseModel):
    message: str
    search_id: Optional[UUID] = None
    task_id: Optional[str] = None


class MessageResponse(BaseModel):
    message: str
    success: bool = True


# ---------- Auto Apply ----------
class AutoApplyJobInput(BaseModel):
    """Minimal job descriptor sent by the extension when enqueuing."""

    id: Optional[str] = None  # job ID from localStorage (may be string or UUID)
    title: str
    company: str
    url: str
    platform: Optional[str] = None
    match: Optional[float] = Field(None, ge=0, le=100)


class EnqueueRequest(BaseModel):
    jobs: List[AutoApplyJobInput] = Field(..., min_length=1)


class ApplicationRecordResponse(ORMModel):
    id: UUID
    job_id: Optional[UUID] = None
    job_title: str
    company: str
    job_url: str
    platform: Optional[str] = None
    match_score: Optional[float] = None
    status: str
    queued_at: datetime
    opened_at: Optional[datetime] = None
    submitted_at: Optional[datetime] = None
    steps_completed: int = 0
    total_steps: Optional[int] = None
    current_step_name: Optional[str] = None
    cover_letter_used: Optional[str] = None
    resume_filename: Optional[str] = None
    submission_result: Optional[str] = None
    error_message: Optional[str] = None
    notes: Optional[str] = None
    adapter_used: Optional[str] = None
    questions_log: Optional[List[Any]] = None
    created_at: datetime


class ApplicationStatusUpdate(BaseModel):
    """Sent by the Chrome Extension after each lifecycle event."""

    status: str = Field(
        pattern="^(queued|opened|in-progress|needs-user-input|submitted|failed|skipped|unknown)$"
    )
    error_message: Optional[str] = None
    submission_result: Optional[str] = Field(None, pattern="^(success|failed|unknown)$")
    steps_completed: Optional[int] = Field(None, ge=0)
    total_steps: Optional[int] = Field(None, ge=1)
    current_step_name: Optional[str] = None
    cover_letter_used: Optional[str] = None
    notes: Optional[str] = None
    adapter_used: Optional[str] = None


class QuestionLogRequest(BaseModel):
    question: str
    answer: Optional[str] = None
    answered_by: str = Field(pattern="^(profile|ai|user)$")


class ClassifyQuestionRequest(BaseModel):
    question: str
    profile: Dict[str, Any]
    application_answers: Dict[str, Any] = Field(default_factory=dict)


class ClassifyQuestionResponse(BaseModel):
    category: str
    skill: Optional[str] = None
    answer: Optional[str] = None
    confidence: float
    needs_user_input: bool
    reason: str


class AutoApplySummaryResponse(BaseModel):
    queued: int = 0
    opened: int = 0
    in_progress: int = 0
    needs_user_input: int = 0
    submitted: int = 0
    failed: int = 0
    skipped: int = 0
    unknown: int = 0

