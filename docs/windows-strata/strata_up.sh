#!/bin/sh
# Bring up Qwen3.8-Flash-Next IQ3_S on the Windows box with the best measured config
# and expose it on this Mac at http://127.0.0.1:18080/v1
#
# Measured 2026-11-01 (RTX 3070 8GB / i7-12700F / 79.8GB): 721 t/s @4K, 847 @16K, 887 @40K,
# 40.7 t/s decode. Q4_K_XL on the same box: 118 t/s prefill, 19.9 t/s decode.
#
# Prefers the launchd-managed stack (com.vishal.strata-serve / com.vishal.strata-tunnel,
# RunAtLoad + KeepAlive) so "up" restores the original supervised state. Falls back to the
# older nohup supervisors when those agents are not installed.
set -eu
HOST="${STRATA_HOST:-100.105.105.124}"
USER_NAME="${STRATA_USER:-vishal}"
LOCAL_PORT="${STRATA_LOCAL_PORT:-18080}"
REMOTE_PORT="${STRATA_REMOTE_PORT:-8080}"
KEY="${STRATA_KEY:-$HOME/.ssh/id_ed25519}"
STATE="$HOME/.dsh/strata"
LA="$HOME/Library/LaunchAgents"
UID_N="$(id -u)"
PS1_LOCAL="$(cd "$(dirname "$0")/../assets/strata" && pwd)/serve-strata.ps1"
PS1_REMOTE_WIN='C:\Users\visha\strata\serve-strata.ps1'
PS1_REMOTE_SCP='C:/Users/visha/strata/serve-strata.ps1'

mkdir -p "$STATE"
SSH="ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=20 -i $KEY $USER_NAME@$HOST"

# 1. make sure the supervisor exists and is current
if [ -f "$PS1_LOCAL" ]; then
  scp -o BatchMode=yes -q -i "$KEY" "$PS1_LOCAL" "$USER_NAME@$HOST:$PS1_REMOTE_SCP" || true
fi

# 1b. unload the image model first - it holds the same 8 GiB of VRAM
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$HERE/qwen_image_down.sh" ]; then
  echo "unloading Qwen-Image..."
  sh "$HERE/qwen_image_down.sh" >/dev/null 2>&1 || true
fi

# Declared state for the watchdog, written last: the image unload above writes
# "down", so "up" must win. Best-effort so a sandboxed run still reports the
# real bootstrap failure instead of dying here.
mkdir -p "$STATE" 2>/dev/null || true
printf 'up\n' > "$STATE/desired" 2>/dev/null || true

# Mirror the declared state to the Windows boot guard, so a Windows restart while
# this Mac is off restores (up) or keeps down (down/image) the text model.
ssh -o BatchMode=yes -o ConnectTimeout=10 -i "$KEY" "$USER_NAME@$HOST" \
  "powershell -NoProfile -ExecutionPolicy Bypass -File C:/Users/visha/strata/serve-strata.ps1 set-desired -Desired up" >/dev/null 2>&1 || true
# The boot task is what restores the model after a Windows restart with this Mac off.
ssh -o BatchMode=yes -o ConnectTimeout=10 -i "$KEY" "$USER_NAME@$HOST" \
  "powershell -NoProfile -ExecutionPolicy Bypass -File C:/Users/visha/strata/serve-strata.ps1 install-boot-task" >/dev/null 2>&1 || true

# 2. start the supervisor and the tunnel
LAUNCHD=0
if [ -f "$LA/com.vishal.strata-serve.plist" ] && [ -f "$LA/com.vishal.strata-tunnel.plist" ]; then
  LAUNCHD=1
  for L in com.vishal.strata-serve com.vishal.strata-tunnel; do
    if launchctl print "gui/$UID_N/$L" >/dev/null 2>&1; then
      echo "$L already loaded"
    elif launchctl bootstrap "gui/$UID_N" "$LA/$L.plist" 2>/dev/null; then
      echo "$L bootstrapped"
    else
      echo "$L bootstrap failed" >&2
      echo "launchd registration is blocked inside the DSH file sandbox (fails with EIO);" >&2
      echo "re-run this script with file access approval, otherwise the tunnel never appears." >&2
      exit 1
    fi
  done
fi

if [ "$LAUNCHD" -eq 0 ]; then
  if [ -f "$STATE/serve.pid" ] && kill -0 "$(cat "$STATE/serve.pid")" 2>/dev/null; then
    echo "supervisor already attached (pid $(cat "$STATE/serve.pid"))"
  else
    nohup $SSH "powershell -NoProfile -ExecutionPolicy Bypass -File $PS1_REMOTE_WIN start" \
      >> "$STATE/serve.log" 2>&1 &
    echo $! > "$STATE/serve.pid"
    echo "supervisor started (pid $(cat "$STATE/serve.pid"))"
  fi

  if [ -f "$STATE/tunnel.pid" ] && kill -0 "$(cat "$STATE/tunnel.pid")" 2>/dev/null; then
    echo "tunnel already up (pid $(cat "$STATE/tunnel.pid"))"
  else
    pkill -f "ssh .*-L ${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT}" 2>/dev/null || true
    nohup ssh -N -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=20 \
      -o ExitOnForwardFailure=yes -i "$KEY" \
      -L "${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT}" "$USER_NAME@$HOST" >> "$STATE/tunnel.log" 2>&1 &
    echo $! > "$STATE/tunnel.pid"
    echo "tunnel started (pid $(cat "$STATE/tunnel.pid"))"
  fi
fi

# 3. wait for the model to answer through the tunnel
i=0
while [ "$i" -lt 90 ]; do
  if curl -sf --max-time 3 "http://127.0.0.1:${LOCAL_PORT}/v1/models" >/dev/null 2>&1; then
    echo "ready: http://127.0.0.1:${LOCAL_PORT}/v1"
    curl -s "http://127.0.0.1:${LOCAL_PORT}/v1/models"
    echo
    exit 0
  fi
  i=$((i + 1))
  sleep 2
done
# A tunnel can outlive the engine and keep 18080 listening, or a forward can
# wedge after a host outage. Ask launchd to restart the managed stack once
# before giving up, so "up" also repairs that half-state.
if [ "$LAUNCHD" -eq 1 ]; then
  echo "not ready yet; restarting the managed stack once (launchctl kickstart -k)" >&2
  for L in com.vishal.strata-serve com.vishal.strata-tunnel; do
    launchctl kickstart -k "gui/$UID_N/$L" 2>/dev/null || true
  done
  i=0
  while [ "$i" -lt 45 ]; do
    if curl -sf --max-time 3 "http://127.0.0.1:$LOCAL_PORT/v1/models" >/dev/null 2>&1; then
      echo "ready after recovery: http://127.0.0.1:$LOCAL_PORT/v1"
      curl -s "http://127.0.0.1:$LOCAL_PORT/v1/models"
      echo
      exit 0
    fi
    i=$((i + 1))
    sleep 4
  done
fi
echo "not ready after ~4 min; see $STATE/serve.log, $STATE/serve.err, $STATE/tunnel.err, $STATE/watch.log" >&2
exit 1
