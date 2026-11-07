#!/usr/bin/env bash
# Light HTTP server (no GPU). Listens on localhost only; Tailscale exposes it to your devices.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
exec "$PWD/.venv/bin/python" -W ignore -m uvicorn app.server:app --host 127.0.0.1 --port "${PORT:-8780}" --log-level warning
