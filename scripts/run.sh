#!/usr/bin/env bash
# Run one of the scripts with the IG_* settings from the repo's .env (only IG_ lines are read; nothing is
# executed from the file).
#   scripts/run.sh publish-reel.mjs jobs/my-reel.json --dry-run
#   scripts/run.sh check-token.mjs
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
ENV_FILE="${IG_ENV_FILE:-$ROOT/.env}"

if [ -f "$ENV_FILE" ]; then
  while IFS='=' read -r key value; do
    case "$key" in
      IG_ACCESS_TOKEN|IG_USER_ID|IG_GRAPH_VERSION|CLOUDFLARED)
        value="${value%\"}"; value="${value#\"}"
        export "$key=$value" ;;
    esac
  done < <(grep -E '^(IG_ACCESS_TOKEN|IG_USER_ID|IG_GRAPH_VERSION|CLOUDFLARED)=' "$ENV_FILE" || true)
fi

[ $# -ge 1 ] || { echo "usage: $0 <script.mjs> [args]" >&2; exit 1; }
script="$1"; shift
NODE="${NODE:-$(command -v node || true)}"
[ -n "$NODE" ] || { echo "node not found (Node 20 or newer is needed)" >&2; exit 1; }
exec "$NODE" "$HERE/$script" "$@"
