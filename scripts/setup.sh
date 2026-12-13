#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck source=lib.sh
source "$ROOT/scripts/lib.sh"

# Keep an existing keyfile: replacing it would desync a replica set that already initialized.
mkdir -p secrets
chmod 700 secrets
if [[ ! -f secrets/mongo_keyfile ]]; then
  openssl rand -base64 756 > secrets/mongo_keyfile
  chmod 644 secrets/mongo_keyfile
fi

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

# When HOMESTOCK_NONINTERACTIVE=1 (or vars already exported by install.sh),
# skip prompts and use defaults / pre-set values.
_hs_prompt() {
  # $1=var name  $2=prompt  $3=default (optional)
  local __var="$1" __prompt="$2" __default="${3:-}" __val=""
  if [[ "${HOMESTOCK_NONINTERACTIVE:-}" == "1" ]]; then
    # Prefer already-exported value, else default.
    __val="${!__var:-$__default}"
    printf -v "$__var" '%s' "$__val"
    return 0
  fi
  if [[ -n "$__default" ]]; then
    read -r -p "${__prompt} [${__default}]: " __val
    printf -v "$__var" '%s' "${__val:-$__default}"
  else
    read -r -p "${__prompt}: " __val
    printf -v "$__var" '%s' "$__val"
  fi
}

_hs_prompt HOMESTOCK_HOST "LAN hostname" "homestock.home"
_hs_prompt TZ_NAME "Timezone" "Europe/Bratislava"
_hs_prompt FIRST_HOUSEHOLD_NAME "First household name" "Home"
_hs_prompt FIRST_HOUSEHOLD_ADMIN_EMAIL "First household admin email (optional)" ""
FIRST_HOUSEHOLD_ADMIN_EMAIL="${FIRST_HOUSEHOLD_ADMIN_EMAIL//[[:space:]]/}"
while [[ -n "$FIRST_HOUSEHOLD_ADMIN_EMAIL" ]] && ! hs_is_email "$FIRST_HOUSEHOLD_ADMIN_EMAIL"; do
  echo "Household admin email must be a real email address, or empty to skip." >&2
  if [[ "${HOMESTOCK_NONINTERACTIVE:-}" == "1" ]]; then
    exit 1
  fi
  _hs_prompt FIRST_HOUSEHOLD_ADMIN_EMAIL "First household admin email (optional)" ""
  FIRST_HOUSEHOLD_ADMIN_EMAIL="${FIRST_HOUSEHOLD_ADMIN_EMAIL//[[:space:]]/}"
done
_hs_prompt SUPERADMIN_EMAIL "Super-admin email" "admin@homestock.local"

if [[ "${HOMESTOCK_NONINTERACTIVE:-}" == "1" ]]; then
  TLS_MODE="${TLS_MODE:-1}"
else
  echo
  echo "TLS mode:"
  echo "  1) LAN hostname + Caddy internal CA (recommended)"
  echo "  2) Existing reverse proxy (bind localhost only later)"
  echo "  3) Tailscale (document only; same as 1 for containers)"
  read -r -p "Choice [1]: " TLS_MODE
  TLS_MODE="${TLS_MODE:-1}"
fi

mkdir -p secrets docker/mongo
chmod 700 secrets

rand() { openssl rand -base64 32 | tr -d '\n'; }

MONGO_ROOT_PASSWORD="$(rand)"
# App password is embedded in the MongoDB URI, so keep it to hex.
MONGO_APP_PASSWORD="$(openssl rand -hex 24)"
SESSION_SECRET="$(rand)"
SUPERADMIN_PASSWORD="$(openssl rand -base64 24 | tr -d '\n')"

# Compose bind-mounts keep host mode. Mongo reads these as UID 999 and the API as UID 1000, so the files are 644. The directory stays 700.
MONGODB_URI="mongodb://homestock:${MONGO_APP_PASSWORD}@mongo:27017/homestock?authSource=homestock&replicaSet=rs0"
printf '%s' "$MONGO_ROOT_PASSWORD" > secrets/mongo_root_password.txt
printf '%s' "$MONGODB_URI" > secrets/mongodb_uri.txt
printf '%s' "$SESSION_SECRET" > secrets/session_secret.txt
printf '%s' "$SUPERADMIN_EMAIL" > secrets/superadmin_email.txt
printf '%s' "$SUPERADMIN_PASSWORD" > secrets/superadmin_password.txt
printf '%s' "$FIRST_HOUSEHOLD_NAME" > secrets/first_household_name.txt
printf '%s' "${FIRST_HOUSEHOLD_ADMIN_EMAIL}" > secrets/first_household_admin_email.txt
printf '%s' "$SUPERADMIN_PASSWORD" > secrets/initial-superadmin-password.txt
chmod 644 secrets/*


cat > .env <<EOF
HOMESTOCK_HOST=${HOMESTOCK_HOST}
HOMESTOCK_HTTP_PORT=80
HOMESTOCK_HTTPS_PORT=443
TZ=${TZ_NAME}
EOF

echo
echo "Generated secrets in ./secrets (directory 700, files 644)."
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
mongo_ready=0
for _ in $(seq 1 60); do
  mongo_cid="$(docker compose ps -aq mongo 2>/dev/null || true)"
  if [[ -n "$mongo_cid" ]]; then
    mongo_status="$(docker inspect -f '{{.State.Status}}' "$mongo_cid" 2>/dev/null || true)"
    mongo_restarts="$(docker inspect -f '{{.RestartCount}}' "$mongo_cid" 2>/dev/null || echo 0)"
    if hs_container_crashloop "$mongo_status" "$mongo_restarts"; then
      echo "MongoDB container is restarting (status=${mongo_status}, restarts=${mongo_restarts}). Logs:" >&2
      docker compose logs --tail 100 mongo >&2 || true
      exit 1
    fi
  fi
  if docker compose exec -T mongo mongosh --quiet -u root -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --eval 'db.adminCommand("ping").ok' 2>/dev/null | grep -q 1; then
    mongo_ready=1
    break
  fi
  sleep 2
done
if [[ "$mongo_ready" != 1 ]]; then
  echo "MongoDB did not become ready. Logs:" >&2
  docker compose logs --tail 100 mongo >&2 || true
  exit 1
fi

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
echo "${HOMESTOCK_HOST} is not public DNS. On this computer add:"
echo "  127.0.0.1 ${HOMESTOCK_HOST}"
echo "to /etc/hosts. On a phone, use this machine's LAN IP instead of 127.0.0.1."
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
