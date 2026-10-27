#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${1:-./backups/homestock-${STAMP}}"
mkdir -p "$OUT"

ROOT_PW="$(cat secrets/mongo_root_password.txt)"

echo "Dumping MongoDB..."
docker compose exec -T mongo mongodump \
  -u root -p "$ROOT_PW" --authenticationDatabase admin \
  --db homestock --archive > "$OUT/homestock.archive"

echo "Archiving uploads volume..."
docker run --rm \
  -v "${COMPOSE_PROJECT_NAME:-homestock}_uploads:/data:ro" \
  -v "$(pwd)/$OUT:/out" \
  alpine tar czf /out/uploads.tar.gz -C /data .

echo "Backup written to $OUT"
ls -lh "$OUT"
