#!/usr/bin/env bash
# Install the Clerk fetch node as a systemd user service (Linux).
#
#   CLERK_URL=https://clerk.example.workers.dev NODE_TOKEN=... NODE_ID=trinity ./scripts/install-fetch-node.sh
#
# Add LOCAL_STT=1 on a machine with an NVIDIA GPU: it transcribes on the GPU while it is free.
# The token is written to ~/.config/clerk/node.env with mode 600, never into the unit file.
set -euo pipefail

: "${CLERK_URL:?set CLERK_URL}"
: "${NODE_TOKEN:?set NODE_TOKEN}"
NODE_ID="${NODE_ID:-$(hostname -s)}"
NODE_CAPACITY="${NODE_CAPACITY:-3}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"

command -v node >/dev/null || { echo "Node.js 22+ is required"; exit 1; }
command -v ffmpeg >/dev/null || { echo "ffmpeg is required (sudo apt-get install -y ffmpeg)"; exit 1; }
if ! command -v yt-dlp >/dev/null; then
  command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
  "$HOME/.local/bin/uv" tool install yt-dlp
fi

(cd "$REPO" && npm ci && npm run build)

mkdir -p "$HOME/.config/clerk" "$HOME/.config/systemd/user"
umask 077
cat > "$HOME/.config/clerk/node.env" <<EOF
CLERK_URL=$CLERK_URL
NODE_TOKEN=$NODE_TOKEN
NODE_ID=$NODE_ID
NODE_CAPACITY=$NODE_CAPACITY
PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
${YTDLP_PROXY:+YTDLP_PROXY=$YTDLP_PROXY}
${LOCAL_STT:+LOCAL_STT=$LOCAL_STT}
EOF
umask 022

cat > "$HOME/.config/systemd/user/clerk-node.service" <<EOF
[Unit]
Description=Clerk fetch node
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=%h/.config/clerk/node.env
WorkingDirectory=$REPO
ExecStart=$(command -v node) $REPO/dist/fetchnode.js
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=default.target
EOF

NODE_BIN="$(command -v node)"
LOG_DIR="$HOME/.local/state/clerk"
mkdir -p "$LOG_DIR"

# Keep user services running without a login session (needed when installed from a CI runner).
loginctl enable-linger "$USER" 2>/dev/null || true
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
for _ in 1 2 3 4 5; do [ -S "$XDG_RUNTIME_DIR/bus" ] && break; sleep 1; done

if systemctl --user daemon-reload 2>/dev/null; then
  systemctl --user enable clerk-node.service
  systemctl --user restart clerk-node.service
  sleep 5
  systemctl --user --no-pager status clerk-node.service | head -12 || true
  echo "MODE=systemd  Logs: journalctl --user -u clerk-node -f"
else
  # No user systemd: run in the background and start again after a reboot.
  echo "systemd user services are not available; using a background process and an @reboot cron entry."
  RUNNER="$HOME/.config/clerk/run-node.sh"
  cat > "$RUNNER" <<EOF2
#!/usr/bin/env bash
set -a; . "$HOME/.config/clerk/node.env"; set +a
cd "$REPO"
exec "$NODE_BIN" "$REPO/dist/fetchnode.js" >> "$LOG_DIR/node.log" 2>&1
EOF2
  chmod 700 "$RUNNER"
  pkill -f "$REPO/dist/fetchnode.js" 2>/dev/null || true
  # RUNNER_TRACKING_ID= stops a GitHub runner from killing the process when the job ends.
  RUNNER_TRACKING_ID= setsid nohup "$RUNNER" >/dev/null 2>&1 < /dev/null &
  ( crontab -l 2>/dev/null | grep -v "clerk/run-node.sh"; echo "@reboot $RUNNER" ) | crontab -
  sleep 5
  tail -5 "$LOG_DIR/node.log" || true
  echo "MODE=background  Logs: $LOG_DIR/node.log"
fi
