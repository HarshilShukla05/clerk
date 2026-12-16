# Clerk fetch node on Google Cloud (branch feat/gcp-node)

Test setup for architecture v2 (docs/architecture-v2.md, section 7). It does not connect to the
live service.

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
