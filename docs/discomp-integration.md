# Clerk on discomp: request and design

**Priority: highest, from Harshil (2026-12-15).**

Clerk (clerk.discomp.cloud) turns reel and video links into transcripts inside Claude. Free users
share one GPU node. Users who want no monthly limit will run Clerk on their own machine through
discomp. Clerk is the first app on discomp that comes with its own app image: a user who comes
from Clerk gets the Clerk image; discomp itself is unchanged for everyone else.

## User flow (no hassle)

1. In Claude, a free user hits the monthly limit. The error says: "Run Clerk on your own computer,
   no limit: clerk.discomp.cloud/own". The Clerk account page has the same button.
2. **Connect discomp**: discomp's Google sign-in (same Google account), then "Allow Clerk to run
   jobs on your machines", then back to Clerk.
3. Only if the user has no machine: discomp's install command and browser approval. Clerk then
   shows "Your MacBook is online".
4. From then on the user pastes links in Claude as before. New videos run on their machine.
   If it is asleep or offline, Clerk falls back to the shared GPU (counts toward the free limit).

## How Clerk uses discomp

One discomp job per new video. No long-running service is needed.

1. Clerk's Worker checks the link, the user and the cache.
2. If the user linked discomp and a machine is online, Clerk calls the consumer API: run
   `clerk-job <url> [--lang xx] [--max-seconds N]` in the Clerk image on this user's fleet,
   timeout 10 min.
3. In the microVM: yt-dlp gets captions, else the audio, then faster-whisper on CPU. The job prints
   one JSON object on stdout: meta, language, segments.
4. Clerk reads stdout, caches the result for that user only, and returns it to Claude.

Security: the VM reaches the internet only, never the owner's LAN (C5). The machine sees only
its owner's links. Its results never enter Clerk's shared cache.

## What discomp needs (in order)

1. **Job API for a server-side client**: submit (image, argv, env, timeout), poll or webhook for
   the result, stdout, stderr and exit code. Clerk calls it from a Cloudflare Worker.
2. **App images**: a Clerk image with yt-dlp, ffmpeg, Python, faster-whisper and a Whisper model
   inside (small int8 for CPU), so no download happens per job. Clerk can provide the Dockerfile
   or rootfs recipe. Jobs need outbound HTTPS.
3. **"Sign in with discomp" (OAuth) for apps**, with a scope such as `jobs:run` on the user's own
   fleet, so the user never copies an API key. Until then, Clerk accepts a pasted API key.
4. **Fleet status**: is any machine of this user online now, and its name, so Clerk can choose
   before it submits.
5. **Deep link for onboarding**: `discomp.cloud/join?app=clerk&return=https://clerk.discomp.cloud/own`
   that returns to Clerk after the machine is approved.
6. Later: GPU access for jobs (not in Release 1, D5). Until then, speech-to-text runs on CPU.
   Videos with captions do not need it.

## What Clerk builds

- `/own` page, "Connect discomp" (API key first, OAuth when it exists), and machine status.
- Stored link per user (encrypted token, fleet ID).
- Routing: own machine first, shared GPU as fallback; per-user cache for own-machine results.
- `clerk-job` (one-shot version of the fetch node) and the image recipe.

## Test the private pilot

1. Build with `npm ci && npm run build`. Run `node --test image/job.test.mjs` on
   Linux with FFmpeg. The fixtures replace yt-dlp and the speech model. Run
   `npm run check && npm test` in cloud after you install its dependencies.
2. Build and publish with Cloud Build in project discomp, from the root:
   `gcloud builds submit --region=us-central1 --config image/cloudbuild.yaml
   --substitutions=_TAG=$(git rev-parse --short HEAD)
   --service-account=projects/discomp/serviceAccounts/clerk-build@discomp.iam.gserviceaccount.com
   --gcs-source-staging-dir=gs://discomp-clerk-build/source .`
   The build makes x86_64 and aarch64 images and pushes them to
   `us-central1-docker.pkg.dev/discomp/clerk/clerk-job`. Then `image/smoke.sh` runs the
   x86_64 image the way discomp does (argv on PATH, under `/usr/bin/timeout`) on a
   captioned video and two speech-only videos, and fails the build if one fails.
   The build account can only write to that repository, write logs and read the
   staging bucket. Rebuild when yt-dlp needs an update, because sites change often.
   discomp pulls without credentials, so the repository needs `allUsers` as reader
   before the pilot. Get the per-platform digests with
   `docker buildx imagetools inspect <image>:<tag>`.
   Current tested image (build of 7b7194a, 2026-12-16, smoke test passed):
   `DISCOMP_IMAGE=us-central1-docker.pkg.dev/discomp/clerk/clerk-job@x86_64=sha256:1f4e10e2b8dd440b7fccb2dad0c5b7cdc8dd88867294ac1a970de8429be5b14f,aarch64=sha256:74a1908faf4e60b3789bece405402e7061807468c83815f5286342c08f67b2a0`
   Both platforms: 13 gzip layers, about 800 MiB compressed, 1.6 GiB unpacked.
   The job exits 0 with one JSON line, 65 when the output is too large, 66 for no
   speech, 67 for a video over the plan limit, and 1 for any other failure.
3. Deploy the Discomp machine report, JSON routes and the join page first.
   Apply cloud/migrations/0004_private_fleet.sql to the pilot D1 database.
   Set DISCOMP_KEY_SECRET as a Worker secret with 32 random bytes in base64.
   Set DISCOMP_IMAGE to the repository and tested per-CPU manifest digests.
   The syntax is `registry/path@x86_64=sha256:<64 hex digits>,aarch64=sha256:<64 hex digits>`.
   Omit untested CPUs. Omit DISCOMP_IMAGE to disable the pilot.
4. On discomp.cloud/machines, press "Allow internet jobs" for an installed private
   Linux machine. /v1/fleet shows `internet_available: true` within about a minute.
   Mac machines cannot run internet jobs yet. Jobs download from the owner's own IP.
   discomp live since 0.1.8 (2026-12-16). On a machine upgraded into 0.1.8 the
   settings timer can stay off, so a consent change may need a manual sync there.
5. Open /own and connect a separate Discomp key for the same Google account.
   A key has general consumer access. OAuth for apps is pending. The Worker binds
   each encrypted key to the user, subject and fleet. Keep the secret until all
   accounts disconnect or you migrate the stored keys.
6. Check two users, an offline machine, a busy guard, a lost submit response and
   a repeated link. Disconnect and confirm that the link and private rows are gone.
   Revoke the key in Discomp. Disconnect does not cancel a running job.

The pilot requests two CPUs, 4 GiB of memory and 8 GiB of disk. It limits command
execution to 600 seconds. Queue time is separate. A caller can repeat the link to
resume a pending job. Discomp retains 32 KiB of stdout. The job refuses a larger
result. Keep the video length limit of the user's plan. Private jobs do not consume
a monthly transcript. A new job on the shared node uses the regular plan.
