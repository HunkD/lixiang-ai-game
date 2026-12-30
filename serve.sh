#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PORT="${1:-8787}"

cd "$ROOT/site"
printf '波浪试炼本地预览:\n'
printf '  本机:   http://127.0.0.1:%s/\n' "$PORT"
for iface in en0 en1 en2; do
  ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
  if [ -n "$ip" ]; then
    printf '  局域网: http://%s:%s/  (%s)\n' "$ip" "$PORT" "$iface"
  fi
done
printf '按 Ctrl+C 结束。\n\n'

exec python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$PWD"
