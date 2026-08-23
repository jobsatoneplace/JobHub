from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

import pdfplumber
from docx import Document
from openai import OpenAI

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class ResumeParserService:
    """Parse PDF/DOCX resumes and extract structured profile via AI (with heuristic fallback)."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self._client: Optional[OpenAI] = None
        if self.settings.openai_api_key:
            self._client = OpenAI(api_key=self.settings.openai_api_key)

    def extract_text(self, file_path: str, file_type: str) -> str:
        path = Path(file_path)
        if file_type == "pdf":
            return self._extract_pdf(path)
        if file_type in {"docx", "doc"}:
            return self._extract_docx(path)
        raise ValueError(f"Unsupported file type: {file_type}")

    def _extract_pdf(self, path: Path) -> str:
        chunks: List[str] = []
        with pdfplumber.open(path) as pdf:
            for page in pdf.pages:
                text = page.extract_text() or ""
                if text.strip():
                    chunks.append(text)
        return "\n".join(chunks)

    def _extract_docx(self, path: Path) -> str:
        doc = Document(path)
        return "\n".join(p.text for p in doc.paragraphs if p.text.strip())

    async def parse(self, file_path: str, file_type: str) -> Dict[str, Any]:
        raw_text = self.extract_text(file_path, file_type)
        if not raw_text.strip():
            raise ValueError("Could not extract text from resume")

        if self._client:
            try:
                parsed = await self._parse_with_ai(raw_text)
                parsed["raw_text"] = raw_text
                return parsed
            except Exception as exc:  # noqa: BLE001
                logger.warning("ai_parse_failed", error=str(exc))

        parsed = self._parse_heuristic(raw_text)
        parsed["raw_text"] = raw_text
        return parsed

    async def _parse_with_ai(self, raw_text: str) -> Dict[str, Any]:
        assert self._client is not None
        prompt = f"""
Extract structured resume data as JSON with keys:
name, email, phone, current_company, preferred_location, preferred_role,
experience_years (number), summary, skills (list of {{name, category, is_primary}}),
education (list), projects (list), certifications (list), experience (list of objects),
keywords (list), ats_score (0-100).

