#!/bin/sh
set -eu

read_secret() {
  var_name="$1"
  file_var="${var_name}_FILE"
  eval "file_path=\${$file_var:-}"
  if [ -n "${file_path:-}" ] && [ -f "$file_path" ]; then
    export "$var_name=$(cat "$file_path" | tr -d '\r\n')"
  fi
}

read_secret MONGODB_URI
read_secret SESSION_SECRET
read_secret SUPERADMIN_EMAIL
read_secret SUPERADMIN_PASSWORD
read_secret FIRST_HOUSEHOLD_NAME
read_secret FIRST_HOUSEHOLD_ADMIN_EMAIL

exec node dist/main.js
