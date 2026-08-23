from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel


class ErrorResponse(BaseModel):
    success: bool = False
    error: str
    detail: Optional[str] = None
    code: str = "error"
    timestamp: str


class AppException(Exception):
    def __init__(
        self,
        message: str,
        *,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        code: str = "app_error",
        detail: Optional[str] = None,
    ) -> None:
        self.message = message
        self.status_code = status_code
        self.code = code
        self.detail = detail
        super().__init__(message)


class NotFoundError(AppException):
    def __init__(self, message: str = "Resource not found", detail: Optional[str] = None) -> None:
        super().__init__(
            message,
            status_code=status.HTTP_404_NOT_FOUND,
            code="not_found",
            detail=detail,
        )


class UnauthorizedError(AppException):
    def __init__(self, message: str = "Unauthorized", detail: Optional[str] = None) -> None:
        super().__init__(
            message,
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            detail=detail,
        )


class ForbiddenError(AppException):
    def __init__(self, message: str = "Forbidden", detail: Optional[str] = None) -> None:
        super().__init__(
            message,
            status_code=status.HTTP_403_FORBIDDEN,
            code="forbidden",
            detail=detail,
        )


class ValidationError(AppException):
    def __init__(self, message: str = "Validation failed", detail: Optional[str] = None) -> None:
        super().__init__(
            message,
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            code="validation_error",
            detail=detail,
        )


class ConflictError(AppException):
    def __init__(self, message: str = "Conflict", detail: Optional[str] = None) -> None:
        super().__init__(
            message,
            status_code=status.HTTP_409_CONFLICT,
            code="conflict",
            detail=detail,
        )


async def app_exception_handler(_: Request, exc: AppException) -> JSONResponse:
    body = ErrorResponse(
        error=exc.message,
        detail=exc.detail,
        code=exc.code,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
    return JSONResponse(status_code=exc.status_code, content=body.model_dump())


async def http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
    body = ErrorResponse(
        error=str(exc.detail),
        code="http_error",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
    return JSONResponse(status_code=exc.status_code, content=body.model_dump())


async def unhandled_exception_handler(_: Request, exc: Exception) -> JSONResponse:
    body = ErrorResponse(
        error="Internal server error",
        detail=str(exc) if get_debug() else None,
        code="internal_error",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content=body.model_dump(),
    )


def get_debug() -> bool:
    from app.core.config import get_settings

    return get_settings().debug
