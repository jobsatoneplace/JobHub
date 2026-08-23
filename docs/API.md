# API Documentation

Base URL: `/api/v1`  
Interactive docs: `/docs` (Swagger) · `/redoc`

## Auth

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/auth/register` | No | Email + password register |
| POST | `/auth/login` | No | Email login → JWT |
| POST | `/auth/google` | No | Google ID token login |
| GET | `/auth/me` | Bearer | Current user |

### Register body

```json
{ "email": "you@example.com", "password": "secret123", "full_name": "Ada Lovelace" }
```

### Token response

```json
{ "access_token": "...", "refresh_token": "...", "token_type": "bearer" }
```

## Resume

| Method | Path | Description |
|--------|------|-------------|
| POST | `/resume/upload` | Multipart file upload (once) |
| GET | `/resume/me` | Get permanent profile |
| PATCH | `/resume/me` | Update preferences |

Second upload returns `409 Conflict`.

## Jobs

| Method | Path | Description |
|--------|------|-------------|
| GET | `/jobs` | List jobs (`top_only`, `platform`, `status`, pagination) |
| GET | `/jobs/{id}` | Job detail |
| PATCH | `/jobs/{id}/status` | `new\|saved\|ignored\|applied\|pending` |
| POST | `/jobs/search/trigger` | Queue/run daily pipeline |
| GET | `/jobs/reports/latest` | Download Excel |
| GET | `/jobs/history/list` | Search history |

## Dashboard

| Method | Path | Description |
|--------|------|-------------|
| GET | `/dashboard/stats` | Cards + analytics payload |
| GET | `/notifications` | In-app notifications |
| POST | `/notifications/{id}/read` | Mark read |

## Health

`GET /health` — service status + scheduler time.
