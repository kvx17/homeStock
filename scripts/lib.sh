#!/usr/bin/env bash
# Shared helpers for HomeStock scripts.

# --- colors (TTY only) -------------------------------------------------------

homestock_init_colors() {
  if [[ -t 1 ]]; then
    HS_BOLD=$'\033[1m'
    HS_DIM=$'\033[2m'
    HS_RED=$'\033[31m'
    HS_GREEN=$'\033[32m'
    HS_YELLOW=$'\033[33m'
    HS_CYAN=$'\033[36m'
    HS_RESET=$'\033[0m'
  else
    HS_BOLD=''
    HS_DIM=''
    HS_RED=''
    HS_GREEN=''
    HS_YELLOW=''
    HS_CYAN=''
    HS_RESET=''
  fi
}

hs_info() { printf '%s%s%s\n' "${HS_CYAN:-}" "$*" "${HS_RESET:-}"; }
hs_ok() { printf '%s%s%s\n' "${HS_GREEN:-}" "$*" "${HS_RESET:-}"; }
hs_warn() { printf '%s%s%s\n' "${HS_YELLOW:-}" "$*" "${HS_RESET:-}" >&2; }
hs_err() { printf '%s%s%s\n' "${HS_RED:-}" "$*" "${HS_RESET:-}" >&2; }
hs_step() { printf '\n%s%s%s\n' "${HS_BOLD:-}" "$*" "${HS_RESET:-}"; }

# --- tooling -----------------------------------------------------------------

# Resolve a real pnpm binary (never an exported shell function wrapping npx —
# that recurses forever when package.json has "packageManager": "pnpm@…").
ensure_pnpm() {
  # Drop a leftover recursive stub from older script versions.
  if declare -F pnpm >/dev/null 2>&1; then
    unset -f pnpm
  fi

  if command -v pnpm >/dev/null 2>&1; then
    return 0
  fi

  if command -v corepack >/dev/null 2>&1; then
    if corepack enable >/dev/null 2>&1 && corepack prepare pnpm@9.15.0 --activate >/dev/null 2>&1; then
      if command -v pnpm >/dev/null 2>&1; then
        return 0
      fi
    fi
  fi

  # Local install under XDG data (no sudo, no npx↔packageManager loop).
  if ! command -v npm >/dev/null 2>&1; then
    echo "pnpm not found. Install Node 22+ with npm, then: npm install -g pnpm@9.15.0" >&2
    return 1
  fi

  local tools_dir="${XDG_DATA_HOME:-$HOME/.local/share}/homestock/tools"
  local bin_dir="$tools_dir/bin"
  local pnpm_bin="$tools_dir/node_modules/.bin/pnpm"
  mkdir -p "$bin_dir"

  if [[ ! -x "$pnpm_bin" ]]; then
    echo "Installing pnpm@9.15.0 into ${tools_dir} ..."
    if ! npm install --prefix "$tools_dir" --silent pnpm@9.15.0; then
      echo "Failed to install pnpm locally. Try: npm install -g pnpm@9.15.0" >&2
      return 1
    fi
  fi

  if [[ ! -x "$pnpm_bin" ]]; then
    echo "pnpm binary missing after install at ${pnpm_bin}" >&2
    return 1
  fi

  ln -sfn "$pnpm_bin" "$bin_dir/pnpm"
  export PATH="${bin_dir}:${PATH}"

  if ! command -v pnpm >/dev/null 2>&1; then
    echo "pnpm still not on PATH after local install." >&2
    return 1
  fi
  return 0
}

# Start a Compose service using a local image when present (no re-pull).
compose_up_local_image() {
  local compose_file="$1"
  local image="$2"
  shift 2
  if docker image inspect "$image" >/dev/null 2>&1; then
    echo "Using local image ${image} (skip pull)"
    docker compose -f "$compose_file" up -d --pull never "$@"
  else
    echo "Image ${image} not found locally — pulling once..."
    docker compose -f "$compose_file" up -d --pull missing "$@"
  fi
}

