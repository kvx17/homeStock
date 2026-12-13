#!/usr/bin/env bash
# Interactive first-time installer for HomeStock.
# Orchestrates scripts/dev-up.sh (development) and scripts/setup.sh (production).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck source=lib.sh
source "$ROOT/scripts/lib.sh"

homestock_init_colors

MODE="" # development | production
NONINTERACTIVE=0
CHECK_ONLY=0
START_APP="" # development: y/n — whether to run pnpm dev
ASSUME_YES=0

usage() {
  cat <<'EOF'
HomeStock installer — guided first-time setup

Usage:
  ./scripts/install.sh [options]

Options:
  --dev              Development path (Mongo via docker-compose.dev.yml)
  --prod             Production path (secrets + api + caddy)
  --non-interactive  No prompts; use defaults (implies confirmations)
  --yes              Same as --non-interactive for confirmations
  --check            Only validate prerequisites; print readiness report
  --help             Show this help

Examples:
  ./scripts/install.sh
  ./scripts/install.sh --dev
  ./scripts/install.sh --prod --non-interactive
  ./scripts/install.sh --check
EOF
}

confirm() {
  # $1=prompt  default N unless ASSUME_YES / NONINTERACTIVE
  local prompt="$1"
  local reply=""
  if (( NONINTERACTIVE || ASSUME_YES )); then
    return 0
  fi
  if ! hs_is_tty; then
    hs_err "Refusing interactive prompt on non-TTY. Use --non-interactive or --yes."
    return 1
  fi
  read -r -p "${prompt} [y/N]: " reply
  [[ "${reply}" =~ ^[Yy]([Ee][Ss])?$ ]]
}

prompt_choice() {
  # $1=prompt  $2=default
  local prompt="$1"
  local default="$2"
  local reply=""
  if (( NONINTERACTIVE )); then
    printf '%s' "$default"
    return 0
  fi
  if ! hs_is_tty; then
    hs_err "Refusing interactive prompt on non-TTY. Use --non-interactive."
    return 1
  fi
  read -r -p "${prompt} [${default}]: " reply
  printf '%s' "${reply:-$default}"
}

require_interactive_or_flags() {
  if (( NONINTERACTIVE || ASSUME_YES )); then
    return 0
  fi
  if ! hs_is_tty; then
    hs_err "No TTY detected. Re-run with --dev/--prod and --non-interactive, or use a terminal."
    exit 1
  fi
}

# --- flag parsing ------------------------------------------------------------

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dev) MODE=development ;;
    --prod) MODE=production ;;
    --non-interactive) NONINTERACTIVE=1; ASSUME_YES=1 ;;
    --yes) ASSUME_YES=1 ;;
    --check) CHECK_ONLY=1 ;;
    --help|-h) usage; exit 0 ;;
    *)
      hs_err "Unknown option: $1"
      usage >&2
      exit 1
      ;;
  esac
  shift
done

# --- readiness report --------------------------------------------------------

print_check_report() {
  local mode="${1:-}"
  local ok=1
  local docker_failed=0

  hs_step "HomeStock readiness check"
  echo

  if check_docker; then
    hs_ok "  [ok] Docker: ${CHECK_DOCKER_DETAIL}"
  else
    hs_err "  [!!] Docker: ${CHECK_DOCKER_DETAIL}"
    docker_failed=1
    ok=0
  fi

  if [[ "$mode" == "production" || -z "$mode" ]]; then
    if check_openssl; then
      hs_ok "  [ok] OpenSSL: ${CHECK_OPENSSL_DETAIL}"
    else
      hs_err "  [!!] OpenSSL: ${CHECK_OPENSSL_DETAIL}"
      ok=0
    fi
  fi

  if [[ "$mode" == "development" || -z "$mode" ]]; then
    if check_node_dev; then
      hs_ok "  [ok] Dev toolchain: ${CHECK_NODE_DETAIL}"
    else
      hs_err "  [!!] Dev toolchain: ${CHECK_NODE_DETAIL}"
      # Only fail hard when checking for development specifically
      if [[ "$mode" == "development" ]]; then
        ok=0
      else
        hs_warn "  (optional unless you choose Development)"
      fi
    fi
  fi

  echo
  if (( docker_failed )); then
    print_docker_daemon_help
    echo
  fi
  if (( ok )); then
    hs_ok "Ready."
    return 0
  fi
  hs_err "Not ready — fix the issues above, then re-run."
  return 1
}

