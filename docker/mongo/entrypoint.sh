#!/bin/bash
# mongod requires the keyfile to be mode 400 and owned by UID 999. A Compose
# bind mount keeps the host owner, so stage a private copy before startup.
set -euo pipefail
cp /run/secrets/mongo_keyfile /tmp/mongo-keyfile
chown 999:999 /tmp/mongo-keyfile
chmod 400 /tmp/mongo-keyfile
exec /usr/local/bin/docker-entrypoint.sh mongod --replSet rs0 --bind_ip_all --keyFile /tmp/mongo-keyfile
