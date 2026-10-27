#!/usr/bin/env bash
# Shared helpers for HomeStock scripts.

ensure_pnpm() {
  if command -v pnpm >/dev/null 2>&1; then
    return 0
  fi
  if command -v corepack >/dev/null 2>&1; then
    # May need write access to the Node prefix; fall back to npx if it fails.
    if corepack enable >/dev/null 2>&1 && corepack prepare pnpm@9.15.0 --activate >/dev/null 2>&1; then
      if command -v pnpm >/dev/null 2>&1; then
        return 0
      fi
    fi
  fi
  if command -v npx >/dev/null 2>&1; then
    pnpm() { npx --yes pnpm@9.15.0 "$@"; }
    export -f pnpm
    return 0
  fi
  echo "pnpm not found. Install Node 22+ and run: corepack enable && corepack prepare pnpm@9.15.0 --activate" >&2
  return 1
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
