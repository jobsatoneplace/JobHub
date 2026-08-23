from __future__ import annotations

import json
import random
from datetime import datetime, timedelta, timezone
from typing import List
from urllib.parse import quote_plus

from app.core.config import get_settings
from app.domain.interfaces.job_platform import JobPlatformAdapter, JobSearchCriteria, RawJobListing


COMPANIES = [
    ("Amazon", "https://logo.clearbit.com/amazon.com"),
    ("Microsoft", "https://logo.clearbit.com/microsoft.com"),
    ("Google", "https://logo.clearbit.com/google.com"),
    ("Infosys", "https://logo.clearbit.com/infosys.com"),
    ("TCS", "https://logo.clearbit.com/tcs.com"),
    ("Wipro", "https://logo.clearbit.com/wipro.com"),
    ("Accenture", "https://logo.clearbit.com/accenture.com"),
    ("Capgemini", "https://logo.clearbit.com/capgemini.com"),
    ("Cognizant", "https://logo.clearbit.com/cognizant.com"),
    ("Deloitte", "https://logo.clearbit.com/deloitte.com"),
    ("Flipkart", "https://logo.clearbit.com/flipkart.com"),
    ("Razorpay", "https://logo.clearbit.com/razorpay.com"),
    ("PhonePe", "https://logo.clearbit.com/phonepe.com"),
    ("Zoho", "https://logo.clearbit.com/zoho.com"),
    ("Freshworks", "https://logo.clearbit.com/freshworks.com"),
]

LOCATIONS = [
    "Bengaluru",
    "Hyderabad",
    "Pune",
    "Chennai",
    "Mumbai",
    "Gurugram",
    "Noida",
    "Remote - India",
]

TITLES = [
    "Senior DevOps Engineer",
    "Cloud Engineer - AWS",
    "Azure DevOps Engineer",
    "Platform Engineer",
    "Site Reliability Engineer (SRE)",
    "AWS Cloud Engineer",
    "Kubernetes Platform Engineer",
    "DevOps Engineer - Terraform",
    "Cloud Infrastructure Engineer",
    "SRE - Observability",
]


def _official_search_url(platform: str, title: str, company: str) -> str:
    q = quote_plus(f"{title} {company}")
    mapping = {
        "naukri": f"https://www.naukri.com/{quote_plus(title.lower().replace(' ', '-'))}-jobs",
        "foundit": f"https://www.foundit.in/search/{quote_plus(title)}",
        "shine": f"https://www.shine.com/job-search/{quote_plus(title)}",
        "linkedin": f"https://www.linkedin.com/jobs/search/?keywords={q}",
        "indeed": f"https://in.indeed.com/jobs?q={q}",
        "wellfound": f"https://wellfound.com/jobs?query={q}",
        "instahyre": f"https://www.instahyre.com/search-jobs/?q={quote_plus(title)}",
    }
    return mapping.get(platform, f"https://www.google.com/search?q={q}+jobs")