if (( CHECK_ONLY )); then
  print_check_report "$MODE"
  exit $?
fi

# --- step 1: mode ------------------------------------------------------------

hs_step "Step 1/5 — Choose environment"
echo "  1) Development  — local Mongo + pnpm (API :3000, Vite :5173)"
echo "  2) Production   — Docker secrets, API, Caddy HTTPS"

if [[ -z "$MODE" ]]; then
  require_interactive_or_flags
  choice="$(prompt_choice "Select" "1")"
  case "$choice" in
    1|d|D|dev|development|Development) MODE=development ;;
    2|p|P|prod|production|Production) MODE=production ;;
    *)
      hs_err "Invalid choice: ${choice}"
      exit 1
      ;;
  esac
fi

hs_info "Mode: ${MODE}"

# --- step 2: prerequisites ---------------------------------------------------

hs_step "Step 2/5 — Prerequisites"

if ! print_check_report "$MODE"; then
  exit 1
fi

# --- step 3: existing configuration ------------------------------------------

hs_step "Step 3/5 — Existing configuration"

ACTION=fresh # fresh | resume | reconfigure

dev_looks_configured() {
  [[ -f apps/api/.env ]] && return 0
  if docker compose -f docker-compose.dev.yml ps --status running --services 2>/dev/null | grep -qx mongo; then
    return 0
  fi
  return 1
}

if [[ "$MODE" == "production" ]]; then
  if [[ -f .setup-complete ]]; then
    hs_warn "Production setup already completed (.setup-complete present)."
    echo "  1) Resume / start existing stack (do not rotate secrets)"
    echo "  2) Reconfigure (WARNING: regenerates secrets — destructive)"
    echo "  3) Abort"
    if (( NONINTERACTIVE )); then
      ACTION=resume
      hs_info "Non-interactive: resuming existing production stack."
    else
      require_interactive_or_flags
      choice="$(prompt_choice "Select" "1")"
      case "$choice" in
        1) ACTION=resume ;;
        2) ACTION=reconfigure ;;
        3|*) hs_info "Aborted."; exit 0 ;;
      esac
    fi
    if [[ "$ACTION" == "reconfigure" ]]; then
      hs_warn "Reconfigure will remove .setup-complete and generate NEW secrets."
      if ! confirm "Continue and rotate secrets?"; then
        hs_info "Aborted."
        exit 0
      fi
      rm -f .setup-complete
      ACTION=fresh
    fi
  fi
else
  if check_docker >/dev/null 2>&1 && dev_looks_configured; then
    hs_warn "Development environment already looks configured (apps/api/.env and/or Mongo running)."
    echo "  1) Resume / start existing stack"
    echo "  2) Reconfigure (may overwrite apps/api/.env if you confirm later)"
    echo "  3) Abort"
    if (( NONINTERACTIVE )); then
      ACTION=resume
      hs_info "Non-interactive: resuming development stack."
    else
      require_interactive_or_flags
      choice="$(prompt_choice "Select" "1")"
      case "$choice" in
        1) ACTION=resume ;;
        2) ACTION=reconfigure ;;
        3|*) hs_info "Aborted."; exit 0 ;;
      esac
    fi
  fi
fi

# --- step 4: confirm & run ---------------------------------------------------

hs_step "Step 4/5 — Confirm and run"

MONGO_HOST_PORT="${MONGO_HOST_PORT:-27017}"

