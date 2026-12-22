// A fetch node that speaks the real protocol with fixed answers, for the profile e2e test
// (no YouTube needed). It announces the "list" feature, lists a fixed channel, and returns
// captions for each video after DELAY_MS.
const BASE = (process.env.CLERK_URL || "http://127.0.0.1:8787").replace(/^http/, "ws");
const TOKEN = process.env.NODE_TOKEN || "local-node-token-abcdef";
const DELAY_MS = Number(process.env.DELAY_MS || 1500);
const now = Math.floor(Date.now() / 1000);
const DAY = 86400;
const VIDEOS = [
  { id: "vid000001a", days: 1, duration: 600 },
  { id: "short00002", days: 3, duration: 40, short: true },
  { id: "vid000003c", days: 10, duration: 900 },
  { id: "toolong04d", days: 12, duration: 4 * 3600 },
  { id: "vid000005e", days: 20, duration: 300 },
  { id: "oldvideo6f", days: 45, duration: 300 },
];
const urlOf = (v, tiktok) =>
  tiktok ? `https://www.tiktok.com/@fake/video/${v.id.replace(/\D/g, "") || "1"}` : v.short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`;
const seen = { list: 0, video: 0 };

function connect() {
  const ws = new WebSocket(`${BASE}/node/connect?id=fake-list`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  ws.onopen = () => ws.send(JSON.stringify({ t: "hello", version: "fake-1.5.0", capacity: 3, features: ["list"] }));
  ws.onclose = () => setTimeout(connect, 1000);
  ws.onmessage = (e) => {
    if (e.data === "pong") return;
    const m = JSON.parse(e.data);
    if (m.t !== "job") return;
    const job = m.job;
    if (job.kind === "list") {
      seen.list++;
      console.log("list job", job.list.urls.join(" "), "since", job.list.since, "limit", job.list.limit);
      const tiktok = job.list.urls[0].includes("tiktok.com");
      const entries = VIDEOS.map((v) => ({ url: urlOf(v, tiktok), id: v.id, title: `Video ${v.id}`, timestamp: now - v.days * DAY, duration: v.duration }))
        .filter((x) => x.timestamp >= job.list.since)
        .slice(0, job.list.limit);
      setTimeout(() => ws.send(JSON.stringify({ t: "done", id: job.id, result: { list: { title: "Fake Channel", uploader: "@fake", entries, undated: 0, warnings: [] } } })), DELAY_MS);
      return;
    }
    seen.video++;
    const id = (job.url.match(/(?:v=|shorts\/)([\w-]+)/) || [])[1] || "x";
    console.log("video job", job.url);
    const text = `This is the spoken text of ${id}. It talks about building things.`;
    setTimeout(
      () =>
        ws.send(
          JSON.stringify({
            t: "done",
            id: job.id,
            result: {
              meta: { url: job.url, id, platform: "Youtube", title: `Video ${id}`, uploader: "Fake Channel", duration: 60 },
              captions: { lang: "en", auto: false, segments: [{ start: 0, end: 5, text }] },
            },
          }),
        ),
      DELAY_MS,
    );
  };
}
connect();
process.on("SIGTERM", () => {
  console.log("fake node jobs:", JSON.stringify(seen));
  process.exit(0);
});
