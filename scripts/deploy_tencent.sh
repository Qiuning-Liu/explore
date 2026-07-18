#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <ssh-target> [ssh-port]" >&2
  echo "Example: $0 ubuntu@62.234.72.143 22" >&2
  exit 2
fi

SSH_TARGET="$1"
SSH_PORT="${2:-22}"
APP_DIR="/opt/knowledge-atlas"
ENV_DIR="/etc/knowledge-atlas"
DATA_DIR="/var/lib/knowledge-atlas"
ARCHIVE="/tmp/knowledge-atlas-explore.tar.gz"

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_ROOT"

echo "Building production bundle for /explore/ ..."
npm run build

echo "Creating deployment archive ..."
tar \
  --exclude='./node_modules' \
  --exclude='./.data' \
  --exclude='./.env' \
  --exclude='./.env.*' \
  --exclude='./.npm-cache' \
  --exclude='./qa' \
  --exclude='./screenshots' \
  -czf "$ARCHIVE" \
  .

echo "Uploading archive to $SSH_TARGET ..."
scp -P "$SSH_PORT" "$ARCHIVE" "$SSH_TARGET:/tmp/knowledge-atlas-explore.tar.gz"

echo "Installing on server ..."
ssh -p "$SSH_PORT" "$SSH_TARGET" "sudo bash -s" <<'REMOTE'
set -euo pipefail

APP_DIR="/opt/knowledge-atlas"
ENV_DIR="/etc/knowledge-atlas"
DATA_DIR="/var/lib/knowledge-atlas"

mkdir -p "$APP_DIR" "$ENV_DIR" "$DATA_DIR"
tar -xzf /tmp/knowledge-atlas-explore.tar.gz -C "$APP_DIR"
chown -R root:root "$APP_DIR"
chmod 755 "$APP_DIR"
chmod 700 "$ENV_DIR" "$DATA_DIR"

cd "$APP_DIR"
if command -v npm >/dev/null 2>&1; then
  npm ci
else
  echo "npm is not installed. Install Node.js 20+ first." >&2
  exit 1
fi

if [ ! -f "$ENV_DIR/knowledge-atlas.env" ]; then
  cp "$APP_DIR/deploy/knowledge-atlas.env.example" "$ENV_DIR/knowledge-atlas.env"
  chmod 600 "$ENV_DIR/knowledge-atlas.env"
  echo "Created $ENV_DIR/knowledge-atlas.env. Fill real API keys before starting the service." >&2
  exit 3
fi

cp "$APP_DIR/deploy/knowledge-atlas.service" /etc/systemd/system/knowledge-atlas.service
systemctl daemon-reload
systemctl enable knowledge-atlas.service
systemctl restart knowledge-atlas.service
systemctl --no-pager --full status knowledge-atlas.service

echo
echo "Service is running. Add deploy/nginx-explore.conf inside the existing HTTPS server block, then run:"
echo "  sudo nginx -t && sudo systemctl reload nginx"
REMOTE

echo "Done. Verify: https://www.edudatachat.com/explore/"
