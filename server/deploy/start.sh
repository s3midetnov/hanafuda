#!/usr/bin/env bash
# Runs the game server and the Cloudflare tunnel in a tmux session, without root.
#   ./start.sh          start both (whatever already runs is left alone)
#   ./start.sh server   start only the game server
# Expects next to it: server.mjs, node/, cloudflared, tunnel.json (tunnel credentials).
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

SESSION=hanafuda
ORIGIN=https://s3midetnov.github.io
TUNNEL_ID=$(sed -E 's/.*"TunnelID" *: *"([^"]+)".*/\1/' tunnel.json)

SERVER_CMD="PORT=8787 HOST=127.0.0.1 ALLOWED_ORIGINS=$ORIGIN ./node/bin/node server.mjs"
TUNNEL_CMD="./cloudflared tunnel --no-autoupdate run --credentials-file tunnel.json --url http://127.0.0.1:8787 $TUNNEL_ID"

# Opens a tmux window that restarts its program three seconds after it exits.
window() {
  local name=$1 cmd="while true; do $2; echo \"[$1 stopped, restarting in 3 s]\"; sleep 3; done"
  if ! tmux has-session -t "=$SESSION" 2>/dev/null; then
    tmux new-session -d -s "$SESSION" -n "$name" -c "$PWD" bash -c "$cmd"
  elif ! tmux list-windows -t "=$SESSION" -F '#W' | grep -qx "$name"; then
    tmux new-window -d -t "=$SESSION:" -n "$name" -c "$PWD" bash -c "$cmd"
  else
    echo "$name is already running"
  fi
}

window server "$SERVER_CMD"
[ "${1:-}" = server ] || window tunnel "$TUNNEL_CMD"
tmux list-windows -t "=$SESSION" -F 'running: #W'
