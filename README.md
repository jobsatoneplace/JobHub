# AI Job Finder

Production-ready SaaS that parses your resume **once**, then automatically finds, ranks, and presents the best **Cloud / DevOps / SRE** jobs every day at **11:00 AM IST**.

## What it does

1. Upload resume (PDF/DOCX) — one time only  
2. AI extracts skills, experience, preferences, ATS score  
3. Daily Celery Beat job at 11:00 AM IST searches Naukri, Foundit, Shine, LinkedIn, Indeed, Wellfound, Instahyre  
4. Filters to infrastructure roles only (ignores Java/React/.NET/QA/etc.)  
5. Deduplicates cross-platform listings  
6. AI match scoring + explanations  
7. Keeps **Top 10** matches  
8. Stores results in PostgreSQL  
9. Generates `Daily_Job_Report.xlsx`  
10. Updates dashboard analytics  
11. Emails a daily summary (optional SMTP)  
12. **Apply Now** opens the official application/search page

## Tech stack

| Layer | Stack |
|-------|--------|
| Frontend | Next.js 15, React 19, TypeScript, Tailwind, ShadCN-style UI |
| Backend | FastAPI, SQLAlchemy 2, Pydantic v2 |
| AI | OpenAI GPT (heuristic fallback if no key) |
| DB / Cache | PostgreSQL 16, Redis 7 |
| Queue | Celery + RabbitMQ + Celery Beat |
| Deploy | Docker Compose, Nginx |

## Quick start (Docker)

```bash
cp .env.example .env
# Optional: set OPENAI_API_KEY, SMTP_*, GOOGLE_CLIENT_ID
docker compose up --build
```

Services:

- Frontend: http://localhost:3000  
- Backend API + Swagger: http://localhost:8000/docs  
- RabbitMQ UI: http://localhost:15672 (guest/guest)

### First-time flow

1. Register at `/register`  
2. Upload resume at `/resume`  
3. Click **Run search now** on the dashboard (or wait for 11:00 AM IST)  
4. Download Excel / click **Apply Now** on any job card  

## Local development (without full Docker)

### Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
pip install -r requirements.txt
# Start Postgres/Redis/RabbitMQ via docker compose up postgres redis rabbitmq -d
# Point DATABASE_URL* to localhost in .env
uvicorn app.main:app --reload --port 8000
celery -A app.workers.celery_app.celery_app worker --loglevel=INFO
celery -A app.workers.celery_app.celery_app beat --loglevel=INFO
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

### Tests

```bash
cd backend
pytest -q
```

## Architecture

```
frontend/                 Next.js dashboard & auth
backend/app/
  api/                    REST controllers
  application/            Use-cases (auth, resume, daily search)
  domain/                 Interfaces (platform adapters)
  infrastructure/         DB, AI, Excel, email, platforms
  workers/                Celery tasks + Beat schedule (IST)
```

### Adding a job platform

1. Implement `JobPlatformAdapter` in `backend/app/infrastructure/platforms/`  
2. Register it in `PlatformRegistry`  
3. No changes needed in the orchestration service  

## Environment variables

See [`.env.example`](.env.example). Important keys:

- `OPENAI_API_KEY` — enables GPT resume parse + matching  
- `JOB_SEARCH_MODE=mock|live` — mock returns realistic listings with official URLs; live hooks for official APIs  
- `SCHEDULER_TIMEZONE=Asia/Kolkata` + `DAILY_SEARCH_HOUR=11`  
- `EMAIL_ENABLED=true` + SMTP settings for daily summary  

## Security

- JWT access + refresh tokens  
- Password hashing (bcrypt)  
- Google ID token login (optional)  
- CORS allowlist  
- Input validation via Pydantic  
- Structured logging + exception handlers  

## Docs

- [API documentation](docs/API.md)  
- [Deployment guide](docs/DEPLOYMENT.md)  
- [Architecture notes](docs/ARCHITECTURE.md)  

## License

MIT
