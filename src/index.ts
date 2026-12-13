#!/usr/bin/env node
import { createServer, type IncomingMessage } from "node:http";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildServer } from "./server.js";

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : undefined;
}

async function startHttp() {
  const port = Number(process.env.PORT || 8787);
  const token = process.env.MCP_AUTH_TOKEN || "";
  const http = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/health") {
      res.writeHead(200).end("ok");
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end("Not found. The MCP endpoint is /mcp");
      return;
    }
    if (token) {
      const given = (req.headers.authorization || "").replace(/^Bearer\s+/i, "") || url.searchParams.get("key") || "";
      if (given !== token) {
        res.writeHead(401).end("Unauthorized");
        return;
      }
    }
    try {
      // Stateless: one server + transport per request.
      const server = buildServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        transport.close();
        server.close();
      });
      await server.connect(transport);
      const body = req.method === "POST" ? await readBody(req) : undefined;
      await transport.handleRequest(req, res, body);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) res.writeHead(500).end("Internal error");
    }
  });
  http.listen(port, () => {
    console.error(`clerk MCP (HTTP) on http://localhost:${port}/mcp${token ? " (token required)" : ""}`);
  });
}

if (process.argv.includes("--http")) {
  await startHttp();
} else {
  await buildServer().connect(new StdioServerTransport());
  console.error("clerk MCP running on stdio");
}