if [[ "$MODE" == "development" ]]; then
  if [[ -z "$START_APP" ]]; then
    if (( NONINTERACTIVE )); then
      START_APP=n
    else
      require_interactive_or_flags
      if confirm "Also install dependencies and start the app (pnpm install + pnpm dev)?"; then
        START_APP=y
      else
        START_APP=n
      fi
    fi
  fi

  if [[ -f apps/api/.env && "$ACTION" == "reconfigure" ]]; then
    hs_warn "apps/api/.env already exists."
    if confirm "Overwrite apps/api/.env from apps/api/.env.example?"; then
      cp apps/api/.env.example apps/api/.env
      hs_ok "Wrote apps/api/.env from example."
    else
      hs_info "Keeping existing apps/api/.env."
    fi
  elif [[ -f apps/api/.env && "$ACTION" == "fresh" ]]; then
    hs_warn "apps/api/.env already exists — will keep it unless you reconfigure."
  fi

  # Prefer a previously chosen host port from project .env (Compose reads it too).
  if [[ -f .env ]] && grep -qE '^MONGO_HOST_PORT=' .env; then
    MONGO_HOST_PORT="$(grep -E '^MONGO_HOST_PORT=' .env | head -1 | cut -d= -f2-)"
    MONGO_HOST_PORT="${MONGO_HOST_PORT:-27017}"
  fi

  # Port conflict: suggest next free host port unless our dev mongo is already up.
  our_mongo_up=0
  if docker compose -f docker-compose.dev.yml ps --status running --services 2>/dev/null | grep -qx mongo; then
    our_mongo_up=1
  fi
  if (( our_mongo_up == 0 )) && hs_port_in_use "$MONGO_HOST_PORT"; then
    local_busy="$MONGO_HOST_PORT"
    suggested="$(hs_next_free_port $((local_busy + 1)) || true)"
    if [[ -z "$suggested" ]]; then
      hs_err "Host port ${local_busy} is in use and no free port was found nearby."
      exit 1
    fi
    hs_warn "Host port ${local_busy} is already in use (another MongoDB or service)."
    echo "  Suggested free host port: ${suggested}"
    echo "  Compose will publish ${suggested}:27017 and apps/api/.env will be updated."
    if (( NONINTERACTIVE )); then
      MONGO_HOST_PORT="$suggested"
      hs_info "Non-interactive: using host port ${MONGO_HOST_PORT}."
    else
      require_interactive_or_flags
      if confirm "Configure development Mongo on host port ${suggested}?"; then
        MONGO_HOST_PORT="$suggested"
      else
        custom="$(prompt_choice "Enter a free host port to use" "$suggested")"
        if ! [[ "$custom" =~ ^[0-9]+$ ]] || (( custom < 1 || custom > 65535 )); then
          hs_err "Invalid port: ${custom}"
          exit 1
        fi
        if hs_port_in_use "$custom"; then
          hs_err "Port ${custom} is also in use. Pick another and re-run."
          exit 1
        fi
        MONGO_HOST_PORT="$custom"
      fi
    fi
  fi

  echo
  hs_info "About to:"
  echo "  • Start MongoDB (docker-compose.dev.yml, image mongo:7.0.16)"
  echo "  • Publish host port ${MONGO_HOST_PORT} → container 27017"
  echo "  • Init replica set rs0 + app user"
  if [[ ! -f apps/api/.env ]]; then
    echo "  • Create apps/api/.env from .env.example"
  fi
  if [[ "$MONGO_HOST_PORT" != "27017" ]]; then
    echo "  • Set MONGO_HOST_PORT=${MONGO_HOST_PORT} in ./.env and update apps/api/.env URI"
  fi
  if [[ "$START_APP" == "y" ]]; then
    echo "  • pnpm install, build @homestock/shared, pnpm dev"
  else
    echo "  • Leave app start to you (Mongo only)"
  fi
  echo

  if ! confirm "Proceed?"; then
    hs_info "Aborted."
    exit 0
  fi

  if [[ "$MONGO_HOST_PORT" != "27017" ]]; then
    hs_env_set "$ROOT/.env" "MONGO_HOST_PORT" "$MONGO_HOST_PORT"
    hs_set_dev_mongo_uri_port "$MONGO_HOST_PORT" "$ROOT/apps/api/.env" "$ROOT/apps/api/.env.example"
    hs_ok "Configured Mongo host port ${MONGO_HOST_PORT}."
  fi
  export MONGO_HOST_PORT

  if [[ "$START_APP" == "y" ]]; then
    "$ROOT/scripts/dev-up.sh" --app
  else
    "$ROOT/scripts/dev-up.sh"
  fi

