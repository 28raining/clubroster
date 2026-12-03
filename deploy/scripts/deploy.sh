#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f ".env" ]; then
  echo "ERROR: .env not found in $ROOT_DIR. Copy .env.example to .env and configure it first." >&2
  exit 1
fi

echo "[deploy] Pulling latest ClubRoster changes..."
git pull --ff-only || true

echo "[deploy] Building and starting services..."
docker compose -f deploy/docker-compose.yml up -d --build

echo "[deploy] Waiting for API health check..."
for i in $(seq 1 30); do
  if docker compose -f deploy/docker-compose.yml exec -T api wget -qO- http://127.0.0.1:3000/api/v1/health >/dev/null 2>&1; then
    echo "[deploy] ClubRoster is healthy and live!"
    exit 0
  fi
  sleep 2
done

echo "ERROR: API failed to become healthy within 60 seconds." >&2
docker compose -f deploy/docker-compose.yml logs --tail=50 api
exit 1
