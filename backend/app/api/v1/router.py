from fastapi import APIRouter

from app.api.v1.routes import auth, auto_apply, dashboard, jobs, resume

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(resume.router)
api_router.include_router(jobs.router)
api_router.include_router(dashboard.router)
api_router.include_router(auto_apply.router)
