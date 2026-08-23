from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from typing import List, Optional


@dataclass
class RawJobListing:
    title: str
    company: str
    platform: str
    location: Optional[str]
    experience: Optional[str]
    salary: Optional[str]
    job_url: str
    description: str
    required_skills: List[str] = field(default_factory=list)
    posted_date: Optional[datetime] = None
    logo_url: Optional[str] = None


@dataclass
class JobSearchCriteria:
    roles: List[str]
    skills: List[str]
    location: Optional[str] = None
    min_experience_years: Optional[float] = None
    max_experience_years: Optional[float] = None
    keywords: List[str] = field(default_factory=list)
    remote: bool = False


class JobPlatformAdapter(ABC):
    """Strategy interface for job platforms — add new portals by implementing this."""

    name: str
    enabled: bool = True

    @abstractmethod
    async def search(self, criteria: JobSearchCriteria) -> List[RawJobListing]:
        raise NotImplementedError