class BaseMockPlatformAdapter(JobPlatformAdapter):
    """Deterministic mock listings that deep-link to official platform search/application pages."""

    def __init__(self, name: str, seed_offset: int = 0) -> None:
        self.name = name
        self.seed_offset = seed_offset

    async def search(self, criteria: JobSearchCriteria) -> List[RawJobListing]:
        settings = get_settings()
        if settings.job_search_mode == "live":
            return await self._live_search(criteria)
        return self._mock_search(criteria)

    async def _live_search(self, criteria: JobSearchCriteria) -> List[RawJobListing]:
        # Official API integrations can be plugged in here per platform.
        # Until API credentials are configured, fall back to mock listings with official URLs.
        return self._mock_search(criteria)

    def _mock_search(self, criteria: JobSearchCriteria) -> List[RawJobListing]:
        rng = random.Random(hash(self.name) + self.seed_offset + int(datetime.now(timezone.utc).strftime("%Y%m%d")))
        # Use criteria skills if available; avoid falling back to a hardcoded DevOps list
        skills = criteria.skills if criteria.skills else []
        count = rng.randint(4, 8)
        results: List[RawJobListing] = []

        # Seniority prefixes for mock title generation
        _SENIORITY = ["Senior", "Lead", "Principal", ""]
        # Generic domain-neutral role names used when criteria.roles is empty
        _GENERIC_TITLES = ["Software Engineer", "Developer", "Engineer", "Software Developer"]

        for i in range(count):
            # Title: derive from actual search criteria, not a hardcoded DevOps list
            if criteria.roles:
                seniority = rng.choice(_SENIORITY)
                base_role = rng.choice(criteria.roles)
                title = f"{seniority} {base_role}".strip() if seniority else base_role
            elif skills:
                seniority = rng.choice(_SENIORITY)
                base_title = rng.choice(_GENERIC_TITLES)
                title = f"{seniority} {base_title}".strip() if seniority else base_title
            else:
                # Absolute last resort: use the static DevOps TITLES list
                title = rng.choice(TITLES)

            company, logo = rng.choice(COMPANIES)
            location = criteria.location or rng.choice(LOCATIONS)
            selected_skills = rng.sample(skills, k=min(6, len(skills))) if skills else []
            if criteria.min_experience_years is not None and criteria.max_experience_years is not None:
                experience_str = f"{int(criteria.min_experience_years)}-{int(criteria.max_experience_years)} years"
            elif criteria.min_experience_years is not None:
                experience_str = f"{int(criteria.min_experience_years)}+ years"
            elif criteria.max_experience_years is not None:
                experience_str = f"0-{int(criteria.max_experience_years)} years"
            else:
                mock_max = rng.randint(3, 10)
                experience_str = f"{max(1, mock_max - 2)}-{mock_max} years"

            salary_lpa = rng.randint(12, 45)
            posted = datetime.now(timezone.utc) - timedelta(days=rng.randint(0, 5))
            skill_text = f" Must have hands-on experience with {', '.join(selected_skills[:4])}." if selected_skills else ""
            description = f"We are hiring a {title} at {company}.{skill_text}"
            results.append(
                RawJobListing(
                    title=title,
                    company=company,
                    platform=self.name,
                    location=location,
                    experience=experience_str,
                    salary=f"{salary_lpa}-{salary_lpa + 8} LPA",
                    job_url=_official_search_url(self.name, title, company),
                    description=description,
                    required_skills=selected_skills,
                    posted_date=posted,
                    logo_url=logo,
                )
            )
        return results


class NaukriAdapter(BaseMockPlatformAdapter):
    def __init__(self) -> None:
        super().__init__("naukri", 1)


class FounditAdapter(BaseMockPlatformAdapter):
    def __init__(self) -> None:
        super().__init__("foundit", 2)


class ShineAdapter(BaseMockPlatformAdapter):
    def __init__(self) -> None:
        super().__init__("shine", 3)


class LinkedInAdapter(BaseMockPlatformAdapter):
    def __init__(self) -> None:
        super().__init__("linkedin", 4)


class IndeedAdapter(BaseMockPlatformAdapter):
    def __init__(self) -> None:
        super().__init__("indeed", 5)


class WellfoundAdapter(BaseMockPlatformAdapter):
    def __init__(self) -> None:
        super().__init__("wellfound", 6)


class InstahyreAdapter(BaseMockPlatformAdapter):
    def __init__(self) -> None:
        super().__init__("instahyre", 7)


class PlatformRegistry:
    """Open/Closed: register new adapters without changing orchestration code."""

    def __init__(self) -> None:
        self._adapters: List[JobPlatformAdapter] = [
            NaukriAdapter(),
            FounditAdapter(),
            ShineAdapter(),
            LinkedInAdapter(),
            IndeedAdapter(),
            WellfoundAdapter(),
            InstahyreAdapter(),
        ]

    def register(self, adapter: JobPlatformAdapter) -> None:
        self._adapters.append(adapter)

    def all_enabled(self) -> List[JobPlatformAdapter]:
        return [a for a in self._adapters if a.enabled]

    def names(self) -> List[str]:
        return [a.name for a in self.all_enabled()]


def serialize_listing(listing: RawJobListing) -> str:
    return json.dumps(
        {
            "title": listing.title,
            "company": listing.company,
            "platform": listing.platform,
            "skills": listing.required_skills,
        }
    )
