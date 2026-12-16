#!/usr/bin/env bash
# Runs the published image the way discomp does: argv[0] on PATH, under
# GNU timeout, 2 vCPU and 4 GiB. Fails if any case differs from what we expect.
set -euo pipefail
image="$1"
docker pull -q --platform linux/amd64 "$image" >/dev/null
docker run --rm --platform linux/amd64 --entrypoint /usr/bin/timeout "$image" --version | head -1
size=$(docker image inspect "$image" --format '{{.Size}}')
echo "image size: $((size / 1048576)) MiB"
pass=0
fail=0
# check NAME URL EXPECTED_EXIT SOURCE_REGEX
check() {
  local name="$1" url="$2" want_status="$3" want_source="$4"
  local start out status secs got=""
  start=$(date +%s)
  set +e
  out=$(docker run --rm --platform linux/amd64 --cpus 2 --memory 4g \
    --entrypoint /usr/bin/timeout "$image" 600 clerk-job "$url" --max-seconds 600 2>/tmp/err)
  status=$?
  set -e
  secs=$(($(date +%s) - start))
  if [ "$status" = 0 ]; then
    got=$(printf '%s' "$out" | docker run --rm -i --entrypoint node "$image" -e \
      'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const v=JSON.parse(d);const w=v.segments.map(s=>s.text).join(" ");console.log(v.source,v.segments.length+" segments",JSON.stringify(w.slice(0,60)))})' || true)
  fi
  if [ "$status" = "$want_status" ] && { [ "$status" != 0 ] || [[ "${got%% *}" =~ ^($want_source)$ ]]; }; then
    echo "PASS $name ${secs}s exit=$status $got $(tail -1 /tmp/err)"
    pass=$((pass + 1))
  else
    echo "FAIL $name ${secs}s exit=$status (want $want_status $want_source) got='$got'"
    tail -3 /tmp/err
    fail=$((fail + 1))
  fi
}
check captions "https://www.youtube.com/watch?v=jNQXAC9IVRw" 0 "captions|auto-captions"
check whisper "${SMOKE_WHISPER_URL:-https://www.youtube.com/shorts/BGQWPY4IigY}" 0 whisper
check no_speech "https://streamable.com/moo" 66 ""
echo "passed $pass, failed $fail"
[ "$fail" = 0 ]
