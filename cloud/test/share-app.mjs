// Run against wrangler.test.jsonc + fake-google.mjs only. The real Worker,
// D1 and dispatcher run locally. A deterministic fetch node replaces the GPU.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { chromium, devices } from "playwright";

const base = "http://127.0.0.1:8787";
const run = crypto.randomUUID().slice(0, 10);
const reel = "https://www.instagram.com/reel/" + run + "/";
const short = "https://www.youtube.com/shorts/" + run + "x";
const silence = reel.replace(run, run + "silent");
const words = "नमस्ते • A test transcript";
const jobs = [];
async function connect() {
  const socket = new WebSocket("ws://127.0.0.1:8787/node/connect?id=share-test", {
    headers: { Authorization: "Bearer local-node-token-abcdef" },
  });
  await once(socket, "open");
  socket.onmessage = respond;
  socket.send(JSON.stringify({ t: "hello", version: "test", capacity: 1 }));
  return socket;
}
async function respond(e) {
  const { t, job } = JSON.parse(e.data);
  if (t !== "job") return;
  jobs.push(job.url);
  if (jobs.length === 1) {
    // The node retains its first result across a real socket disconnect.
    node.close();
    await new Promise(resolve => setTimeout(resolve, 650));
    node = await connect();
  }
  const youtube = job.url === short;
  const meta = { url: job.url, id: run, title: youtube ? "Test Short" : "Test Reel", platform: youtube ? "YouTube" : "Instagram", duration: 8 };
  const stt = { language: "hi", segments: job.url === silence ? [{ start: 0, end: 8, text: "  " }] :
    [{ start: 0, end: 2.25, text: "नमस्ते •" }, { start: 3.125, end: 8, text: "A test transcript" }] };
  setTimeout(() => node.send(JSON.stringify({ t: "done", id: job.id, result: { meta, stt } })), 200);
}
let node = await connect();

