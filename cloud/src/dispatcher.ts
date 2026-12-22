import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { canRun } from "./routing";
import type { FetchJob, NodeResult } from "./types";

interface NodeAttachment {
  nodeId: string;
  capacity: number;
  version: string;
  /** Job kinds beyond single videos that the node announced in "hello" (e.g. "list"). */
  features?: string[];
  connectedAt: number;
  /** Last real message from the node (hello, progress, done, fail). */
  lastSeen?: number;
}

interface Pending {
  job: FetchJob;
  nodeId: string;
  tried: Set<string>;
  /** First entry is the request that started the job; the rest joined it. */
  waiters: ((r: DispatchOutcome) => void)[];
  timer: ReturnType<typeof setTimeout>;
  idleMs: number;
}

export type DispatchOutcome =
  | { ok: true; result: NodeResult; nodeId: string; shared?: boolean; /** The job that ran (the first request's job when merged). */ jobId?: string }
  | { ok: false; code: string; message: string; nodeId?: string; duration?: number };

/** No message from the node for this long = the job is lost. Progress messages reset it. */
const IDLE_MS = 90_000;
/** A node with no ping or message for this long is offline (it pings every 20 s). */
const STALE_MS = 65_000;
/** Jobs that wait for a free node slot, at most. More than this: refuse with BUSY. */
const MAX_QUEUE = 20;
/** A queued job that gets no slot in this time fails with BUSY. */
const QUEUE_MS = 120_000;
// The fetch node reconnects after 1 s and sends buffered results on the new socket.
const RECONNECT_MS = 5_000;

/**
 * One global coordinator. Fetch nodes keep a WebSocket open to it (outbound
 * from the node, so nodes behind NAT work). Jobs go to the least-loaded node.
 * If a node drops a job, the job moves to another node once.
 */
