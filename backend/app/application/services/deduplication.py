from __future__ import annotations

import hashlib
import re
from typing import Iterable, List, Optional, Sequence, Set

from app.domain.interfaces.job_platform import RawJobListing


def normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip().lower())


def job_fingerprint(title: str, company: str, location: Optional[str] = None) -> str:
    base = f"{normalize_text(title)}|{normalize_text(company)}|{normalize_text(location or '')}"
    return hashlib.sha256(base.encode("utf-8")).hexdigest()


EXCLUDED_ROLE_PATTERNS = [
    r"\bjava\b(?!script)",
    r"\bangular\b",
    r"\breact\b",
    r"\b\.?net\b",
    r"\bdata\s*analyst\b",
    r"\bqa\b",
    r"\bmanual\s*test",
    r"\bsupport\s*engineer\b",
    r"\bfrontend\b",
    r"\bfront[- ]end\b",
    r"\bui\s*developer\b",
]

INFRA_KEYWORDS = [
    "devops",
    "sre",
    "site reliability",
    "cloud",
    "aws",
    "azure",
    "kubernetes",
    "k8s",
    "docker",
    "terraform",
    "jenkins",
    "platform engineer",
    "infrastructure",
    "ci/cd",
    "ansible",
    "helm",
    "prometheus",
    "grafana",
]


def is_infra_related(title: str, description: str = "") -> bool:
    text = f"{title} {description}".lower()
    for pattern in EXCLUDED_ROLE_PATTERNS:
        if re.search(pattern, text, re.IGNORECASE):
            # Allow if clearly infra-focused despite excluded token
            if not any(k in text for k in INFRA_KEYWORDS):
                return False
            # Explicit frontend/java etc. without infra keywords already returned
            if re.search(r"\b(java developer|angular|react developer|\.net developer|data analyst|manual testing)\b", text, re.I):
                return False
    return any(k in text for k in INFRA_KEYWORDS)


def deduplicate_jobs(jobs: Sequence[RawJobListing]) -> List[RawJobListing]:
    seen: Set[str] = set()
    unique: List[RawJobListing] = []
    for job in jobs:
        fp = job_fingerprint(job.title, job.company, job.location)
        if fp in seen:
            continue
        seen.add(fp)
        unique.append(job)
    return unique


def filter_infra_jobs(jobs: Iterable[RawJobListing]) -> List[RawJobListing]:
    """Pass-through filter kept for backward compatibility; domain filtering is driven by JobSearchCriteria."""
    return list(jobs)
