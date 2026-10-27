#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck source=lib.sh
source "$ROOT/scripts/lib.sh"

MONGO_IMAGE="mongo:7.0.16"
compose_up_local_image docker-compose.dev.yml "$MONGO_IMAGE"

echo "Waiting for Mongo..."
for _ in $(seq 1 30); do
  if docker compose -f docker-compose.dev.yml exec -T mongo mongosh --quiet --eval 'db.adminCommand("ping").ok' 2>/dev/null | grep -q 1; then
    break
  fi
  sleep 1
done

docker compose -f docker-compose.dev.yml exec -T mongo mongosh --quiet --eval '
try { rs.status() } catch (e) {
  rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })
}
' >/dev/null

sleep 2
docker compose -f docker-compose.dev.yml exec -T mongo bash /dev-init.sh >/dev/null || true

if [[ ! -f apps/api/.env ]]; then
  cp apps/api/.env.example apps/api/.env
fi

echo "Mongo ready."
echo "Login after first API start: admin@homestock.local / ChangeMeNow123!"

if [[ "${1:-}" == "--app" ]]; then
  ensure_pnpm
  pnpm install
  pnpm --filter @homestock/shared build
  pnpm dev
else
  echo
  echo "Next (or re-run with --app to do this automatically):"
  echo "  corepack enable && corepack prepare pnpm@9.15.0 --activate"
  echo "  pnpm install && pnpm --filter @homestock/shared build && pnpm dev"
fi
