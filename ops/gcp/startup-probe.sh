#!/usr/bin/env bash
# VM startup script (test only): install Clerk's fetch tools, run the probe, upload results.
exec > /var/log/clerk-probe.log 2>&1
set -x
B=$(curl -s -H "Metadata-Flavor: Google" "http://metadata.google.internal/computeMetadata/v1/instance/attributes/clerk-bucket")
if [ ! -x /opt/whisper/bin/python ]; then
  apt-get update -y && DEBIAN_FRONTEND=noninteractive apt-get install -y ffmpeg python3-venv curl ca-certificates
  curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin INSTALLER_NO_MODIFY_PATH=1 sh
  UV_TOOL_BIN_DIR=/usr/local/bin uv tool install yt-dlp
  python3 -m venv /opt/whisper && /opt/whisper/bin/pip install faster-whisper "av<16"
fi
UV_TOOL_BIN_DIR=/usr/local/bin uv tool upgrade yt-dlp || true
# PyAV 16 breaks faster-whisper; the live node pins av<16 too.
/opt/whisper/bin/pip install -q "av<16"
mkdir -p /opt/clerk && cd /opt/clerk
for f in probe.sh probe-urls.txt local_whisper.py; do gcloud storage cp "gs://$B/probe/$f" . ; done
chmod +x probe.sh
yt-dlp --version > /var/tmp/versions.txt; ffmpeg -version | head -1 >> /var/tmp/versions.txt; nproc >> /var/tmp/versions.txt
curl -s https://ipinfo.io/json | python3 -c "import sys,json;j=json.load(sys.stdin);print('egress', j.get('ip'), j.get('city'), j.get('country'), j.get('org'))" >> /var/tmp/versions.txt
/opt/whisper/bin/python -c "import faster_whisper,sys;print('faster-whisper',faster_whisper.__version__)" >> /var/tmp/versions.txt 2>&1
WHISPER_MODEL=small OUT=/var/tmp/probe.jsonl ./probe.sh /opt/clerk/probe-urls.txt
gcloud storage cp /var/tmp/probe.jsonl /var/tmp/versions.txt /var/log/clerk-probe.log "gs://$B/results/"
