from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.dto.schemas import (
    GoogleAuthRequest,
    LoginRequest,
    MessageResponse,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)
from app.application.services.auth_resume import AuthService
from app.api.deps.auth import get_current_user
from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.infrastructure.database.models import User
from app.infrastructure.database.session import get_db

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    _, access, refresh = await AuthService(db).register(payload)
    return TokenResponse(access_token=access, refresh_token=refresh)


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    _, access, refresh = await AuthService(db).login(payload.email, payload.password)
    return TokenResponse(access_token=access, refresh_token=refresh)


@router.post("/google", response_model=TokenResponse)
async def google_login(payload: GoogleAuthRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    """Verify Google ID token (requires GOOGLE_CLIENT_ID)."""
    settings = get_settings()
    if not settings.google_client_id:
        raise ValidationError("Google OAuth is not configured")

    import httpx

    async with httpx.AsyncClient() as client:
        resp = await client.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": payload.id_token},
            timeout=15,
        )
    if resp.status_code != 200:
        raise ValidationError("Invalid Google token")
    data = resp.json()
    if data.get("aud") != settings.google_client_id:
        raise ValidationError("Google token audience mismatch")

    _, access, refresh = await AuthService(db).login_or_register_google(
        email=data["email"],
        full_name=data.get("name") or data["email"].split("@")[0],
        google_id=data["sub"],
        avatar_url=data.get("picture"),
    )
    return TokenResponse(access_token=access, refresh_token=refresh)


@router.get("/me", response_model=UserResponse)
async def me(current_user: User = Depends(get_current_user)) -> User:
    return current_user


@router.get("/health-auth", response_model=MessageResponse)
async def health_auth() -> MessageResponse:
    return MessageResponse(message="Auth module OK")
