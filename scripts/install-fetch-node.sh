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

systemctl --user daemon-reload
systemctl --user enable --now clerk-node.service
# Keep the service running after logout.
loginctl enable-linger "$USER" 2>/dev/null || echo "Run 'sudo loginctl enable-linger $USER' to keep the node running after logout."
sleep 3
systemctl --user --no-pager status clerk-node.service | head -12
echo "Logs: journalctl --user -u clerk-node -f"