export class Dispatcher extends DurableObject<Env> {
  private pending = new Map<string, Pending>();
  /** mergeKey -> job id, so requests for the same new video share one fetch. */
  private byKey = new Map<string, string>();
  /** Jobs waiting for a free slot, oldest first. */
  private queue: Pending[] = [];

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    // After a deploy, hibernated node sockets can survive into the new code but stop delivering
    // jobs (seen twice in production: every new video failed after ~91 s until the node happened
    // to reconnect). On the first start of a new Worker version, close them so each node
    // reconnects (after 1 s) to this code. Normal hibernation wake-ups keep the same version.
    this.ctx.blockConcurrencyWhile(async () => {
      const version = env.CF_VERSION_METADATA?.id;
      if (!version) return;
      const previous = await this.ctx.storage.get<string>("worker_version");
      if (previous === version) return;
      await this.ctx.storage.put("worker_version", version);
      if (!previous) return;
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(1012, "Clerk was updated. Reconnect.");
        } catch {
          /* already closed */
        }
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const nodeId = request.headers.get("X-Node-Id") || "node";
    // One connection per node id: a reconnecting node replaces its old socket.
    for (const old of this.ctx.getWebSockets(nodeId)) {
      try {
        old.close(4000, "replaced");
      } catch {
        /* already closed */
      }
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [nodeId]);
    const att: NodeAttachment = { nodeId, capacity: 3, version: "?", connectedAt: Date.now() };
    server.serializeAttachment(att);
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Live nodes. A node pings every 20 s and Cloudflare answers for us, recording the time.
   * A machine that sleeps or loses its network can leave its socket looking open for a long
   * time, so a node with no ping (or message) for STALE_MS is treated as gone and closed.
   */
  private nodes(): { ws: WebSocket; att: NodeAttachment }[] {
    const now = Date.now();
    const live: { ws: WebSocket; att: NodeAttachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const att = ws.deserializeAttachment() as NodeAttachment | null;
      if (!att) continue;
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      const seen = Math.max(pinged, att.lastSeen ?? 0, att.connectedAt);
      if (now - seen > STALE_MS) {
        try {
          ws.close(4001, "No ping from this node. Reconnect.");
        } catch {
          /* already closed */
        }
        continue;
      }
      live.push({ ws, att });
    }
    return live;
  }

  private load(nodeId: string): number {
    let n = 0;
    for (const p of this.pending.values()) if (p.nodeId === nodeId) n++;
    return n;
  }

  private pick(exclude: Set<string>, freeOnly = false, job?: FetchJob): { ws: WebSocket; att: NodeAttachment } | null {
    const candidates = this.nodes().filter(
      (n) => !exclude.has(n.att.nodeId) && canRun(n.att, job) && (!freeOnly || this.load(n.att.nodeId) < n.att.capacity),
    );
    if (!candidates.length) return null;
    candidates.sort((a, b) => this.load(a.att.nodeId) / a.att.capacity - this.load(b.att.nodeId) / b.att.capacity);
    return candidates[0];
  }

  /** RPC: run a job on a fetch node and wait for its result. */
  async dispatch(job: FetchJob): Promise<DispatchOutcome> {
    return new Promise<DispatchOutcome>((resolve) => {
      const running = job.mergeKey ? this.pending.get(this.byKey.get(job.mergeKey) ?? "") : undefined;
      if (running) {
        running.waiters.push(resolve);
        return;
      }
      const p: Pending = { job, nodeId: "", tried: new Set(), waiters: [resolve], timer: setTimeout(() => {}, 0), idleMs: IDLE_MS };
      this.pending.set(job.id, p);
      if (job.mergeKey) this.byKey.set(job.mergeKey, job.id);
      this.send(p);
    });
  }

  private send(p: Pending) {
    clearTimeout(p.timer);
    const candidates = this.nodes().filter((n) => !p.tried.has(n.att.nodeId) && canRun(n.att, p.job));
    if (!candidates.length) {
      this.finish(p.job.id, {
        ok: false,
        code: p.tried.size ? "FETCH_FAILED" : "NO_NODES",
        message: p.tried.size
          ? "The fetch node stopped responding."
          : p.job.kind === "list"
            ? "No fetch node can list profiles right now."
            : "No fetch node is online right now.",
      });
      return;
    }
    const node = this.pick(p.tried, true, p.job);
    if (!node) {
      // Every node is full: wait in line for a slot, or refuse when the line is long.
      if (this.queue.length >= MAX_QUEUE) {
        this.finish(p.job.id, { ok: false, code: "BUSY", message: "The service is very busy right now. Try again in a few minutes." });
        return;
      }
      p.nodeId = "";
      this.queue.push(p);
      p.timer = setTimeout(() => {
        this.queue = this.queue.filter((q) => q !== p);
        this.finish(p.job.id, { ok: false, code: "BUSY", message: "The service is very busy right now. Try again in a few minutes." });
      }, QUEUE_MS);
      return;
    }
    p.nodeId = node.att.nodeId;
    p.tried.add(node.att.nodeId);
    try {
      node.ws.send(JSON.stringify({ t: "job", job: p.job }));
    } catch {
      this.send(p);
      return;
    }
    this.arm(p);
  }

  /** Give freed slots to queued jobs. */
  private drain() {
    while (this.queue.length) {
      const p = this.queue[0];
      if (!this.pending.has(p.job.id)) {
        this.queue.shift();
        continue;
      }
      if (!this.pick(p.tried, true, p.job)) return;
      this.queue.shift();
      this.send(p);
    }
  }

  private arm(p: Pending) {
    clearTimeout(p.timer);
    p.timer = setTimeout(() => {
      // Node went silent: try another one, if any.
      if (this.pending.has(p.job.id)) this.send(p);
    }, p.idleMs);
  }

  private finish(id: string, outcome: DispatchOutcome) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    if (p.job.mergeKey && this.byKey.get(p.job.mergeKey) === id) this.byKey.delete(p.job.mergeKey);
    const shared = p.waiters.length > 1;
    const out: DispatchOutcome = outcome.ok
      ? { ...outcome, shared, jobId: p.job.id }
      : { ...outcome, nodeId: outcome.nodeId ?? (p.nodeId || undefined) };
    for (const w of p.waiters) w(out);
    this.drain();
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    let msg: any;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as NodeAttachment;
    // Remember activity at most every 10 s (each write is small, but not free).
    if (msg.t !== "hello" && (!att.lastSeen || Date.now() - att.lastSeen > 10_000)) ws.serializeAttachment({ ...att, lastSeen: Date.now() });
    switch (msg.t) {
      case "hello":
        ws.serializeAttachment({
          ...att,
          lastSeen: Date.now(),
          capacity: Math.max(1, Math.min(16, Number(msg.capacity) || 3)),
          version: String(msg.version ?? "?").slice(0, 40),
          features: Array.isArray(msg.features) ? msg.features.filter((f: unknown) => typeof f === "string").slice(0, 8).map((f: string) => f.slice(0, 20)) : [],
        });
        this.drain();
        break;
      case "progress": {
        const p = this.pending.get(msg.id);
        if (p && p.nodeId === att.nodeId) this.arm(p);
        break;
      }
      case "done": {
        const p = this.pending.get(msg.id);
        if (p && p.nodeId === att.nodeId) this.finish(msg.id, { ok: true, result: msg.result as NodeResult, nodeId: att.nodeId });
        break;
      }
      case "fail": {
        const p = this.pending.get(msg.id);
        if (!p || p.nodeId !== att.nodeId) break;
        // "retry" failures (e.g. the node is blocked or rate-limited) go to another node.
        if (msg.retry && this.pick(p.tried, false, p.job)) this.send(p);
        else
          this.finish(msg.id, {
            ok: false,
            code: String(msg.code || "FETCH_FAILED"),
            message: String(msg.message || "Fetch failed.").slice(0, 1000),
            duration: typeof msg.duration === "number" ? msg.duration : undefined,
          });
        break;
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.reassign(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.reassign(ws);
  }

  private reassign(ws: WebSocket) {
    const att = ws.deserializeAttachment() as NodeAttachment | null;
    if (!att) return;
    // If the same node already reconnected, its jobs are still running there.
    const stillThere = this.nodes().some((n) => n.att.nodeId === att.nodeId && n.ws !== ws);
    if (stillThere) return;
    for (const p of this.pending.values()) {
      if (p.nodeId !== att.nodeId) continue;
      if (this.pick(p.tried)) {
        this.send(p);
        continue;
      }
      // With no failover node, leave the waiter attached to the original job.
      // A progress or completion message cancels this timer as usual.
      clearTimeout(p.timer);
      p.timer = setTimeout(() => {
        if (this.nodes().some(n => n.att.nodeId === p.nodeId)) this.arm(p);
        else this.send(p);
      }, RECONNECT_MS);
    }
    this.drain();
  }

  /** RPC: node status for /status and the admin page. */
  async status() {
    return {
      nodes: this.nodes().map((n) => ({
        id: n.att.nodeId,
        version: n.att.version,
        features: n.att.features ?? [],
        capacity: n.att.capacity,
        busy: this.load(n.att.nodeId),
        connectedSec: Math.round((Date.now() - n.att.connectedAt) / 1000),
      })),
      pending: this.pending.size,
      queued: this.queue.length,
    };
  }
}
