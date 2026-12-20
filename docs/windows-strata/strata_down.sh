#!/bin/sh
# Stop the tunnel and the remote model server.
#
# Order matters: the launchd agents (com.vishal.strata-serve / com.vishal.strata-tunnel) have
# RunAtLoad + KeepAlive, so they respawn the tunnel within seconds. Boot them out first, then
# clear any older nohup supervisors, then ask the remote supervisor to stop the engine.
set -eu
HOST="${STRATA_HOST:-100.105.105.124}"
USER_NAME="${STRATA_USER:-vishal}"
LOCAL_PORT="${STRATA_LOCAL_PORT:-18080}"
REMOTE_PORT="${STRATA_REMOTE_PORT:-8080}"
KEY="${STRATA_KEY:-$HOME/.ssh/id_ed25519}"
STATE="$HOME/.dsh/strata"
UID_N="$(id -u)"

# Declared state for the watchdog: stopped stays stopped until strata_up.sh runs.
mkdir -p "$STATE" 2>/dev/null || true
printf 'down\n' > "$STATE/desired" 2>/dev/null || true

# Mirror the declared state to the Windows boot guard, so a Windows restart while
# this Mac is off restores (up) or keeps down (down/image) the text model.
ssh -o BatchMode=yes -o ConnectTimeout=10 -i "$KEY" "$USER_NAME@$HOST" \
  "powershell -NoProfile -ExecutionPolicy Bypass -File C:/Users/visha/strata/serve-strata.ps1 set-desired -Desired down" >/dev/null 2>&1 || true

# 1. stop the launchd-managed stack, so nothing respawns the tunnel
for L in com.vishal.strata-serve com.vishal.strata-tunnel; do
  launchctl bootout "gui/$UID_N/$L" 2>/dev/null || true
done

# 2. stop older nohup-supervised processes (best effort; state files may be read-only)
if [ -f "$STATE/tunnel.pid" ]; then kill "$(cat "$STATE/tunnel.pid")" 2>/dev/null || true; rm -f "$STATE/tunnel.pid" 2>/dev/null || true; fi
if [ -f "$STATE/serve.pid" ]; then kill "$(cat "$STATE/serve.pid")" 2>/dev/null || true; rm -f "$STATE/serve.pid" 2>/dev/null || true; fi
pkill -f "ssh .*-L ${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT}" 2>/dev/null || true

# 3. stop the remote engine gracefully (it has a 30 s shutdown timeout)
ssh -o BatchMode=yes -o ConnectTimeout=15 -i "$KEY" "$USER_NAME@$HOST" \
  'powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\visha\strata\serve-strata.ps1 stop' || true
echo "stopped"
