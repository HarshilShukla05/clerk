#!/usr/bin/env bash
# Clerk fetch node on a GCP VM (Ubuntu 24.04). Runs at every boot; safe to repeat.
# Metadata: clerk-bucket, clerk-rev (code tarball), clerk-url, clerk-node-id.
# Secret Manager: clerk-node-token (read by the VM's service account only).
exec > /var/log/clerk-node-setup.log 2>&1
set -euxo pipefail
md() { curl -fs -H "Metadata-Flavor: Google" "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
B=$(md clerk-bucket); REV=$(md clerk-rev); URL=$(md clerk-url); ID=$(md clerk-node-id)
PROJECT=$(curl -fs -H "Metadata-Flavor: Google" http://metadata.google.internal/computeMetadata/v1/project/project-id)

# 1. System packages (once).
if ! command -v node >/dev/null || ! command -v ffmpeg >/dev/null; then
  apt-get update -y
  DEBIAN_FRONTEND=noninteractive apt-get install -y ffmpeg python3-venv curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
fi
id clerk >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/clerk --shell /usr/sbin/nologin clerk

# 2. CPU Whisper (fallback when Workers AI is out of its free allowance). PyAV 16 breaks faster-whisper.
if [ ! -x /opt/whisper/bin/python ]; then python3 -m venv /opt/whisper; fi
/opt/whisper/bin/pip install -q faster-whisper "av<16"

# 3. yt-dlp for the clerk user, so the node can update it daily.
[ -x /usr/local/bin/uv ] || curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin INSTALLER_NO_MODIFY_PATH=1 sh
sudo -u clerk -H /usr/local/bin/uv tool install yt-dlp || sudo -u clerk -H /usr/local/bin/uv tool upgrade yt-dlp

# 4. Node code for this revision.
if [ "$(cat /opt/clerk-node/REV 2>/dev/null)" != "$REV" ]; then
  rm -rf /opt/clerk-node.new && mkdir -p /opt/clerk-node.new
  gcloud storage cp "gs://$B/node/clerk-node-$REV.tgz" /tmp/clerk-node.tgz
  tar -xzf /tmp/clerk-node.tgz -C /opt/clerk-node.new && rm -f /tmp/clerk-node.tgz
  (cd /opt/clerk-node.new && npm ci --omit=dev --no-audit --no-fund)
  echo "$REV" > /opt/clerk-node.new/REV
  rm -rf /opt/clerk-node.old; [ -d /opt/clerk-node ] && mv /opt/clerk-node /opt/clerk-node.old
  mv /opt/clerk-node.new /opt/clerk-node
fi

# 5. Settings. The token comes from Secret Manager at each boot and is readable by root and clerk only.
TOKEN=$(gcloud secrets versions access latest --secret clerk-node-token --project "$PROJECT")
install -m 0640 -o root -g clerk /dev/null /etc/clerk-node.env
cat > /etc/clerk-node.env <<ENV
CLERK_URL=$URL
NODE_TOKEN=$TOKEN
NODE_ID=$ID
NODE_CAPACITY=3
STT_ORDER=worker,local
LOCAL_STT=1
LOCAL_STT_CMD=/opt/whisper/bin/python /opt/clerk-node/scripts/whisper_worker.py
LOCAL_STT_MAX_WAITING=1
WHISPER_DEVICE=cpu
WHISPER_MODEL=small
WHISPER_COMPUTE_TYPE=int8
WHISPER_NO_VAD_RETRY=0
HOME=/var/lib/clerk
HF_HOME=/var/lib/clerk/hf
PATH=/var/lib/clerk/.local/bin:/usr/local/bin:/usr/bin:/bin
YTDLP_UPDATE_CMD=/usr/local/bin/uv tool upgrade yt-dlp
ENV
unset TOKEN

# 6. Service: restarts on crash and at boot; limited file access.
cat > /etc/systemd/system/clerk-node.service <<'UNIT'
[Unit]
Description=Clerk fetch node
After=network-online.target
Wants=network-online.target

[Service]
User=clerk
Group=clerk
EnvironmentFile=/etc/clerk-node.env
WorkingDirectory=/opt/clerk-node
ExecStart=/usr/bin/node /opt/clerk-node/dist/fetchnode.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/clerk
ProtectKernelTunables=true
ProtectControlGroups=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable clerk-node
systemctl restart clerk-node
sleep 20
journalctl -u clerk-node --no-pager -n 20 | grep -v NODE_TOKEN || true
