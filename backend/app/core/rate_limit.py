"""Simple in-memory rate limiter middleware."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from typing import Callable, Deque, Dict

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, *, requests: int = 120, window: int = 60) -> None:
        super().__init__(app)
        self.requests = requests
        self.window = window
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        if request.url.path in {"/health", "/docs", "/openapi.json", "/redoc"}:
            return await call_next(request)

        client = request.client.host if request.client else "unknown"
        now = time.time()
        bucket = self._hits[client]
        while bucket and now - bucket[0] > self.window:
            bucket.popleft()
        if len(bucket) >= self.requests:
            return JSONResponse(
                status_code=429,
                content={"success": False, "error": "Rate limit exceeded", "code": "rate_limited"},
            )
        bucket.append(now)
        return await call_next(request)
