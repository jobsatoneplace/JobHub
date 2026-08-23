# Architecture

## Principles

- **Clean Architecture** — API → Application services → Domain interfaces → Infrastructure  
- **SOLID** — platform adapters are open for extension, closed for modification  
- **Repository pattern** — persistence isolated behind repositories  
- **Dependency injection** — services constructed per request/session  

## Daily pipeline

```
Celery Beat (11:00 Asia/Kolkata)
        │
        ▼
run_daily_job_search_all_users
        │
        ▼
per-user: PlatformRegistry.search()
        │
        ▼
filter_infra_jobs → deduplicate_jobs
        │
        ▼
MatchingEngine.score_job (OpenAI or heuristic)
        │
        ▼
Top N (default 10) → PostgreSQL
        │
        ▼
ExcelReportService → Notification → EmailService
```

## Domain filter

Only Cloud / DevOps / Azure / AWS / Platform / SRE roles.  
Excluded: Java, Angular, React, .NET, general Python, Data Analyst, QA, Support, Manual Testing.

## Job platforms

Adapters implement `JobPlatformAdapter`. Default mode (`JOB_SEARCH_MODE=mock`) produces realistic listings with **official platform URLs** for one-click apply. Replace `_live_search` with official APIs/OAuth when credentials are available — never scrape against ToS.

## Data model

Users → Resume (1:1) → Skills  
Users → SearchHistory → Jobs → Company  
DashboardStatistic · Notification · AuditLog