Extract the role, skills, and experience exactly as they appear in the resume, regardless of domain.
Do not assume or substitute any role or technology that is not present in the resume text.
Resume text:
{raw_text[:12000]}
"""
        response = self._client.chat.completions.create(
            model=self.settings.openai_model,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are an expert resume parser. Extract structured data exactly as present "
                        "in the resume, regardless of job domain or technology stack."
                    ),
                },
                {"role": "user", "content": prompt},
            ],
            response_format={"type": "json_object"},
            temperature=0.1,
        )
        content = response.choices[0].message.content or "{}"
        data = json.loads(content)
        return self._normalize(data)

    # Broad cross-domain skill vocabulary used by the heuristic parser.
    # This intentionally covers web, systems, data, mobile, cloud, and general tools
    # so that any resume type gets a meaningful skill extraction.
    _HEURISTIC_SKILL_VOCAB: List[str] = [
        # Web / Frontend
        "React", "Angular", "Vue", "Next.js", "TypeScript", "JavaScript", "HTML", "CSS",
        "Redux", "GraphQL", "REST", "Tailwind",
        # Backend / Systems
        "Python", "Java", "Go", "C++", "C#", "Rust", "Node.js", "Django", "FastAPI",
        "Spring Boot", "Flask", "Ruby", "PHP", "Scala",
        # Data / ML
        "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "Pandas", "NumPy", "TensorFlow",
        "PyTorch", "Spark", "Kafka", "Airflow", "dbt", "Tableau", "Power BI",
        # Mobile
        "Android", "iOS", "Swift", "Kotlin", "Flutter", "React Native", "Dart",
        # Cloud / DevOps
        "AWS", "Azure", "GCP", "Docker", "Kubernetes", "Terraform", "Ansible",
        "Jenkins", "GitHub Actions", "CI/CD", "Linux", "Bash", "Helm", "Prometheus",
        "Grafana", "Nginx",
        # General tools
        "Git", "Jira", "Figma", "Postman", "Swagger", "gRPC", "Elasticsearch",
        "RabbitMQ", "Celery",
    ]

    # Role-indicator keywords used to extract a preferred role from resume text.
    _ROLE_INDICATORS = [
        "engineer", "developer", "analyst", "architect", "designer",
        "scientist", "manager", "consultant", "specialist", "lead",
        "administrator", "devops", "sre",
    ]

    def _parse_heuristic(self, raw_text: str) -> Dict[str, Any]:
        email_match = re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", raw_text)
        phone_match = re.search(r"(\+?\d[\d\s\-()]{8,}\d)", raw_text)
        lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
        name = lines[0][:255] if lines else None

        # Use broad cross-domain vocabulary instead of DevOps-only primary_skills
        found_skills: List[Dict[str, Any]] = []
        lower = raw_text.lower()
        for skill in self._HEURISTIC_SKILL_VOCAB:
            if skill.lower() in lower:
                found_skills.append(
                    {
                        "name": skill,
                        "category": "general",
                        "is_primary": True,
                    }
                )

        # Experience years heuristic
        years = None
        ym = re.search(r"(\d+(?:\.\d+)?)\+?\s*(?:years|yrs)", raw_text, re.I)
        if ym:
            years = float(ym.group(1))

        # Attempt to extract role from resume text; return None if none found
        preferred_role: Optional[str] = None
        for line in lines[:30]:  # Check the first ~30 lines where the header typically lives
            line_lower = line.lower()
            if any(indicator in line_lower for indicator in self._ROLE_INDICATORS):
                # Keep the line if it looks like a job title (short, no punctuation-heavy phrases)
                if len(line) <= 80 and line.count(",") <= 1:
                    preferred_role = line[:80]
                    break

        ats = min(95.0, 40 + len(found_skills) * 4 + (10 if years else 0))

        return self._normalize(
            {
                "name": name,
                "email": email_match.group(0) if email_match else None,
                "phone": phone_match.group(0).strip() if phone_match else None,
                "current_company": None,
                "preferred_location": None,
                "preferred_role": preferred_role,  # None when not found — no default role
                "experience_years": years,
                "summary": lines[1][:500] if len(lines) > 1 else None,
                "skills": found_skills,
                "education": [],
                "projects": [],
                "certifications": [],
                "experience": [],
                "keywords": [s["name"] for s in found_skills],
                "ats_score": ats,
            }
        )

    def _normalize(self, data: Dict[str, Any]) -> Dict[str, Any]:
        skills = data.get("skills") or []
        normalized_skills = []
        for s in skills:
            if isinstance(s, str):
                normalized_skills.append({"name": s, "category": "general", "is_primary": False})
            elif isinstance(s, dict) and s.get("name"):
                normalized_skills.append(
                    {
                        "name": str(s["name"]),
                        "category": s.get("category"),
                        "is_primary": bool(s.get("is_primary", False)),
                        "proficiency": s.get("proficiency"),
                        "years": s.get("years"),
                    }
                )
        return {
            "name": data.get("name"),
            "email": data.get("email"),
            "phone": data.get("phone"),
            "current_company": data.get("current_company"),
            "preferred_location": data.get("preferred_location"),
            "preferred_role": data.get("preferred_role") or None,
            "experience_years": data.get("experience_years"),
            "summary": data.get("summary"),
            "skills": normalized_skills,
            "education": data.get("education") or [],
            "projects": data.get("projects") or [],
            "certifications": data.get("certifications") or [],
            "experience": data.get("experience") or [],
            "keywords": data.get("keywords") or [s["name"] for s in normalized_skills],
            "ats_score": float(data.get("ats_score") or 0),
        }
