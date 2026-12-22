import { DurableObject } from "cloudflare:workers";
import { liveDeps, runStep } from "./batches";
import type { Env } from "./env";

/**
 * Runs one batch (docs/profile-transcripts.md). One object per batch, so only one step runs at a time.
 * The alarm survives deploys and evictions: if a step throws, Cloudflare runs the alarm again.
 */
export class BatchRunner extends DurableObject<Env> {
  /** RPC from createBatch(). */
  async start(batchId: string): Promise<void> {
    await this.ctx.storage.put("batch", batchId);
    await this.ctx.storage.setAlarm(Date.now());
  }

  async alarm(): Promise<void> {
    const batchId = await this.ctx.storage.get<string>("batch");
    if (!batchId) return;
    // getTranscript() defers its usage and cache writes with waitUntil. Wait for them here,
    // so a step never ends before the user's usage is recorded.
    const deferred: Promise<unknown>[] = [];
    let next: number | null;
    try {
      next = await runStep(this.env, batchId, liveDeps(this.env, (p) => deferred.push(p)));
    } finally {
      await Promise.allSettled(deferred);
    }
    if (next === null) {
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 200, next * 1000));
  }
}