# --- Docker / prerequisite checks --------------------------------------------

# Strip unix:// prefix from a Docker host URL for filesystem checks.
_docker_host_path() {
  local host="${1:-}"
  if [[ "$host" == unix://* ]]; then
    printf '%s' "${host#unix://}"
  else
    printf '%s' "$host"
  fi
}

# Best-effort endpoint the CLI will use (DOCKER_HOST or active context).
_docker_endpoint() {
  if [[ -n "${DOCKER_HOST:-}" ]]; then
    printf '%s' "$DOCKER_HOST"
    return 0
  fi
  if command -v docker >/dev/null 2>&1; then
    local ctx endpoint
    ctx="$(docker context show 2>/dev/null || true)"
    if [[ -n "$ctx" ]]; then
      endpoint="$(docker context inspect "$ctx" --format '{{.Endpoints.docker.Host}}' 2>/dev/null || true)"
      if [[ -n "$endpoint" ]]; then
        printf '%s' "$endpoint"
        return 0
      fi
    fi
  fi
  printf '%s' "unix:///var/run/docker.sock"
}

print_docker_daemon_help() {
  local endpoint sock ctx
  endpoint="$(_docker_endpoint)"
  sock="$(_docker_host_path "$endpoint")"
  ctx="$(docker context show 2>/dev/null || true)"

  hs_err "Docker daemon is not reachable."
  echo >&2
  hs_warn "CLI endpoint: ${endpoint}${ctx:+ (context: ${ctx})}" >&2

  if [[ "$endpoint" == *'/.docker/desktop/docker.sock'* ]] || [[ "$endpoint" == *'/docker/desktop/docker.sock'* ]]; then
    hs_warn "That is a Docker Desktop socket." >&2
    if [[ ! -S "$sock" ]]; then
      echo "  The socket file is missing — Desktop is not running or not installed." >&2
    else
      echo "  The socket exists but the daemon did not respond — start/restart Docker Desktop." >&2
    fi
    echo >&2
    echo "  Options:" >&2
    echo "    • Start Docker Desktop, or" >&2
    echo "    • Switch to the system engine on Linux:" >&2
    echo "        unset DOCKER_HOST" >&2
    echo "        docker context use default" >&2
    echo "        sudo systemctl start docker   # socket: unix:///var/run/docker.sock" >&2
  elif [[ -n "${DOCKER_HOST:-}" ]]; then
    hs_warn "DOCKER_HOST is set to: ${DOCKER_HOST}" >&2
    echo "  • Check that DOCKER_HOST points at a running engine." >&2
    echo "  • To use the default context/socket instead: unset DOCKER_HOST" >&2
    if [[ "$(uname -s)" == "Linux" ]]; then
      echo "      docker context use default" >&2
      echo "      sudo systemctl start docker" >&2
    fi
  else
    if [[ "$(uname -s)" == "Linux" ]]; then
      echo "On Linux (engine / docker.service — not Docker Desktop):" >&2
      echo "  sudo systemctl start docker" >&2
      echo "  # or: sudo service docker start" >&2
      echo "  # ensure you can access the socket (often /var/run/docker.sock)," >&2
      echo "  # e.g. membership in the 'docker' group, then re-login." >&2
      if [[ ! -S /var/run/docker.sock ]]; then
        hs_warn "/var/run/docker.sock is missing — the daemon is probably not running." >&2
      fi
    else
      echo "  • Start Docker Desktop (or your Docker engine), then retry." >&2
    fi
  fi
  echo >&2
  echo "Verify with: docker info" >&2
}

# Returns 0 if Docker CLI + Compose v2 + daemon are OK.
# Sets CHECK_DOCKER_DETAIL for --check reports.
check_docker() {
  CHECK_DOCKER_DETAIL=""

  if ! command -v docker >/dev/null 2>&1; then
    CHECK_DOCKER_DETAIL="Docker CLI not found in PATH"
    return 1
  fi

  if ! docker compose version >/dev/null 2>&1; then
    CHECK_DOCKER_DETAIL="Docker Compose v2 plugin not available (need: docker compose)"
    return 1
  fi

  local endpoint sock
  endpoint="$(_docker_endpoint)"
  sock="$(_docker_host_path "$endpoint")"
  if [[ "$endpoint" == unix://* ]] && [[ ! -e "$sock" ]]; then
    CHECK_DOCKER_DETAIL="Docker endpoint missing: ${endpoint}"
    return 1
  fi

  if ! docker info >/dev/null 2>&1; then
    CHECK_DOCKER_DETAIL="Docker daemon not reachable via ${endpoint}"
    return 1
  fi

  CHECK_DOCKER_DETAIL="Docker CLI + Compose v2 + daemon OK"
  return 0
}

check_openssl() {
  CHECK_OPENSSL_DETAIL=""
  if ! command -v openssl >/dev/null 2>&1; then
    CHECK_OPENSSL_DETAIL="openssl not found (required to generate production secrets)"
    return 1
  fi
  CHECK_OPENSSL_DETAIL="openssl OK"
  return 0
}

# Development tooling: Node 22+ and a path to pnpm (inspect only — no downloads).
# Call ensure_pnpm separately before running the app.
check_node_dev() {
  CHECK_NODE_DETAIL=""
  if ! command -v node >/dev/null 2>&1; then
    CHECK_NODE_DETAIL="Node.js not found (need Node 22+)"
    return 1
  fi
  local major
  major="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || true)"
  if [[ -z "$major" ]] || (( major < 22 )); then
    CHECK_NODE_DETAIL="Node $(node -v 2>/dev/null || echo '?') found; need Node 22+"
    return 1
  fi

  if command -v pnpm >/dev/null 2>&1; then
    CHECK_NODE_DETAIL="Node $(node -v), pnpm $(pnpm --version 2>/dev/null || echo '?')"
    return 0
  fi
  if command -v corepack >/dev/null 2>&1; then
    CHECK_NODE_DETAIL="Node $(node -v), Corepack available (pnpm will be activated on install)"
    return 0
  fi
  if command -v npm >/dev/null 2>&1; then
    CHECK_NODE_DETAIL="Node $(node -v), npm available (pnpm will be installed locally on first run)"
    return 0
  fi

  CHECK_NODE_DETAIL="Node $(node -v) OK but no pnpm/Corepack/npm to obtain pnpm"
  return 1
}


# True when stdin is an interactive terminal (or forced interactive).
hs_is_tty() {
  [[ -t 0 ]]
}

# --- ports / env files -------------------------------------------------------

# Return 0 if something is listening on TCP port on localhost (or all interfaces).
hs_port_in_use() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -tlnH "sport = :${port}" 2>/dev/null | grep -q .
    return $?
  fi
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"${port}" -sTCP:LISTEN >/dev/null 2>&1
    return $?
  fi
  # Bash /dev/tcp: connect success ⇒ something accepted the connection.
  (echo >/dev/tcp/127.0.0.1/"${port}") >/dev/null 2>&1
}

# Print the next free TCP port starting at $1 (inclusive), scanning up to +100.
hs_next_free_port() {
  local start="${1:-27017}"
  local p="$start"
  local max=$((start + 100))
  while (( p <= max )); do
    if ! hs_port_in_use "$p"; then
      printf '%s' "$p"
      return 0
    fi
    p=$((p + 1))
  done
  return 1
}

# Set KEY=VALUE in a dotenv-style file (create file if missing).
hs_env_set() {
  local file="$1"
  local key="$2"
  local value="$3"
  mkdir -p "$(dirname "$file")"
  if [[ -f "$file" ]] && grep -qE "^${key}=" "$file"; then
    # Avoid sed -i portability issues: rewrite via temp file.
    local tmp
    tmp="$(mktemp)"
    awk -v k="$key" -v v="$value" '
      BEGIN { done = 0 }
      index($0, k "=") == 1 && !done { print k "=" v; done = 1; next }
      { print }
      END { if (!done) print k "=" v }
    ' "$file" >"$tmp"
    mv "$tmp" "$file"
  else
    printf '%s=%s\n' "$key" "$value" >>"$file"
  fi
}

# Non-empty household-admin address. Empty is handled by the caller.
# Requires a dotted domain and a 2+ letter TLD (admin@homestock.local is valid).
hs_is_email() {
  local email="$1"
  local re='^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}$'
  [[ "$email" =~ $re ]] || return 1
  [[ "$email" == *..* || "$email" == *.@* || "$email" == *@.* || "$email" == *. ]] && return 1
  return 0
}

# True when a container is crash-looping rather than still starting.
# "running" with a historical RestartCount is not a crash (resume after a bad start).
hs_container_crashloop() {
  local status="$1"
  local restarts="${2:-0}"
  if [[ "$status" == "restarting" ]]; then
    return 0
  fi
  [[ "$restarts" =~ ^[0-9]+$ ]] || return 1
  if [[ "$status" == "exited" || "$status" == "dead" ]] && (( restarts > 0 )); then
    return 0
  fi
  return 1
}

# Ensure apps/api/.env MONGODB_URI uses 127.0.0.1:$host_port (create from example if needed).
hs_set_dev_mongo_uri_port() {
  local host_port="$1"
  local env_file="${2:-apps/api/.env}"
  local example="${3:-apps/api/.env.example}"
  if [[ ! -f "$env_file" ]]; then
    cp "$example" "$env_file"
  fi
  local tmp
  tmp="$(mktemp)"
  awk -v port="$host_port" '
    /^MONGODB_URI=/ {
      uri = substr($0, index($0, "=") + 1)
      # Replace host:port after @ (or // if no auth) for 127.0.0.1 / localhost.
      if (match(uri, /@127\.0\.0\.1:[0-9]+/)) {
        uri = substr(uri, 1, RSTART) "127.0.0.1:" port substr(uri, RSTART + RLENGTH)
      } else if (match(uri, /@localhost:[0-9]+/)) {
        uri = substr(uri, 1, RSTART) "localhost:" port substr(uri, RSTART + RLENGTH)
      } else if (match(uri, /\/\/127\.0\.0\.1:[0-9]+/)) {
        uri = substr(uri, 1, RSTART + 1) "127.0.0.1:" port substr(uri, RSTART + RLENGTH)
      }
      print "MONGODB_URI=" uri
      next
    }
    { print }
  ' "$env_file" >"$tmp"
  mv "$tmp" "$env_file"
}

# bash scripts/lib.sh — assert-only, not used when sourced.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  fail=0
  hs_is_email "ada@example.com" || fail=1
  hs_is_email "admin@homestock.local" || fail=1
  hs_is_email "user.name+tag@example.co.uk" || fail=1
  hs_is_email "" && fail=1
  hs_is_email "not-an-email" && fail=1
  hs_is_email "ada@" && fail=1
  hs_is_email "@example.com" && fail=1
  hs_is_email "ada@localhost" && fail=1
  hs_is_email "a@b.c" && fail=1
  hs_is_email "a..b@example.com" && fail=1
  hs_is_email "a.@example.com" && fail=1
  hs_container_crashloop restarting 0 || fail=1
  hs_container_crashloop restarting 2 || fail=1
  hs_container_crashloop exited 1 || fail=1
  hs_container_crashloop dead 1 || fail=1
  hs_container_crashloop running 5 && fail=1
  hs_container_crashloop exited 0 && fail=1
  hs_container_crashloop created 0 && fail=1
  hs_container_crashloop "" 0 && fail=1
  if (( fail )); then
    echo "lib.sh self-check failed" >&2
    exit 1
  fi
  echo "lib.sh self-check ok"
fi
