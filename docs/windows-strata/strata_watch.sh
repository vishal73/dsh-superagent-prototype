#!/bin/sh
# Self-healing watchdog for the Qwen text endpoint (com.vishal.strata-watchdog).
#
# Restores the endpoint when the declared state is "up" but /v1/models does not
# answer: a Windows host reboot, a network outage, a stack booted out by an
# earlier session, or a wedged tunnel. It never fights an intentional switch -
# strata_up.sh writes desired=up, strata_down.sh writes down, qwen_image_up.sh
# writes image - and only "up" is restored.
set -u
STATE="$HOME/.dsh/strata"
LOCAL_PORT="${STRATA_LOCAL_PORT:-18080}"
HERE="$(cd "$(dirname "$0")" && pwd)"
LOG="$STATE/watch.log"
LOCK="$STATE/watch.lock"
mkdir -p "$STATE"

log() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"; }

desired="$(cat "$STATE/desired" 2>/dev/null || echo up)"
[ "$desired" = "up" ] || exit 0

curl -sf --max-time 6 "http://127.0.0.1:${LOCAL_PORT}/v1/models" >/dev/null 2>&1 && exit 0

# single flight; a lock older than 15 minutes belongs to a crashed run
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -prune -mmin +15 2>/dev/null)" ]; then
    rm -rf "$LOCK"
    mkdir "$LOCK" 2>/dev/null || exit 0
  else
    exit 0
  fi
fi
trap 'rm -rf "$LOCK"' EXIT INT TERM

log "endpoint down while desired=up; running strata_up.sh"
sh "$HERE/strata_up.sh" >> "$LOG" 2>&1
log "strata_up.sh exit $?"
exit 0