else
  # production
  if [[ "$ACTION" == "resume" ]]; then
    echo
    hs_info "About to start existing production containers (no secret rotation)."
    echo
    if ! confirm "Proceed?"; then
      hs_info "Aborted."
      exit 0
    fi
  else
    echo
    hs_info "About to run production setup:"
    echo "  • Generate secrets under ./secrets (directory 700, files 644)"
    echo "  • Write root .env"
    echo "  • Start mongo → replica set → app user → api + caddy"
    echo "  • Create .setup-complete"
    if (( NONINTERACTIVE )); then
      echo "  • Non-interactive defaults: host=homestock.home, TZ=Europe/Bratislava,"
      echo "    household=Home, super-admin=admin@homestock.local, TLS mode=1"
    else
      echo "  • You will be prompted for hostname, timezone, household, emails, TLS"
    fi
    echo
    if ! confirm "Proceed?"; then
      hs_info "Aborted."
      exit 0
    fi
  fi

  if (( NONINTERACTIVE )); then
    export HOMESTOCK_NONINTERACTIVE=1
  fi
  "$ROOT/scripts/setup.sh"
fi

# --- step 5: summary ---------------------------------------------------------

hs_step "Step 5/5 — Summary"

if [[ "$MODE" == "development" ]]; then
  hs_ok "Development Mongo is ready."
  echo
  echo "  API (after start):  http://127.0.0.1:3000"
  echo "  Web (Vite):         http://127.0.0.1:5173"
  echo "  Mongo:              mongodb://127.0.0.1:${MONGO_HOST_PORT} (replica set rs0)"
  echo
  echo "  Seeded login (from apps/api/.env / SUPERADMIN_*):"
  echo "    Email:    admin@homestock.local"
  echo "    Password: ChangeMeNow123!"
  echo
  if [[ "$START_APP" != "y" ]]; then
    echo "  Next:"
    echo "    corepack enable && corepack prepare pnpm@9.15.0 --activate"
    echo "    pnpm install && pnpm --filter @homestock/shared build && pnpm dev"
    echo "  Or re-run: ./scripts/install.sh --dev   and opt into starting the app."
  fi
  echo
  echo "  Backup tip (production dumps): ./scripts/backup.sh"
else
  host="$(grep -E '^HOMESTOCK_HOST=' .env 2>/dev/null | cut -d= -f2- || true)"
  host="${host:-homestock.home}"
  hs_ok "Production stack should be up."
  echo
  echo "  URL: https://${host}"
  echo "  ${host} is not public DNS. On this computer add to /etc/hosts:"
  echo "    127.0.0.1 ${host}"
  echo "  On a phone, use this machine's LAN IP instead of 127.0.0.1."
  echo "  Super-admin email: see secrets/superadmin_email.txt"
  echo "  Super-admin password: save from secrets/initial-superadmin-password.txt"
  echo "    then: rm secrets/initial-superadmin-password.txt"
  echo
  echo "  Trust Caddy's local CA on phones for camera scanning:"
  echo "    docker compose exec caddy caddy trust"
  echo
  echo "  Backup: ./scripts/backup.sh"
  echo

  if [[ -f "$ROOT/scripts/backup.sh" ]]; then
    if (( NONINTERACTIVE )); then
      hs_info "Non-interactive: skipping optional backup."
    elif confirm "Run a backup now (./scripts/backup.sh)?"; then
      "$ROOT/scripts/backup.sh" || hs_warn "Backup failed — you can retry with ./scripts/backup.sh"
    fi
  fi
fi

echo
hs_ok "Done."
