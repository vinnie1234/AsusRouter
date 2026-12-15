#!/bin/sh
set -e

echo "[ASUS Router Studio] Starting FastAPI + Ingress server on port ${PORT:-8099}..."
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8099}" --proxy-headers --forwarded-allow-ips="*"
