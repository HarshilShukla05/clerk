# Clerk fetch node on Google Cloud (branch feat/gcp-node)

One always-on fetch node for Free and Pro (architecture v2, docs/architecture-v2.md, section 7).
trinity stays connected as a second node and as the home-IP fallback.

| Resource | Value |
|---|---|
| Project | `discomp` |
| VM | `clerk-node-1`, `us-central1-a`, `e2-medium`, Ubuntu 24.04 |
| Service account | `clerk-node@discomp.iam.gserviceaccount.com`: no project roles; `storage.objectAdmin` on the bucket only |
| Bucket | `gs://discomp-clerk-node` (`probe/` inputs, `results/` outputs) |

Why us-central1: a VM in India gets an Indian IP, and TikTok refuses Indian IPs. The VM's location
does not change user latency, because the Cloudflare Worker is in front of it.

## Probe

`startup-probe.sh` installs ffmpeg, yt-dlp (with uv) and faster-whisper, then runs `probe.sh` on
`probe-urls.txt` with the same yt-dlp options as the fetch node, and uploads JSON lines to
`gs://discomp-clerk-node/results/`. Rerun: `sudo google_metadata_script_runner startup` on the VM,
or reset the VM.

## Node (production)

`startup-node.sh` runs at every boot and installs the fetch node as the `clerk-node` systemd service
(user `clerk`, read-only system, restarts on crash). The node token is read from Secret Manager
(`clerk-node-token`, readable only by `clerk-node@discomp`), never from metadata.

| Metadata | Value |
|---|---|
| `clerk-bucket` | `discomp-clerk-node` |
| `clerk-rev` | code package `gs://discomp-clerk-node/node/clerk-node-<rev>.tgz` |
| `clerk-url` | `https://clerk.discomp.cloud` |
| `clerk-node-id` | `gcp-1` |

Speech-to-text order on the VM: Workers AI through `POST /node/stt` (fast, free daily allowance),
then CPU Whisper `small` (slow; the no-filter music retry is off on CPU).

Release a new node version:

```bash
npm run build
tar -czf /tmp/clerk-node-$REV.tgz dist package.json package-lock.json scripts/whisper_worker.py scripts/local_whisper.py
gcloud storage cp /tmp/clerk-node-$REV.tgz gs://discomp-clerk-node/node/
gcloud compute instances add-metadata clerk-node-1 --zone us-central1-a --metadata clerk-rev=$REV
gcloud compute instances reset clerk-node-1 --zone us-central1-a   # or rerun the startup script
```

Measured from the VM (2026-12-16): all 8 test sites download in 1–7 s (Instagram, YouTube incl.
Shorts, X, LinkedIn, TikTok, Streamable); CPU Whisper `small` runs at about real time, so it is the
fallback only.
