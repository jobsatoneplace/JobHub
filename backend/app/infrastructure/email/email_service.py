from __future__ import annotations

from email.message import EmailMessage
from typing import List, Optional

import aiosmtplib

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class EmailService:
    def __init__(self) -> None:
        self.settings = get_settings()

    async def send_daily_summary(
        self,
        *,
        to_email: str,
        full_name: Optional[str],
        jobs_found: int,
        top_matches: List[dict],
        dashboard_url: str,
        excel_path: Optional[str] = None,
    ) -> bool:
        if not self.settings.email_enabled:
            logger.info("email_disabled_skipping", to=to_email, jobs=jobs_found)
            return False

        name = full_name or "there"
        rows = "".join(
            f"<li><strong>{j.get('title')}</strong> at {j.get('company')} "
            f"— {j.get('match_score')}% ({j.get('platform')})</li>"
            for j in top_matches[:10]
        )
        html = f"""
        <html><body>
        <h2>AI Job Finder — Daily Summary</h2>
        <p>Hi {name},</p>
        <p>We found <strong>{jobs_found}</strong> relevant Cloud/DevOps jobs today.
        Here are your top matches:</p>
        <ol>{rows}</ol>
        <p><a href="{dashboard_url}">Open Dashboard</a></p>
        <p>— AI Job Finder</p>
        </body></html>
        """

        message = EmailMessage()
        message["From"] = self.settings.smtp_from
        message["To"] = to_email
        message["Subject"] = "Your Daily Top 10 DevOps/Cloud Jobs"
        message.set_content("Your daily job summary is ready. Open the dashboard for details.")
        message.add_alternative(html, subtype="html")

        if excel_path:
            try:
                with open(excel_path, "rb") as f:
                    data = f.read()
                message.add_attachment(
                    data,
                    maintype="application",
                    subtype="vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    filename="Daily_Job_Report.xlsx",
                )
            except OSError as exc:
                logger.warning("excel_attach_failed", error=str(exc))

        await aiosmtplib.send(
            message,
            hostname=self.settings.smtp_host,
            port=self.settings.smtp_port,
            username=self.settings.smtp_user or None,
            password=self.settings.smtp_password or None,
            start_tls=True,
        )
        logger.info("daily_email_sent", to=to_email)
        return True
