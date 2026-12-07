#!/bin/sh
set -eu

umask 077

service_role=$(printf '%s' "${AGENTOS_SERVICE_ROLE:-agentos}" | tr '[:upper:]' '[:lower:]')

if [ "$service_role" = "browser-worker" ]; then
  export AGENTOS_BROWSER_WORKER_HOST="${AGENTOS_BROWSER_WORKER_HOST:-::}"
  export AGENTOS_BROWSER_DISABLE_CHROMIUM_SANDBOX="${AGENTOS_BROWSER_DISABLE_CHROMIUM_SANDBOX:-1}"
  exec /agentos/scripts/railway-browser-worker-entrypoint.sh
fi

# Railway can inject a service PORT even when its generated public domain still
# targets the template default (3000). Keep the public proxy and Next.js listener
# aligned for every fresh template deployment.
export PORT=3000

if [ "${RAILWAY_ENVIRONMENT_ID:-}" != "" ] && [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" != "/data" ]; then
  echo "AgentOS requires a Railway volume mounted at /data." >&2
  exit 1
fi

if [ "${OPENCLAW_GATEWAY_TOKEN:-}" = "" ]; then
  echo "OPENCLAW_GATEWAY_TOKEN is required. Configure it with a generated Railway template secret." >&2
  exit 1
fi

if [ "${AGENTOS_API_TOKEN:-}" = "" ]; then
  echo "AGENTOS_API_TOKEN is required. Configure it with a generated Railway template secret." >&2
  exit 1
fi

mkdir -p /data/agentos/mission-control /data/browser-profiles /data/openclaw /data/openclaw-config /data/workspaces
chown node:node \
  /data \
  /data/agentos \
  /data/agentos/mission-control \
  /data/browser-profiles \
  /data/openclaw \
  /data/openclaw-config \
  /data/workspaces
chmod 0700 \
  /data/agentos \
  /data/agentos/mission-control \
  /data/browser-profiles \
  /data/openclaw \
  /data/openclaw-config \
  /data/workspaces

if [ ! -s /data/agentos/instance-protection.json ] && [ "${AGENTOS_INITIAL_ADMIN_PASSWORD:-}" = "" ]; then
  echo "AGENTOS_INITIAL_ADMIN_PASSWORD is required for the first deployment." >&2
  exit 1
fi

# Clean stale gateway state + tmp from previous container for clean bootstrap
find /data/openclaw -mindepth 1 -delete 2>/dev/null || true
find /data/openclaw-config -mindepth 1 -delete 2>/dev/null || true

# Swap file to stretch 1GB past gateway startup peak (~256MB, leaves ~200MB for data)
SWAPFILE="/data/swapfile"
if [ ! -f "$SWAPFILE" ]; then
  echo "Creating 128MB swap file..." >&2
  dd if=/dev/zero of="$SWAPFILE" bs=1M count=128 2>/dev/null
  chmod 0600 "$SWAPFILE"
  mkswap "$SWAPFILE" >/dev/null 2>&1 || true
fi
swapon "$SWAPFILE" 2>/dev/null && echo "Swap active." >&2 || echo "Swap unsupported in this container." >&2

exec gosu node:node node /agentos/scripts/railway-supervisor.mjs
