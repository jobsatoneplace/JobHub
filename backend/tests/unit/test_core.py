from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from app.application.services.deduplication import (
    deduplicate_jobs,
    filter_infra_jobs,
    is_infra_related,
    job_fingerprint,
)
from app.domain.interfaces.job_platform import RawJobListing
from app.infrastructure.ai.matching_engine import MatchingEngine
from app.infrastructure.storage.excel_service import ExcelReportService


def test_job_fingerprint_stable():
    a = job_fingerprint("DevOps Engineer", "Amazon", "Bengaluru")
    b = job_fingerprint("devops engineer", "amazon", "bengaluru")
    assert a == b


def test_is_infra_related_accepts_devops():
    assert is_infra_related("Senior DevOps Engineer", "Kubernetes Terraform AWS")


def test_is_infra_related_rejects_java():
    assert not is_infra_related("Java Developer", "Spring Boot microservices")


def test_deduplicate_jobs():
    jobs = [
        RawJobListing("DevOps Engineer", "Amazon", "naukri", "BLR", "5", "20 LPA", "https://a", "AWS Docker", ["AWS"]),
        RawJobListing("DevOps Engineer", "Amazon", "linkedin", "BLR", "5", "20 LPA", "https://b", "AWS Docker", ["AWS"]),
        RawJobListing("SRE", "Google", "indeed", "HYD", "4", "30 LPA", "https://c", "SRE K8s", ["Kubernetes"]),
    ]
    unique = deduplicate_jobs(jobs)
    assert len(unique) == 2


def test_filter_infra_jobs():
    jobs = [
        RawJobListing("Cloud Engineer", "MS", "naukri", "Pune", None, None, "https://x", "Azure DevOps", ["Azure"]),
        RawJobListing("React Developer", "Startup", "naukri", "Pune", None, None, "https://y", "React JS", ["React"]),
    ]
    filtered = filter_infra_jobs(jobs)
    assert len(filtered) == 1
    assert filtered[0].title == "Cloud Engineer"


def test_matching_engine_heuristic():
    engine = MatchingEngine()
    job = RawJobListing(
        title="Senior DevOps Engineer",
        company="Infosys",
        platform="naukri",
        location="Bengaluru",
        experience="4-8 years",
        salary="20-30 LPA",
        job_url="https://www.naukri.com/devops-engineer-jobs",
        description="AWS Kubernetes Terraform Docker Jenkins CI/CD Linux",
        required_skills=["AWS", "Kubernetes", "Terraform", "Docker", "Jenkins"],
    )
    result = engine._score_heuristic(
        job,
        user_selected_skills=["AWS", "Docker", "Kubernetes", "Terraform", "Linux"],
        resume_skills=["AWS", "Docker", "Kubernetes", "Terraform", "Linux"],
        preferred_role="DevOps Engineer",
        preferred_location="Bengaluru",
        min_experience_years=4,
        max_experience_years=8,
    )
    assert result.match_score >= 60
    assert "Matched" in result.why_matched


def test_excel_report_generation(tmp_path, monkeypatch):
    service = ExcelReportService()
    monkeypatch.setattr(service, "reports_dir", tmp_path)
    path = service.generate(
        user_id=uuid4(),
        jobs=[
            {
                "company": "Amazon",
                "title": "DevOps Engineer",
                "platform": "naukri",
                "location": "Bengaluru",
                "experience": "5 years",
                "salary": "25 LPA",
                "job_url": "https://www.naukri.com",
                "match_score": 88.5,
                "status": "new",
                "notes": "Strong fit",
            }
        ],
        report_date=datetime.now(timezone.utc),
    )
    assert path.endswith(".xlsx")
    assert Path(path).exists()
