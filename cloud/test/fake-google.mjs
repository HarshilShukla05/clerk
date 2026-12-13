// Fake Google OAuth for local tests: /auth redirects back with a code, /token returns an unsigned id_token.
import { createServer } from "node:http";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/auth") {
    const r = new URL(u.searchParams.get("redirect_uri"));
    r.searchParams.set("code", "fakecode-" + (u.searchParams.get("login_hint") || "alice"));
    r.searchParams.set("state", u.searchParams.get("state"));
    res.writeHead(302, { Location: r.toString() }).end();
    return;
  }
  if (u.pathname === "/token") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const p = new URLSearchParams(body);
      const who = (p.get("code") || "").replace("fakecode-", "");
      const idt = [b64({ alg: "none" }), b64({ iss: "https://accounts.google.com", aud: p.get("client_id"), sub: "sub-" + who, email: who + "@example.com", email_verified: true, name: who, exp: Math.floor(Date.now() / 1000) + 3600 }), ""].join(".");
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ access_token: "x", id_token: idt }));
    });
    return;
  }
  res.writeHead(404).end();
}).listen(8899, "127.0.0.1", () => console.log("fake google on 8899"));
