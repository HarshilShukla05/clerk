// A broken fetch node: accepts a job, then drops the connection. Reconnects to do it again.
const N = Number(process.env.DROPS || 3);
let drops = 0;
function connect() {
  const ws = new WebSocket("ws://127.0.0.1:8787/node/connect?id=blackhole", { headers: { Authorization: "Bearer local-node-token-abcdef" } });
  ws.onopen = () => ws.send(JSON.stringify({ t: "hello", version: "bh", capacity: 1000 }));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t !== "job") return;
    drops++;
    console.log("blackhole got job", m.job.id, "- dropping connection", drops);
    ws.close();
    if (drops < N) setTimeout(connect, 300);
    else setTimeout(() => process.exit(0), 300);
  };
}
connect();
setTimeout(() => process.exit(0), 120000);
