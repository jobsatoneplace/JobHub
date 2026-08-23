#!/usr/bin/env bash
set -euo pipefail

echo "==> Starting AI Job Finder stack"
cp -n .env.example .env || true
docker compose up --build -d
echo "==> Waiting for backend health"
for i in {1..40}; do
  if curl -sf http://localhost:8000/health >/dev/null; then
    echo "Backend is healthy"
    exit 0
  fi
  sleep 3
done
echo "Backend health check timed out" >&2
exit 1
