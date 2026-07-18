#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/knowledge-atlas"
ENV_DIR="/etc/knowledge-atlas"
DATA_DIR="/var/lib/knowledge-atlas"
ARCHIVE="/tmp/knowledge-atlas-explore.tar.gz"

mkdir -p "$APP_DIR" "$ENV_DIR" "$DATA_DIR"
tar -xzf "$ARCHIVE" -C "$APP_DIR"
chown -R root:root "$APP_DIR"
chmod 755 "$APP_DIR"
chmod 700 "$ENV_DIR" "$DATA_DIR"

if [ ! -f "$ENV_DIR/knowledge-atlas.env" ]; then
  cp "$APP_DIR/deploy/knowledge-atlas.env.example" "$ENV_DIR/knowledge-atlas.env"
  chmod 600 "$ENV_DIR/knowledge-atlas.env"
  echo "Created $ENV_DIR/knowledge-atlas.env. Fill real API keys before restarting." >&2
  exit 3
fi

cd "$APP_DIR"
npm ci

cp "$APP_DIR/deploy/knowledge-atlas.service" /etc/systemd/system/knowledge-atlas.service
systemctl daemon-reload
systemctl enable knowledge-atlas.service
systemctl restart knowledge-atlas.service
systemctl --no-pager --full status knowledge-atlas.service
