#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck source=lib.sh
source "$ROOT/scripts/lib.sh"

if [[ -f .setup-complete ]]; then
  echo "Setup already completed (.setup-complete present)."
  echo "Secrets will not be rotated. Starting containers..."
  compose_up_local_image docker-compose.yml mongo:7.0.16 mongo
  docker compose up -d --build api caddy
  echo "Done. Open https://${HOMESTOCK_HOST:-homestock.home}"
  exit 0
fi

if ! command -v docker >/dev/null; then
  echo "Docker is required." >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 is required." >&2
  exit 1
fi

echo "=== HomeStock setup ==="
echo
read -r -p "LAN hostname [homestock.home]: " HOMESTOCK_HOST
HOMESTOCK_HOST="${HOMESTOCK_HOST:-homestock.home}"
read -r -p "Timezone [Europe/Bratislava]: " TZ_NAME
TZ_NAME="${TZ_NAME:-Europe/Bratislava}"
read -r -p "First household name [Home]: " FIRST_HOUSEHOLD_NAME
FIRST_HOUSEHOLD_NAME="${FIRST_HOUSEHOLD_NAME:-Home}"
read -r -p "First household admin email (optional): " FIRST_HOUSEHOLD_ADMIN_EMAIL
read -r -p "Super-admin email [admin@homestock.local]: " SUPERADMIN_EMAIL
SUPERADMIN_EMAIL="${SUPERADMIN_EMAIL:-admin@homestock.local}"

echo
echo "TLS mode:"
echo "  1) LAN hostname + Caddy internal CA (recommended)"
echo "  2) Existing reverse proxy (bind localhost only later)"
echo "  3) Tailscale (document only; same as 1 for containers)"
read -r -p "Choice [1]: " TLS_MODE
TLS_MODE="${TLS_MODE:-1}"

mkdir -p secrets docker/mongo
chmod 700 secrets

rand() { openssl rand -base64 32 | tr -d '\n'; }

MONGO_ROOT_PASSWORD="$(rand)"
MONGO_APP_PASSWORD="$(rand)"
SESSION_SECRET="$(rand)"
SUPERADMIN_PASSWORD="$(openssl rand -base64 24 | tr -d '\n')"

umask 077
printf '%s' "$MONGO_ROOT_PASSWORD" > secrets/mongo_root_password.txt
printf '%s' "$SESSION_SECRET" > secrets/session_secret.txt
printf '%s' "$SUPERADMIN_EMAIL" > secrets/superadmin_email.txt
printf '%s' "$SUPERADMIN_PASSWORD" > secrets/superadmin_password.txt
printf '%s' "$FIRST_HOUSEHOLD_NAME" > secrets/first_household_name.txt
printf '%s' "${FIRST_HOUSEHOLD_ADMIN_EMAIL}" > secrets/first_household_admin_email.txt
printf '%s' "$SUPERADMIN_PASSWORD" > secrets/initial-superadmin-password.txt
chmod 600 secrets/*

# App connection string (created after user exists; placeholder written now, updated after init)
MONGODB_URI="mongodb://homestock:${MONGO_APP_PASSWORD}@mongo:27017/homestock?authSource=homestock&replicaSet=rs0"
printf '%s' "$MONGODB_URI" > secrets/mongodb_uri.txt


cat > .env <<EOF
HOMESTOCK_HOST=${HOMESTOCK_HOST}
HOMESTOCK_HTTP_PORT=80
HOMESTOCK_HTTPS_PORT=443
TZ=${TZ_NAME}
EOF

echo
echo "Generated secrets in ./secrets (mode 600)."
echo
echo "**********************************************"
echo " SUPER-ADMIN PASSWORD (save then delete file):"
echo " ${SUPERADMIN_PASSWORD}"
echo " Also written to secrets/initial-superadmin-password.txt"
echo "**********************************************"
echo

# Start mongo first (reuse local mongo:7.0.16 if already present)
compose_up_local_image docker-compose.yml mongo:7.0.16 mongo

echo "Waiting for MongoDB..."
for i in $(seq 1 60); do
  if docker compose exec -T mongo mongosh --quiet -u root -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --eval 'db.adminCommand("ping").ok' 2>/dev/null | grep -q 1; then
    break
  fi
  sleep 2
done

echo "Initiating replica set..."
docker compose exec -T mongo mongosh -u root -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --eval '
try {
  rs.status();
} catch (e) {
  rs.initiate({_id: "rs0", members: [{_id: 0, host: "mongo:27017"}]});
}
' >/dev/null

# Wait until primary
for i in $(seq 1 30); do
  STATE=$(docker compose exec -T mongo mongosh -u root -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --quiet --eval 'rs.isMaster().ismaster' 2>/dev/null || true)
  if [[ "$STATE" == "true" ]]; then break; fi
  sleep 2
done

echo "Creating app user..."
docker compose exec -T mongo mongosh -u root -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --eval "
db = db.getSiblingDB('homestock');
try {
  db.createUser({
    user: 'homestock',
    pwd: '${MONGO_APP_PASSWORD}',
    roles: [{ role: 'readWrite', db: 'homestock' }]
  });
} catch (e) {
  print(e);
}
" >/dev/null

echo "Building and starting API + Caddy..."
docker compose up -d --build api caddy

touch .setup-complete
chmod 600 .setup-complete

echo
echo "=== Setup complete ==="
echo "URL: https://${HOMESTOCK_HOST}"
echo "Super-admin: ${SUPERADMIN_EMAIL}"
echo
echo "On phones, trust Caddy's local CA so camera scanning works:"
echo "  docker compose exec caddy caddy trust   # on this host"
echo "  Or install the root CA from the Caddy data volume onto each device."
if [[ "$TLS_MODE" == "3" ]]; then
  echo
  echo "Tailscale tip: run 'tailscale serve https / https://127.0.0.1' after binding Caddy to localhost,"
  echo "or point a MagicDNS name at this host and keep Caddy's internal CA."
fi
echo
echo "Put the super-admin password in a password manager, then:"
echo "  rm secrets/initial-superadmin-password.txt"
