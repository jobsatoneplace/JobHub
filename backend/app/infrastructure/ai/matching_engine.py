from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence

from openai import OpenAI

from app.core.config import get_settings
from app.core.logging import get_logger
from app.domain.interfaces.job_platform import RawJobListing

logger = get_logger(__name__)


@dataclass
class MatchResult:
    match_score: float
    why_matched: str
    missing_skills: List[str]
    ai_recommendation: str


class MatchingEngine:
    """AI + heuristic hybrid matcher for job-candidate fit across any domain."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self._client: Optional[OpenAI] = None
        if self.settings.openai_api_key:
            self._client = OpenAI(api_key=self.settings.openai_api_key)

    def score_job(
        self,
        job: RawJobListing,
        *,
        user_selected_skills: Sequence[str] = (),
        resume_skills: Sequence[str] = (),
        preferred_role: Optional[str] = None,
        preferred_location: Optional[str] = None,
        min_experience_years: Optional[float] = None,
        max_experience_years: Optional[float] = None,
        resume_summary: Optional[str] = None,
    ) -> MatchResult:
        if self._client:
            try:
                return self._score_with_ai(
                    job,
                    user_selected_skills=user_selected_skills,
                    resume_skills=resume_skills,
                    preferred_role=preferred_role,
                    preferred_location=preferred_location,
                    min_experience_years=min_experience_years,
                    max_experience_years=max_experience_years,
                    resume_summary=resume_summary,
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("ai_match_failed", error=str(exc), job=job.title)

        return self._score_heuristic(
            job,
            user_selected_skills=user_selected_skills,
            resume_skills=resume_skills,
            preferred_role=preferred_role,
            preferred_location=preferred_location,
            min_experience_years=min_experience_years,
            max_experience_years=max_experience_years,
        )

    def _score_with_ai(
        self,
        job: RawJobListing,
        *,
        user_selected_skills: Sequence[str],
        resume_skills: Sequence[str],
        preferred_role: Optional[str],
        preferred_location: Optional[str],
        min_experience_years: Optional[float],
        max_experience_years: Optional[float],
        resume_summary: Optional[str],
    ) -> MatchResult:
        assert self._client is not None
        payload = {
            "job": {
                "title": job.title,
                "company": job.company,
                "location": job.location,
                "experience": job.experience,
                "skills": job.required_skills,
                "description": job.description[:3000],
            },
            "candidate": {
                "user_selected_skills": list(user_selected_skills),
                "resume_skills": list(resume_skills),
                "preferred_role": preferred_role,
                "preferred_location": preferred_location,
                "min_experience_years": min_experience_years,
                "max_experience_years": max_experience_years,
                "summary": resume_summary,
            },
        }
        response = self._client.chat.completions.create(
            model=self.settings.openai_model,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Score job-candidate fit across any domain or technology stack. Return JSON with "
                        "match_score (0-100), why_matched, missing_skills (list), ai_recommendation."
                    ),
                },
                {"role": "user", "content": json.dumps(payload)},
            ],
            response_format={"type": "json_object"},
            temperature=0.2,
        )
        data = json.loads(response.choices[0].message.content or "{}")
        return MatchResult(
            match_score=float(data.get("match_score") or 0),
            why_matched=str(data.get("why_matched") or ""),
            missing_skills=list(data.get("missing_skills") or []),
            ai_recommendation=str(data.get("ai_recommendation") or ""),
        )

    def _score_heuristic(
        self,
        job: RawJobListing,
        *,
        user_selected_skills: Sequence[str],
        resume_skills: Sequence[str],
        preferred_role: Optional[str],
        preferred_location: Optional[str],
        min_experience_years: Optional[float],
        max_experience_years: Optional[float],
    ) -> MatchResult:
        target_skills = list(user_selected_skills) if user_selected_skills else list(resume_skills)
        user_set = {s.lower() for s in target_skills}
        job_skills = [s.lower() for s in (job.required_skills or [])]
        if not job_skills:
            for skill in target_skills:
                if skill.lower() in f"{job.title} {job.description}".lower():
                    job_skills.append(skill.lower())

        overlap = [s for s in job_skills if s in user_set]
        missing = [s for s in job_skills if s not in user_set]

        skill_score = (len(overlap) / max(len(job_skills), 1)) * 45
        role_score = 25 if preferred_role and preferred_role.lower().split()[0] in job.title.lower() else 12

        location_score = 10
        if preferred_location and job.location:
            if preferred_location.lower() in job.location.lower() or "remote" in job.location.lower():
                location_score = 15

        keyword_score = 10
        for kw in resume_skills:
            if kw.lower() in job.description.lower():
                keyword_score = min(15, keyword_score + 1)

        exp_score = 5
        if min_experience_years is not None or max_experience_years is not None:
            exp_match = re.search(r"(\d+)[\s\-–]+(\d+)\s*years?", job.experience or "", re.I)
            if exp_match:
                job_min, job_max = float(exp_match.group(1)), float(exp_match.group(2))
                user_min = min_experience_years if min_experience_years is not None else 0
                user_max = max_experience_years if max_experience_years is not None else float("inf")
                if job_min <= user_max and job_max >= user_min:
                    exp_score = 15
                else:
                    exp_score = 0

        total = min(99.0, round(skill_score + role_score + location_score + keyword_score + exp_score, 2))
        why = (
            f"Matched {len(overlap)}/{max(len(job_skills), 1)} required skills "
            f"({', '.join(overlap[:5]) or 'role keywords'}). Role aligns with search profile."
        )
        recommendation = (
            "Strong fit — apply today."
            if total >= 75
            else "Good fit — review missing skills before applying."
            if total >= 55
            else "Partial fit — consider only if role growth is strong."
        )
        return MatchResult(
            match_score=total,
            why_matched=why,
            missing_skills=missing[:8],
            ai_recommendation=recommendation,
        )

    def rank_top(self, scored: List[Dict[str, Any]], limit: int = 10) -> List[Dict[str, Any]]:
        return sorted(scored, key=lambda x: x["match_score"], reverse=True)[:limit]
