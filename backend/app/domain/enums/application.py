"""Application status enum for the Auto Apply system.

Only ``submitted`` means "Applied = Yes" in any report or export.
Every other terminal state (failed, skipped) is intentionally distinguished
so that the user can see exactly what happened to each application.
"""

from __future__ import annotations

from enum import Enum


class ApplicationStatus(str, Enum):
    """Lifecycle states for a single job application attempt."""

    QUEUED = "queued"
    """Job has been added to the auto-apply queue but not yet opened."""

    OPENED = "opened"
    """The application page has been opened in a browser tab."""

    IN_PROGRESS = "in-progress"
    """The form is actively being filled by the content script."""

    NEEDS_USER_INPUT = "needs-user-input"
    """Automation paused: unknown question, CAPTCHA, or login wall detected."""

    SUBMITTED = "submitted"
    """Form was successfully submitted AND the submission was verified."""

    FAILED = "failed"
    """Automation encountered an unrecoverable error for this job."""

    SKIPPED = "skipped"
    """User or system deliberately skipped this job."""

    UNKNOWN = "unknown"
    """Form appeared to submit but submission could not be independently verified."""