const context = await chromium.launchPersistentContext("", {
  ...devices["Pixel 7"], executablePath: process.env.CHROMIUM_PATH, deviceScaleFactor: 1,
});
try {
  const page = context.pages()[0];
  page.setDefaultTimeout(7000);
  const errors = [];
  let requests = 0;
  page.on("pageerror", err => errors.push(err.message));
  page.on("console", msg => { if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text()); });
  page.on("request", r => { if (r.url() === base + "/api/transcript") requests++; });
  await page.route(base + "/login?next=app", async route => {
    const response = await route.fetch({ maxRedirects: 0 });
    const url = new URL(response.headers().location);
    assert.equal(url.origin, "http://127.0.0.1:8899");
    url.searchParams.set("login_hint", run);
    return route.fulfill({ response, headers: { ...response.headers(), location: url.href } });
  });
  await page.addInitScript(() => {
    // Drive prompt timing deterministically. The manifest and receiving form are real.
    window.addEventListener("beforeinstallprompt", event => {
      if (event.isTrusted) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    });
    Object.defineProperty(navigator, "share", { value: async data => { window.sent = data; } });
  });
  const status = text => page.locator("#status").filter({ hasText: text }).waitFor();
  const submitShare = async fields => {
    await Promise.all([
      page.waitForEvent("load"),
      page.evaluate(fields => {
        const form = document.createElement("form");
        form.method = "POST";
        form.enctype = "multipart/form-data";
        form.action = "/app/share";
        for (const [name, value] of Object.entries(fields)) {
          const input = document.createElement("input");
          Object.assign(input, { type: "hidden", name, value });
          form.append(input);
        }
        document.body.append(form);
        form.submit();
      }, fields),
    ]);
  };

  const response = await page.goto(base + "/app");
  assert.match(response.headers()["content-security-policy"], /script-src 'sha256-[^']+' https:\/\/static.cloudflareinsights.com/);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.enable");
  const manifest = await cdp.send("Page.getAppManifest");
  assert.deepEqual(manifest.errors, []);
  assert.equal(manifest.manifest.shareTarget.action, base + "/app/share");
  const target = JSON.parse(manifest.data).share_target;
  assert.equal(target.method, "POST");
  assert.equal(target.enctype, "multipart/form-data");
  assert.deepEqual(target.params.files[0].accept, ["text/plain", "text/uri-list", "text/html"]);
  assert.deepEqual((await cdp.send("Page.getInstallabilityErrors")).installabilityErrors, []);
  const offerInstall = outcome => page.evaluate(outcome => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => {
      window.prompted = (window.prompted || 0) + 1;
      if (outcome === "error") throw new Error("Prompt unavailable");
    };
    event.userChoice = Promise.resolve({ outcome });
    return !window.dispatchEvent(event);
  }, outcome);
  assert.equal(await page.innerText("#install"), "Add to Home Screen");
  await page.click("#install");
  assert(await page.isVisible("#chromeMenu"));
  assert(await page.isHidden("#safariMenu"));
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert(await page.locator("#installHelp").evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await page.setViewportSize({ width: 390, height: 820 });
  assert(await offerInstall("dismissed"));
  await page.click("#promptNow");
  assert(await page.isHidden("#installHelp"));
  await page.click("#install");
  assert(await page.isVisible("#chromeMenu"));
  assert.equal(await page.evaluate(() => window.prompted), 1);
  await page.keyboard.press("Escape");
  assert(await offerInstall("error"));
  await page.click("#install");
  assert(await page.isVisible("#chromeMenu"));
  await page.click("#installHelp .close");
  assert(await offerInstall("accepted"));
  await page.click("#install");
  assert.equal(await page.evaluate(() => window.prompted), 3);
  assert(await page.isHidden("#install"));
  assert(await page.isHidden("#iphone"));
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  assert.match(await page.innerText("#installState"), /Clerk added/);
  assert.equal(await offerInstall("accepted"), false);
  assert(await page.isHidden("#install"));
  console.log("ok - manifest, service worker, CSP, widths, late, dismissed, failed and accepted prompts");

  await page.click("#help summary");
  await page.click("#test");
  const sent = await page.evaluate(() => window.sent);
  assert.deepEqual(sent, { text: base + "/app?share-test=1" });
  assert.equal(await page.locator("#status").textContent(), "");
  await submitShare(sent);
  await status("Sharing works");
  assert.equal(page.url(), base + "/app");
  await submitShare({ title: "A Reel without a link" });
  await status("No link came through");
  assert(await page.isVisible("#android"));
  await submitShare({ text: "Watch this! " + reel + "?igsh=abc", title: "A Reel" });
  await status("Sign in first");
  assert(await page.isHidden("#install"));
  assert.equal(requests, 0);
  assert.equal(await page.inputValue("#link"), reel + "?igsh=abc");
  // Sign-in restores the link without starting a transcript.
  // Compare the rendered controls, so a fallback to the utility theme fails here.
  const brand = () => page.evaluate(() => ({
    background: getComputedStyle(document.body).backgroundColor,
    type: getComputedStyle(document.querySelector("h1")).fontFamily,
    button: getComputedStyle(document.querySelector(".hero-copy .btn")).backgroundColor,
    logo: document.querySelector("nav .logo svg").outerHTML,
  }));
  await page.goto(base + "/");
  const landingBrand = await brand();
  const example = page.getByLabel("Choose a transcript example");
  await example.selectOption("Podcasts");
  assert.equal(await page.innerText("#source"), "Podcasts");
  assert.match(await page.innerText(".sticky"), /record/);
  await page.getByLabel("Video or podcast link").fill(reel);
  await page.getByRole("button", { name: "Get transcript" }).click();
  await status("Sign in first");
  assert.equal(page.url(), base + "/app");
  assert.equal(await page.inputValue("#link"), reel);
  assert.equal(requests, 0);
  const openTool = async (slug, label, link) => {
    await page.goto(base + "/guides/" + slug);
    assert.deepEqual(await brand(), landingBrand);
    const submit = await page.locator("form button").boundingBox();
    assert(submit.height >= 44 && submit.y + submit.height <= page.viewportSize().height);
    const question = page.locator("summary").first();
    await question.focus();
    await question.press("Enter");
    assert(await page.locator("details p").first().isHidden());
    await question.press("Enter");
    assert(await page.locator("details p").first().isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const field = page.getByLabel(label);
    await field.fill("not a link");
    await page.getByRole("button", { name: "Get transcript" }).click();
    assert(await field.evaluate(el => el.validity.typeMismatch));
    assert.equal(page.url(), base + "/guides/" + slug);
    await field.fill(link);
    await page.getByRole("button", { name: "Get transcript" }).click();
    await page.waitForURL(base + "/app");
  };
  const openReelTool = () => openTool("instagram-reel-transcript", "Instagram Reel link", reel + "?igsh=abc");
  await page.setViewportSize({ width: 320, height: 700 });
  await openReelTool();
  await status("Sign in first");
  assert.equal(requests, 0);
  await page.click("#login");
  await status("Link ready");
  assert.equal(await page.innerText("#submit"), "Get transcript");
  assert(await page.isHidden("#android"));
  const linkBox = await page.locator("#link").boundingBox();
  const confirmBox = await page.locator("#submit").boundingBox();
  assert(confirmBox.y >= linkBox.y + linkBox.height && confirmBox.height >= 44);
  assert(await page.isHidden("#install"));
  assert.equal(await page.inputValue("#link"), reel + "?igsh=abc");
  assert.equal(requests, 0);
  console.log("ok - share test and missing links cost nothing, sign-in restores the link");

  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await page.evaluate(() => {
    const form = document.querySelector("#go");
    form.requestSubmit();
    form.requestSubmit();
  });
  await status("Copied to your clipboard");
  assert.equal(await clipboard(), words);
  assert.deepEqual(jobs, [reel]);
  assert.equal(requests, 1);
  const account = () => page.evaluate(async () => (await fetch("/api/me", { headers: { "X-Clerk-App": "1" } })).json());
  assert.equal((await account()).email, run + "@example.com");
  assert.equal((await account()).used, 1);
  await submitShare({ text: "Watch " + reel });
  await status("Copied to your clipboard");
  assert.match(await page.innerText("#rm"), /cached/);
  assert.equal(page.url(), base + "/app");
  await page.reload();
  assert.equal(requests, 2);
  await page.goto(base + "/app/share?title=" + encodeURIComponent(reel));
  await status("Copied to your clipboard");
  assert.equal(requests, 3);
  assert.deepEqual(jobs, [reel]);
  console.log("ok - node reconnect, double tap, real clipboard, POST and legacy GET, clean reload, cache hit");

  assert.equal(await page.inputValue("#link"), "");
  await page.evaluate(async url => navigator.clipboard.writeText(url), silence);
  await page.click("#paste");
  await status("Check the link");
  assert.equal(await page.inputValue("#link"), silence);
  assert.equal(requests, 3);
  for (let i = 0; i < 2; i++) {
    await page.click("#submit");
    await status("No words");
    assert(await page.isHidden("#copy"));
    assert.equal(await clipboard(), silence);
    assert.equal((await account()).used, 3);
  }
  assert.deepEqual(jobs, [reel, silence, silence]);
  assert.equal(await page.locator("#hist li").count(), 1);
  await page.evaluate(() => localStorage.setItem("clerk.history", JSON.stringify([{ text: " " }])));
  await page.goto(base + "/app?copy=last");
  assert(await page.isHidden("#histbox"));
  assert.equal(await clipboard(), silence);
  const beforeGuide = requests;
  await openReelTool();
  await status("Copied to your clipboard");
  assert.equal(requests, beforeGuide + 1);
  assert.equal(await page.innerText("#rx"), words);
  console.log("ok - Reel guide preserves links through sign-in and submits once when signed in");

  await page.evaluate(() => navigator.clipboard.writeText("overwritten"));
  await page.goto(base + "/app");
  await page.click("#histbox summary");
  await page.locator("#hist li").filter({ hasText: "Test Reel" }).getByRole("button", { name: "Copy" }).click();
  assert.equal(await clipboard(), words);
  assert.equal(requests, beforeGuide + 1);
  console.log("ok - recent transcripts copies the words again without a request");

  await page.evaluate(() => navigator.clipboard.writeText("overwritten"));
  await openTool("youtube-shorts-transcript", "YouTube video or Shorts link", short + "?si=abc");
  await status("Copied to your clipboard");
  assert.equal(requests, beforeGuide + 2);
  assert.equal(jobs.at(-1), short);
  assert.equal(await clipboard(), words);
  assert.equal(await page.innerText("#rx"), words);
  console.log("ok - YouTube guide submits once, strips tracking and copies only the words");

  // All workspace operations use the response or browser history. No new job,
  // request, or quota use is allowed, including subtitle and Markdown downloads.
  const beforeWorkspace = requests;
  const usageBeforeWorkspace = (await account()).used;
  await page.getByLabel("Find in transcript").fill("TEST");
  assert.equal(await page.locator("#passages li").count(), 1);
  assert.equal(await page.locator("#passages mark").innerText(), "test");
  assert.equal(await page.locator("#passages .passage-time").innerText(), "00:03");
  assert.equal(await page.locator("#passages a").getAttribute("href"), short + "?t=3s");
  assert.equal(await page.locator("#passages a").getAttribute("rel"), "noopener noreferrer");
  await page.getByLabel("Find in transcript").fill("• A test");
  assert.equal(await page.locator("#passages li").count(), 1);
  assert.equal(await page.locator("#passages .passage-time").innerText(), "00:00");
  await page.getByLabel("Find in transcript").fill("[missing]");
  assert.match(await page.innerText("#searchState"), /No matching/);
  assert.equal(await page.locator("#passages li").count(), 0);
  await page.getByLabel("Find in transcript").fill("");
  assert.equal(await page.innerText("#rx"), words);
  const expectedDownloads = {
    txt: words,
    md: "# Test Short\n\nSource: <" + short + ">\n\n" + words + "\n",
    srt: "1\n00:00:00,000 --> 00:00:02,250\nनमस्ते •\n\n2\n00:00:03,125 --> 00:00:08,000\nA test transcript\n",
    vtt: "WEBVTT\n\n00:00:00.000 --> 00:00:02.250\nनमस्ते •\n\n00:00:03.125 --> 00:00:08.000\nA test transcript\n",
  };
  for (const [format, expected] of Object.entries(expectedDownloads)) {
    await page.getByLabel("Download transcript").selectOption(format);
    const received = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download", exact: true }).click();
    const download = await received;
    assert.equal(download.suggestedFilename(), "clerk-Test Short." + format);
    assert.equal(await readFile(await download.path(), "utf8"), expected);
    await download.delete();
  }
  await page.reload();
  await page.click("#histbox summary");
  await page.getByLabel("Search recent transcripts").fill("नमस्ते");
  assert.equal(await page.locator("#hist li").count(), 2);
  await page.getByLabel("Search recent transcripts").fill("short");
  assert.equal(await page.locator("#hist li").count(), 1);
  await page.locator("#hist").getByRole("button", { name: "Open", exact: true }).click();
  assert.equal(await page.innerText("#rt"), "Test Short");
  assert(await page.isHidden("#guide"));
  assert.equal(await page.evaluate(() => document.activeElement.id), "rt");
  await page.getByLabel("Find in transcript").fill("test");
  assert.equal(await page.locator("#passages a").getAttribute("href"), short + "?t=3s");
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({ width: 390, height: 900 });
  if (process.env.CLERK_ARTIFACT_DIR) {
    await page.screenshot({ path: process.env.CLERK_ARTIFACT_DIR + "/transcript-workspace.png", fullPage: true });
  }
  await page.getByLabel("Search recent transcripts").fill("not in history");
  assert(await page.isVisible("#historyEmpty"));
  await page.getByLabel("Search recent transcripts").fill("short");
  await page.getByRole("button", { name: "Remove Test Short from recent transcripts" }).click();
  await page.reload();
  await page.click("#histbox summary");
  assert.equal(await page.locator("#hist li").count(), 1);
  assert.equal(await page.locator("#hist li").filter({ hasText: "Test Short" }).count(), 0);

  // Text-only results from older releases remain usable; neither HTML nor URLs
  // in browser storage are trusted as markup or executable links.
  const originalHistory = await page.evaluate(() => localStorage.getItem("clerk.history"));
  await page.evaluate(() => localStorage.setItem("clerk.history", JSON.stringify([
    { title: "Older transcript", text: "<img src=x onerror=alert(1)> Old words", url: "javascript:alert(1)" },
    { title: "Empty", text: "   " },
  ])));
  await page.reload();
  await page.click("#histbox summary");
  assert.equal(await page.locator("#hist li").count(), 1);
  await page.locator("#hist").getByRole("button", { name: "Open", exact: true }).click();
  assert(await page.isHidden("#sourceLink"));
  assert(await page.locator('#exportFormat option[value="srt"]').isDisabled());
  assert(await page.locator('#exportFormat option[value="vtt"]').isDisabled());
  assert.equal(await page.locator("#rx img").count(), 0);
  await page.getByLabel("Find in transcript").fill("<img");
  assert.equal(await page.locator("#passages mark").innerText(), "<img");
  assert.equal(await page.locator("#passages img").count(), 0);
  assert.equal(await page.locator("#passages a").count(), 0);
  await page.evaluate(() => localStorage.setItem("clerk.history", "{broken"));
  await page.reload();
  assert.match(await page.innerText("#historyState"), /could not be read/);
  assert(await page.isHidden("#histbox"));
  await page.evaluate(value => localStorage.setItem("clerk.history", value), originalHistory);
  assert.equal(requests, beforeWorkspace);
  assert.equal((await account()).used, usageBeforeWorkspace);
  console.log("ok - passage search, source seeking, four downloads, saved timing, history search/removal, old text, safe rendering, no requests or quota");

  // A storage failure must not turn a completed transcript into a failed job.
  await page.reload();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Storage full", "QuotaExceededError"); };
  });
  await page.click("#histbox summary");
  await page.getByRole("button", { name: "Remove Test Reel from recent transcripts" }).click();
  assert.match(await page.innerText("#historyState"), /could not remove/);
  assert.equal(await page.locator("#hist li").count(), 1);
  await page.fill("#link", reel);
  await page.click("#submit");
  await status("Copied to your clipboard");
  assert.match(await page.innerText("#historyState"), /could not be saved/);
  assert.equal(await page.innerText("#rx"), words);
  assert.equal(await clipboard(), words);
  await page.reload();
  console.log("ok - storage failure preserves the current result and explains unsaved history");

  await context.clearPermissions();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.click("#paste");
  await status("Touch and hold");
  await page.fill("#link", reel);
  await page.click("#submit");
  await status("Tap Copy");
  await page.click("#copy");
  await status("copy it manually");
  console.log("ok - paste requires a tap, no empty cache, charge or copy, blocked clipboard");

  await page.goto(base + "/account#keys");
  await page.fill("input[name=name]", run);
  await page.click("button:has-text('Create key')");
  const key = await page.getByLabel("API key").inputValue();
  const withKey = url => context.request.post(base + "/api/transcript?format=text", {
    headers: { Authorization: "Bearer " + key }, data: { url },
  });
  assert.equal(await (await withKey(reel)).text(), words);
  const empty = await withKey(silence);
  assert.equal(empty.status(), 422);
  assert.match(await empty.text(), /^Clerk could not get this video: No words/);
  await page.goto(base + "/account#keys");
  await page.locator("tr").filter({ hasText: run }).getByRole("button", { name: "Delete" }).click();
  await page.waitForURL(base + "/account#keys");
  assert.equal((await withKey(reel)).status(), 401);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  await page.goto(base + "/#connect");
  const icon = await page.locator('link[rel="icon"]').getAttribute("href");
  const png = await context.request.get(base + icon);
  assert.equal(png.status(), 200);
  assert.equal(png.headers()["content-type"], "image/png");
  const bytes = await png.body();
  assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.equal(bytes.readUInt32BE(16), 512);
  assert.equal(bytes.readUInt32BE(20), 512);
  assert.deepEqual(bytes, await (await context.request.get(base + "/app/icon-512.png")).body());
  const fallback = await context.request.get(base + "/favicon.ico", { maxRedirects: 0 });
  assert.equal(fallback.status(), 301);
  assert.equal(fallback.headers().location, icon);
  assert.equal(await page.locator(".copybox").evaluateAll(boxes =>
    boxes.length > 0 && boxes.every(box => box.closest("[data-nosnippet]"))), true);
  assert(await page.locator(".hero-copy .sub:not([data-nosnippet])").isVisible());
  console.log("ok - public Clerk favicon, fallback and snippet exclusions");
  assert(await page.locator('#connect a[href="/app"]').isVisible());
  await page.click("#connect [data-copy]");
  assert.equal(await clipboard(), "https://clerk.discomp.cloud/mcp");
  await page.click('#connect a[href="/developers"]');
  assert.equal(await page.locator('link[rel="manifest"]').count(), 0);
  await page.locator(".snippet button").first().click();
  await page.getByRole("button", { name: "Copied" }).waitFor();
  assert.equal(await clipboard(), "codex mcp add clerk --url " + base + "/mcp");
  await page.click('a[href="/developers/api"]');
  // The profile feature added more snippets after the single-video command.
  // Select the operation being verified rather than its former position.
  await page.locator(".snippet").filter({ hasText: base + '/api/transcript"' }).getByRole("button").click();
  await page.getByRole("button", { name: "Copied" }).waitFor();
  const command = await clipboard();
  assert(command.includes(base + "/api/transcript"));
  assert(command.includes("Bearer $CLERK_API_KEY"));
  assert(!command.includes(key));
  await page.setViewportSize({ width: 320, height: 700 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click('a[href="/account#keys"]');
  assert(await page.locator('input[name="name"]').isVisible());
  console.log("ok - transcript landing, developer guides, copied commands, direct key setup");

  const desktop = await context.newPage();
  await desktop.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", { value: "Desktop" });
    Object.defineProperty(navigator, "maxTouchPoints", { value: 0 });
  });
  await desktop.goto(base + "/app");
  assert(await desktop.isHidden("#iphone"));
  assert(await desktop.isHidden("#android"));
  await desktop.close();

  await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { value: "iPhone" }));
  await page.goto(base + "/app");
  assert(await page.isHidden("#android"));
  assert.match(await page.innerText("#intro"), /Shortcut/);
  await page.click("#install");
  assert(await page.isVisible("#safariMenu"));
  assert(await page.isHidden("#chromeMenu"));
  assert.equal(await page.getAttribute("#shortcutNote a", "href"), "/app/ios");
  await page.click("#installHelp .close");
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.reload();
  assert(await page.isHidden("#install"));
  await page.click("#iphone a");
  assert.equal(page.url(), base + "/app/ios");
  assert.match(await page.innerText("body"), /Otherwise/);
  assert.deepEqual(errors, []);
  console.log("ok - Shortcut key creation, plain text, no speech, revocation and no script errors");
} finally {
  node.close();
  await context.close();
}
