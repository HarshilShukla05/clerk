/** Whether a node can run this job: list jobs need a node that announced the "list" feature in "hello". */
export function canRun(att: { features?: string[] }, job?: { kind?: string }): boolean {
  if (!job?.kind || job.kind === "video") return true;
  return !!att.features?.includes(job.kind);
}
