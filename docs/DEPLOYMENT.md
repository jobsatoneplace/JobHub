# Deployment Guide

## Prerequisites

- Docker 24+ and Docker Compose v2  
- Domain + TLS certificates (production)  
- Optional: OpenAI API key, SMTP, Google OAuth client, AWS S3  

## Production compose

```bash
cp .env.example .env
# Set strong SECRET_KEY, JWT_SECRET_KEY, POSTGRES_PASSWORD
# APP_ENV=production DEBUG=false
# ALLOWED_ORIGINS=https://your-domain.com
docker compose --profile production up --build -d
```

Nginx listens on port 80 and proxies `/` → frontend, `/api` → backend.

## TLS

Terminate TLS at a load balancer (AWS ALB / Cloudflare) or extend `docker/nginx/nginx.conf` with cert paths.

## Migrations

On backend start:

```bash
alembic upgrade head
```

Tables are also ensured via SQLAlchemy `create_all` on startup for local/dev convenience.

## Celery Beat (IST)

`SCHEDULER_TIMEZONE=Asia/Kolkata`  
Daily search: `DAILY_SEARCH_HOUR=11` / `DAILY_SEARCH_MINUTE=0`  
Email hook: `11:30`

Verify with:

```bash
docker compose logs -f celery_beat
```

## Backups

```bash
docker compose exec postgres pg_dump -U aijobfinder ai_job_finder > backup.sql
```

## Scaling

- Scale `celery_worker` replicas for multi-user search  
- Put Postgres/Redis on managed services (RDS/ElastiCache)  
- Store resumes/reports on S3 (`S3_ENABLED=true`)  

## CI/CD

GitHub Actions workflow runs lint + unit tests on push. Deploy step can push images to your registry and roll out on the target host.
