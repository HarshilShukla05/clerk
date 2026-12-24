import { TRANSCRIPT_TOOLS } from "./transcript-tools";

// This exact script is hashed into the CSP by app.ts. Never interpolate share data here.
export const JS = String.raw`(() => {
"use strict";
${TRANSCRIPT_TOOLS}
const $ = id => document.getElementById(id);
const form = $("go"), input = $("link"), signin = $("signin"), result = $("result");
const shareLaunch = location.pathname === "/app/share";
const reopen = new URLSearchParams(location.search).get("copy") === "last";
const testUrl = location.origin + "/app?share-test=1";
if (shareLaunch && location.hash) {
  input.value = new URLSearchParams(location.hash.slice(1)).get("url") || input.value;
}
if (shareLaunch || location.search || location.hash) history.replaceState(null, "", "/app");

function status(message, kind = "") {
  const el = $("status");
  el.className = "status " + kind;
  el.textContent = message;
  if (kind === "busy") {
    const spinner = document.createElement("span");
    spinner.className = "spin";
    el.prepend(spinner);
  }
}

if (navigator.serviceWorker) {
  navigator.serviceWorker.register("/app/sw.js", { scope: "/app" }).catch(() => {
    $("installState").textContent = "Clerk couldn’t finish setup. Reconnect and reload this page.";
  });
  navigator.serviceWorker.addEventListener("message", e => {
    if (e.data?.t === "copy") copyPending();
  });
}

const android = /Android/i.test(navigator.userAgent);
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
$("android").hidden = !android;
$("iphone").hidden = !ios;
if (ios) {
  $("intro").textContent = "Sharing Reels requires the iPhone Shortcut.";
}

function setupInstall() {
  const install = $("install"), state = $("installState"), help = $("installHelp");
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (standalone) return;
  let deferred, installed = false;
  // A browser may never expose a prompt. Keep the manual path available on phones.
  install.hidden = !(android || ios);
  if (ios) {
    $("chromeMenu").hidden = true;
    $("safariMenu").hidden = $("shortcutNote").hidden = false;
    $("confirmStep").textContent = "Tap Add";
  } else if (!android) {
    install.querySelector("span").textContent = "Install Clerk";
  }
  function markInstalled() {
    installed = true;
    deferred = null;
    install.hidden = true;
    help.close();
  }
  window.addEventListener("appinstalled", () => {
    markInstalled();
    state.textContent = "Clerk added. Sign in once to start sharing.";
    if (signin.hidden) state.textContent = "Clerk added. Share a video to try it.";
  });
  if (navigator.getInstalledRelatedApps) {
    navigator.getInstalledRelatedApps().then(apps => {
      if (apps.some(a => a.platform === "webapp")) markInstalled();
    }).catch(() => {});
  }

  window.addEventListener("beforeinstallprompt", event => {
    if (installed) return;
    event.preventDefault();
    deferred = event;
    state.textContent = "";
    install.hidden = $("promptNow").hidden = false;
  });
  install.onclick = $("promptNow").onclick = async () => {
    if (!deferred) {
      help.showModal();
      return;
    }
    // The event is single-use. Call prompt synchronously during the user's tap.
    const current = deferred;
    deferred = null;
    install.disabled = true;
    $("promptNow").hidden = true;
    help.close();
    try {
      await current.prompt();
      const { outcome } = await current.userChoice;
      if (installed) return; // appinstalled can arrive before userChoice.
      if (outcome === "accepted") {
        install.hidden = true;
        state.textContent = "Installing Clerk…";
      } else if (!android && !ios && !deferred) install.hidden = true;
    } catch {
      if (installed) return;
      if (android || ios) help.showModal();
      else {
        install.hidden = true;
        state.textContent = "Open the browser menu to install Clerk.";
      }
    } finally {
      install.disabled = false;
    }
  };
}

if (android) {
  // The outgoing share promise cannot tell us which app was selected.
  // Confirm success only inside the receiving Clerk window.
  if (navigator.share) {
    $("test").hidden = $("testHint").hidden = false;
    $("test").onclick = async () => {
      try {
        await navigator.share({ text: testUrl });
      } catch (e) {
        if (e.name === "AbortError") return;
        $("testHint").textContent = "Try Share from a Chrome tab and expand the full app list.";
        $("help").open = true;
      }
    };
  }
}
const hasText = item => typeof item?.text === "string" && item.text.trim().length > 0;
const key = "clerk.history";
function recent() {
  if (!signin.hidden) return [];
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(stored)) throw new Error("Invalid history");
    return stored.filter(hasText).slice(0, 20);
  } catch {
    $("historyState").textContent = "Saved transcripts could not be read on this browser.";
    return [];
  }
}
function renderRecent() {
  const items = recent();
  $("histbox").hidden = !items.length;
  $("hist").replaceChildren();
  const query = $("historySearch").value;
  const visible = items.filter(item => !query.trim() || matches(
    [item.title, item.url, item.text].filter(Boolean).join("\n"), query).length);
  $("historyEmpty").hidden = visible.length > 0;
  for (const item of visible) {
    const row = document.createElement("li"), title = document.createElement("span");
    title.textContent = item.title || item.url;
    const actions = document.createElement("div");
    actions.className = "row history-actions";
    const open = document.createElement("button");
    open.className = "btn ghost";
    open.textContent = "Open";
    open.onclick = () => {
      pending = null;
      show(item);
      $("rt").focus();
      status("Opened saved transcript. Your monthly limit hasn’t changed.");
    };
    const button = document.createElement("button");
    button.className = "btn ghost";
    button.textContent = "Copy";
    button.onclick = () => copy(item, button);
    const remove = document.createElement("button");
    remove.className = "btn ghost";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove " + (item.title || "transcript") + " from recent transcripts");
    remove.onclick = () => {
      try {
        localStorage.setItem(key, JSON.stringify(recent().filter(x => x.url !== item.url)));
        $("historyState").textContent = "Removed from this browser’s recent transcripts.";
        renderRecent();
      } catch {
        $("historyState").textContent = "Clerk could not remove the saved transcript. Browser storage is unavailable.";
      }
    };
    actions.append(open, button, remove);
    row.append(title, actions);
    $("hist").append(row);
  }
}
function save(item) {
  const { url, title, text, segments, uploader, platform, language, source } = item;
  const items = recent().filter(x => x.url !== url);
  items.unshift({ url, title, text, segments, uploader, platform, language, source, at: Date.now() });
  try { localStorage.setItem(key, JSON.stringify(items.slice(0, 20))); }
  catch {
    $("historyState").textContent = "Transcript ready, but it could not be saved on this browser. Copy or download it now.";
    return;
  }
  $("historyState").textContent = "Saved on this browser. Reopen it below without using another transcript.";
  renderRecent();
}
$("historySearch").oninput = renderRecent;
window.addEventListener("storage", e => { if (e.key === key) renderRecent(); });

function highlight(el, text, query) {
  el.replaceChildren();
  let offset = 0;
  for (const hit of matches(text, query)) {
    el.append(document.createTextNode(text.slice(offset, hit.index)));
    const mark = document.createElement("mark");
    mark.textContent = hit[0];
    el.append(mark);
    offset = hit.index + hit[0].length;
  }
  el.append(document.createTextNode(text.slice(offset)));
}
function searchResult(item) {
  const query = $("transcriptSearch").value;
  const searching = !!query.trim();
  $("rx").hidden = searching;
  $("passages").hidden = !searching;
  $("passages").replaceChildren();
  if (!searching) { $("searchState").textContent = ""; return; }
  const found = passages(item, query);
  $("searchState").textContent = found.length ? found.length + " matching passage" +
    (found.length === 1 ? "" : "s") + (found.length > 50 ? ". Showing the first 50." : ".") : "No matching passages.";
  for (const hit of found.slice(0, 50)) {
    const row = document.createElement("li");
    if (hit.start !== undefined) {
      const time = document.createElement("span");
      time.className = "passage-time";
      time.textContent = passageTime(hit.start);
      row.append(time);
      const href = sourceLink(item.url, hit.start);
      if (href) {
        const link = document.createElement("a");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Open source";
        link.setAttribute("aria-label", "Open source for passage at " + passageTime(hit.start));
        row.append(" · ", link);
      }
    }
    const words = document.createElement("p");
    highlight(words, hit.text, query);
    row.append(words);
    $("passages").append(row);
  }
}
function download(item) {
  try {
    const file = exportTranscript(item, $("exportFormat").value);
    const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    status(e.message || "The download could not start. Copy the transcript instead.", "err");
  }
}

let pending, copying = false;
function show(item) {
  $("guide").hidden = true;
  result.hidden = false;
  $("rt").textContent = item.title || item.url;
  $("rm").textContent = [item.uploader, item.platform, item.cached ? "cached" : ""].filter(Boolean).join(" · ");
  $("rx").textContent = item.text;
  $("copy").onclick = () => copy(item, $("copy"));
  const source = sourceLink(item.url);
  $("sourceLink").hidden = !source;
  if (source) $("sourceLink").href = source;
  else $("sourceLink").removeAttribute("href");
  $("transcriptSearch").value = "";
  $("transcriptSearch").oninput = () => searchResult(item);
  searchResult(item);
  const timed = timedSegments(item).length > 0;
  $("timingNote").textContent = timed ? "YouTube source links open at the passage time. Other sites open the original video." :
    "Timestamps are unavailable for this saved result. TXT and Markdown are available.";
  for (const option of $("exportFormat").options) option.disabled = !timed && ["srt", "vtt"].includes(option.value);
  if (!timed && ["srt", "vtt"].includes($("exportFormat").value)) $("exportFormat").value = "txt";
  $("download").onclick = () => download(item);
}
async function copy(item, button) {
  if (!hasText(item)) return false;
  try {
    await navigator.clipboard.writeText(item.text);
    button.textContent = "Copied";
    button.classList.add("done");
    setTimeout(() => { button.textContent = "Copy"; button.classList.remove("done"); }, 1600);
    status("Copied to your clipboard. Paste it anywhere.", "ok");
    return true;
  } catch {
    if (button !== $("copy")) show(item);
    status("Select the transcript and copy it manually. Clipboard access is blocked.", "err");
    return false;
  }
}
async function copyPending() {
  if (!pending || copying || document.hidden) return;
  copying = true;
  const item = pending;
  pending = null;
  const ok = await copy(item, $("copy"));
  copying = false;
  if (!ok) status("Transcript ready. Tap Copy.");
}
document.addEventListener("visibilitychange", copyPending);
window.addEventListener("focus", copyPending);

async function notify(title, body) {
  if (window.Notification?.permission !== "granted" || !navigator.serviceWorker) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title, { body, tag: "clerk", icon: "/app/icon-192.png" });
  } catch {}
}
if (window.Notification?.permission === "default" && navigator.serviceWorker) {
  $("notif").hidden = false;
  $("notif").onclick = async () => {
    $("notif").hidden = (await Notification.requestPermission()) !== "default";
  };
}

async function run() {
  const text = input.value.trim();
  if (input.disabled || !text) return;
  if (!signin.hidden) {
    status("Sign in first. We’ll keep your link here.");
    return;
  }
  input.disabled = $("submit").disabled = $("paste").disabled = true;
  pending = null;
  result.hidden = true;
  status("Getting the transcript…", "busy");
  try {
    const res = await fetch("/api/transcript", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Clerk-App": "1" },
      body: JSON.stringify({ text, include_segments: true })
    });
    const item = await res.json().catch(() => ({ message: "Clerk lost the connection. Try again." }));
    if (!item.ok || !hasText(item)) {
      if (item.code === "NOT_SIGNED_IN") {
        signin.hidden = false;
        form.hidden = true;
        renderRecent();
      }
      const message = item.ok ? "No words found. Your monthly limit hasn’t changed." :
        item.message || "Clerk couldn’t get this video. Try again.";
      status(message, "err");
      if (document.hidden) notify("Clerk couldn’t get this video", message);
      return;
    }
    save(item);
    input.value = "";
    $("guide").hidden = true;
    show(item);
    pending = item;
    if (document.hidden) {
      status("Transcript ready. Tap Copy.");
      notify("Transcript ready", "Tap to copy " + (item.title || item.url));
    } else await copyPending();
  } catch {
    status("Connection interrupted. Check your internet and try again.", "err");
  } finally {
    input.disabled = $("submit").disabled = $("paste").disabled = false;
  }
}
form.onsubmit = e => { e.preventDefault(); run(); };
if (navigator.clipboard?.readText) {
  $("paste").hidden = false;
  $("paste").onclick = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return status("Copy a video link first.", "err");
      input.value = text.replace(/\s+/g, " ");
      status(signin.hidden ? "Check the link, then tap Get transcript." : "Sign in first, then tap Get transcript.");
    } catch {
      input.focus();
      status("Touch and hold the link field, then choose Paste.", "err");
    }
  };
}

// Keep a draft only for an explicit sign-in, for this tab and for ten minutes.
// A redirect back from Google never spends a transcript by itself.
const draft = "clerk.signin-link";
$("login").onclick = () => {
  try {
    sessionStorage.setItem(draft, JSON.stringify({ value: input.value.slice(0, 4000), at: Date.now() }));
  } catch {}
};
renderRecent();
if (shareLaunch) {
  if (input.value === testUrl) {
    input.value = "";
    status("Sharing works. Choose Clerk when you share a Reel link.", "ok");
  } else if (!input.value) {
    status("No link came through. In Instagram, choose Share to… or Copy link.", "err");
  } else if (form.hasAttribute("data-review")) {
    status(signin.hidden ? "Check this link, then tap Get transcript." : "Sign in first, then tap Get transcript.");
  } else run();
} else if (reopen) {
  const item = recent()[0];
  if (item) { show(item); pending = item; copyPending(); }
} else if (signin.hidden && !input.value) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draft));
    sessionStorage.removeItem(draft);
    if (saved?.value && Date.now() - saved.at < 600000) {
      input.value = saved.value;
      status("Link ready. Select Get transcript to start.");
    }
  } catch {}
}
// Keep the shared link, returning sign-in or notification ahead of onboarding.
if (shareLaunch || reopen || input.value) $("guide").hidden = true;
else setupInstall();
})();`;
