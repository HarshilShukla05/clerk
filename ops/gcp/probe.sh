#!/usr/bin/env bash
# Clerk GCP node probe: run Clerk's download + Whisper steps on a list of videos from this
# machine's IP and record what works. Writes JSON lines to $OUT. No Clerk service involved.
set -u
OUT=${OUT:-/var/tmp/probe.jsonl}
EXTRACTORS="instagram.*,youtube.*,tiktok.*,twitter.*,facebook.*,vimeo.*,reddit.*,linkedin.*,snapchat.*,pinterest.*,twitch.*,dailymotion.*,soundcloud.*,apple:podcasts,loom.*,rumble.*,bilibili.*,ted.*,streamable.*,kick:.*,bluesky.*"
Y="yt-dlp --ignore-config --no-warnings --no-playlist --use-extractors $EXTRACTORS"
W=/opt/whisper/bin/python
: > "$OUT"
while read -r name url; do
  [ -z "$name" ] && continue
  d=$(mktemp -d); t0=$(date +%s.%N)
  info_ok=0; subs=""; audio_ok=0; audio_s=0; stt_s=0; words=0; err=""
  if timeout 120 $Y -J "$url" > "$d/info.json" 2> "$d/err"; then
    info_ok=1
    dur=$(python3 -c "import json;print(json.load(open('$d/info.json')).get('duration') or 0)")
    subs=$(python3 -c "import json;j=json.load(open('$d/info.json'));print(','.join(list(j.get('subtitles',{}))[:3]+[k for k in j.get('automatic_captions',{}) if k.endswith('-orig')][:2]))")
    a0=$(date +%s.%N)
    if timeout 180 $Y --load-info-json "$d/info.json" -f "bestaudio/best" --max-filesize 600M -o "$d/src.%(ext)s" 2>> "$d/err"; then
      src=$(ls "$d"/src.* 2>/dev/null | grep -v '\.part$' | head -1)
      if [ -n "$src" ] && ffmpeg -y -loglevel error -i "$src" -vn -ac 1 -ar 16000 -b:a 32k -t 601 "$d/a.mp3"; then
        audio_ok=1; audio_s=$(python3 -c "print(round($(date +%s.%N)-$a0,1))")
        s0=$(date +%s.%N)
        words=$($W /opt/clerk/local_whisper.py "$d/a.mp3" "${WHISPER_MODEL:-small}" "" 2>/dev/null | python3 -c "import sys,json;j=json.load(sys.stdin);print(sum(len(s['text'].split()) for s in j['segments']))" 2>/dev/null || echo -1)
        stt_s=$(python3 -c "print(round($(date +%s.%N)-$s0,1))")
      fi
    fi
  else
    dur=0
  fi
  err=$(grep -E "ERROR|WARNING: \[" "$d/err" 2>/dev/null | tail -1 | cut -c1-200 | sed 's/"/\x27/g')
  total=$(python3 -c "print(round($(date +%s.%N)-$t0,1))")
  printf '{"name":"%s","info_ok":%s,"duration":%s,"subs":"%s","audio_ok":%s,"audio_s":%s,"stt_s":%s,"words":%s,"total_s":%s,"err":"%s"}\n' \
    "$name" "$info_ok" "${dur:-0}" "$subs" "$audio_ok" "$audio_s" "$stt_s" "${words:-0}" "$total" "$err" >> "$OUT"
  rm -rf "$d"
done < "${1:-/opt/clerk/probe-urls.txt}"
