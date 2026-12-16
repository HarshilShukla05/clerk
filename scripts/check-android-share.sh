#!/usr/bin/env bash
# Read-only check for a phone already connected to adb. No installer or share is launched.
set -euo pipefail

if ! command -v adb >/dev/null; then
  echo "Android Platform Tools (adb) are required for this device check." >&2
  exit 2
fi

adb get-state >/dev/null
packages=$(adb shell pm list packages --user current org.chromium.webapk | tr -d '\r')
found=0
plain=0
while IFS= read -r entry; do
  package=${entry#package:}
  [[ "$package" =~ ^org\.chromium\.webapk\.[a-zA-Z0-9_.]+$ ]] || continue
  # Match the installed WebAPK by the host in its VIEW filter, not its localized label.
  info=$(adb shell dumpsys package "$package")
  if ! grep -Fq '"clerk.discomp.cloud"' <<<"$info"; then continue; fi
  found=1
  echo "Found Clerk WebAPK $package"
  for type in text/plain text/uri-list text/html; do
    handlers=$(adb shell cmd package query-activities --components --user current \
      -a android.intent.action.SEND -c android.intent.category.DEFAULT -t "$type" -p "$package")
    if grep -Fq "$package/" <<<"$handlers"; then
      echo "Registered for $type"
      if [[ "$type" == text/plain ]]; then plain=1; fi
    else
      echo "Missing registration for $type"
    fi
  done
done <<<"$packages"

if (( !found )); then
  echo "No Chrome WebAPK for clerk.discomp.cloud found in the current profile. Check Settings → Apps." >&2
  exit 1
fi
if (( !plain )); then
  echo "Android cannot resolve a plain text share to this install." >&2
  exit 1
fi
echo "Plain text resolves to Clerk. Verify the full chooser in Chrome and Instagram separately."
