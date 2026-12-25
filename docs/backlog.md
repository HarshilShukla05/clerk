# Clerk launch backlog

Track status in [GitHub Issues](https://github.com/HarshilShukla05/clerk/issues). The older numbers refer to the original session.

| Priority | GitHub issue | Session | Evidence needed before closing |
| --- | --- | --- | --- |
| First | [#5 · Android sharing](https://github.com/HarshilShukla05/clerk/issues/5) | New | Confirm Android registration and a complete Instagram Reel share on a phone. |
| High | [#7 · Empty transcripts and quota](https://github.com/HarshilShukla05/clerk/issues/7) | 23 | Review historical charges, reconcile affected accounts, remove blank rows and verify a retry. |
| High | [#6 · Music](https://github.com/HarshilShukla05/clerk/issues/6) | 22 | Update trinity and listen to the affected Short, ordinary speech, Hindi speech and instrumental controls alongside the transcripts. |
| High | [#8 · Interrupted jobs](https://github.com/HarshilShukla05/clerk/issues/8) | 24 | Compare timestamps with Worker logs. Test a deployment during an active job. The cause of the reported Hindi failure remains unknown. |
| High | [#9 · Clipboard and sign-in](https://github.com/HarshilShukla05/clerk/issues/9) | 25 | Try signed-out and signed-in shares and verify the iPhone Shortcut with a temporary account. Revoke the key and verify a 401. |
| Before promotion | [#10 · Monitoring](https://github.com/HarshilShukla05/clerk/issues/10) | 26 | Check daily failures, verify alert delivery and avoid duplicate tickets for a repeated pattern. |

## Android release check

1. Use an Android phone with Chrome and Instagram in the same profile. Record the OS, Chrome and Instagram versions. Try an existing install first. Test a new install separately.
2. After the update, open [Clerk in Chrome](https://clerk.discomp.cloud/app) and tap **Add to Home Screen**. Check that Chrome opens its install prompt when available. Otherwise follow the illustrated steps in Chrome’s menu. Choose **Install**. A shortcut alone cannot handle shares. Check **Settings → Apps → Clerk**, launch the installed app and sign in. The install button should be gone.
3. Open **Can’t find Clerk in Instagram?** and tap **Test sharing**. Expand the full Android app list and select Clerk. Look for “Sharing works” in the receiving window. Check that quota and clipboard stay unchanged. Dismissing the picker must never report success.
4. Share a URL from Chrome’s own menu. On a public Instagram Reel, tap the share arrow, then **Share to…** or **More**. Expand the Android chooser. Record whether Clerk appears at each step. Instagram controls its suggestions. Clerk accepts links, including those sent with text. It cannot transcribe a raw media file.
5. Choose Clerk for a spoken Reel. Verify one successful request, one quota increment and the correct text on the clipboard. Repeat with Clerk already running. Reload the result and verify the request never repeats.
6. If the app is missing, check registration on a test device with Android Platform Tools and authorized USB debugging using `scripts/check-android-share.sh`. This read-only check looks for Chrome’s WebAPK and queries Android’s resolver. A legacy install may resolve only plain text. Chrome can take time to refresh an installed package. Preserve the old result before trying a fresh install.
7. If Chrome lists Clerk and Instagram does not, capture which menu Instagram opened and the kind of item being shared. Keep the report free of personal links or account details. Until direct sharing works, **Copy link → Clerk → Paste → Get transcript** remains available.

Chrome documents [WebAPK installation](https://web.dev/learn/pwa/installation) and [share targets](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target). Chromium’s [WebAPK manifest template](https://github.com/chromium/chromium/blob/main/chrome/android/webapk/shell_apk/AndroidManifest.xml) shows the Android SEND filters. A Chromium desktop installability check cannot confirm the Android resolver or the Instagram chooser.

## Release and data checks

- **Before deploying** establish a D1 recovery point and run the read-only [review query](../cloud/ops/review-empty-transcripts.sql) in a private console. A later successful retry can replace an old empty body. Compare candidate charges with the usage period and retained request logs. The logs expire after 30 days. Keep account details out of issues.
- **After deploying** run the [cleanup](../cloud/ops/cleanup-empty-transcripts.sql) once the affected entries have been reviewed. It checks the body again before deleting blank cache data. It leaves request logs and balances alone. Review historical quota corrections separately. Test an empty retry and then a successful retry.
- **During the rollout** check the pending count, worker logs and trinity connectivity. Cloudflare [defers Durable Object code updates by default](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/). The dispatcher can still lose in-memory work on a forced reset. One retry can repeat fetch work if the original result was lost. Accounting happens after dispatch. Reconnect handling cannot recover a terminated client request.
- **Daily** review the site and error table in `/admin`. It uses up to 5,000 requests from the past week. Check existing issues before opening one for a new pattern. Include platform, error code, counts and time window. The dashboard warns when the configured node is missing or at least three service failures represent 25% or more of eligible requests in 15 minutes. It excludes content and user refusals from that rate. The [GitHub Issues monitor](../cloud/ops/monitoring.md) requires separate activation and a delivery check.
