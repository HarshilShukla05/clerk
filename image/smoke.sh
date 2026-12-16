#!/usr/bin/env bash
# Runs the published image the way discomp does: argv[0] on PATH, under
# GNU timeout, no network-side help. Fails if a captions or Whisper job fails.
set -euo pipefail
image="$1"
docker pull -q --platform linux/amd64 "$image" >/dev/null
docker run --rm --platform linux/amd64 --entrypoint /usr/bin/timeout "$image" --version | head -1
size=$(docker image inspect "$image" --format '{{.Size}}')
echo "image size: $((size / 1048576)) MiB"
pass=0
fail=0
check() {
  local name="$1" url="$2" want="$3"
  local start out status
  start=$(date +%s)
  set +e
  out=$(docker run --rm --platform linux/amd64 --network bridge --cpus 2 --memory 4g \
    --entrypoint /usr/bin/timeout "$image" 600 clerk-job "$url" --max-seconds 600 2>/tmp/err)
  status=$?
  set -e
  local secs=$(( $(date +%s) - start ))
  local got
  got=$(printf '%s' "$out" | docker run --rm -i --entrypoint node "$image" -e \
    'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const v=JSON.parse(d);const w=v.segments.map(s=>s.text).join(" ");console.log(v.source,v.segments.length+" segments",JSON.stringify(w.slice(0,60)))})' 2>/dev/null || true)
  if [ "$status" = 0 ] && [[ "${got%% *}" =~ ^($want)$ ]]; then
    echo "PASS $name ${secs}s $got"; pass=$((pass + 1))
  else
    echo "FAIL $name ${secs}s status=$status got='$got'"; tail -3 /tmp/err; fail=$((fail + 1))
  fi
}
check youtube_captions "https://www.youtube.com/watch?v=jNQXAC9IVRw" "captions|auto-captions"
check x_video "https://twitter.com/MunTheShinobi/status/1600009574919962625" whisper
check streamable "https://streamable.com/moo" whisper
echo "passed $pass, failed $fail"
[ "$fail" = 0 ]
