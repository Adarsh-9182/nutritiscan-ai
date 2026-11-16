import { randomUUID } from "node:crypto";
import type { Database } from "@/lib/workspace/database";
import { seal, unseal } from "@/lib/workspace/crypto";
import { ApiError } from "@/lib/workspace/service";
import { RunRequestSchema, type RunEvent, type RunRequest } from "./contracts";
import { JobSnapshotSchema, type JobSnapshot, type JobState, type JobView } from "./jobs-contracts";
import { runAgent } from "./run";

type Row = { id: string; payload: string; state: JobState; version: number; lease_until: Date | null; created_at: Date; expires_at: Date };
const context = (owner: string, id: string) => `${owner}:agent-job:${id}`;
export class AgentJobs {
  constructor(private db: Database, private owner: string) {}
  async cleanup() { await this.db.query("DELETE FROM ns_agent_jobs WHERE expires_at <= now()"); }
  async row(id: string): Promise<Row> {
    const rows = await this.db.query<Row>("SELECT * FROM ns_agent_jobs WHERE id=$1 AND owner_hash=$2 AND expires_at>now()", [id, this.owner]);
    if (!rows[0]) throw new ApiError(404, "This job is unavailable or expired.");
    return rows[0];
  }
  async snapshot(row: Row) { return JobSnapshotSchema.parse(await unseal(row.payload, context(this.owner, row.id))); }
  async view(row: Row): Promise<JobView> {
    const { checkpoint: _checkpoint, ...snapshot } = await this.snapshot(row);
    void _checkpoint;
    return { id: row.id, state: row.state, createdAt: new Date(row.created_at).toISOString(), expiresAt: new Date(row.expires_at).toISOString(),
      resumable: ["queued", "failed", "cancelled"].includes(row.state) || (row.state === "running" && (!row.lease_until || new Date(row.lease_until).getTime() <= Date.now())), snapshot };
  }
  async list(): Promise<JobView[]> {
    await this.cleanup();
    const rows = await this.db.query<Row>("SELECT * FROM ns_agent_jobs WHERE owner_hash=$1 AND expires_at>now() ORDER BY created_at DESC LIMIT 10", [this.owner]);
    return Promise.all(rows.map((row) => this.view(row)));
  }
  async create(input: RunRequest): Promise<JobView> {
    const request = RunRequestSchema.parse(input);
    await this.cleanup();
    const id = randomUUID();
    const payload = await seal({ request, plan: [], steps: [], checkpoint: { sources: [], searches: [] } }, context(this.owner, id));
    const rows = await this.db.query<Row>(`INSERT INTO ns_agent_jobs(id,owner_hash,payload,state)
      SELECT $1,$2,$3,'queued' WHERE (SELECT count(*) FROM ns_agent_jobs WHERE owner_hash=$2 AND expires_at>now()) < 10 RETURNING *`, [id, this.owner, payload]);
    if (!rows[0]) throw new ApiError(409, "Your saved job list is full. Delete an older job first.");
    return this.view(rows[0]);
  }
  async persist(id: string, version: number, state: JobState, snapshot: JobSnapshot) {
    const payload = await seal(JobSnapshotSchema.parse(snapshot), context(this.owner, id));
    const rows = await this.db.query<{ id: string }>(`UPDATE ns_agent_jobs SET payload=$4,state=$5,lease_until=CASE WHEN $5='running' THEN now()+interval '60 seconds' ELSE NULL END
      WHERE id=$1 AND owner_hash=$2 AND version=$3 AND state='running' AND expires_at>now() RETURNING id`, [id, this.owner, version, payload, state]);
    if (!rows[0]) throw new ApiError(409, "The job changed or was stopped. Refresh its status.");
  }
  async execute(id: string, overrides: Partial<Parameters<typeof runAgent>[1]> = {}): Promise<JobView> {
    const rows = await this.db.query<Row>(`UPDATE ns_agent_jobs SET state='running',version=version+1,lease_until=now()+interval '60 seconds'
      WHERE id=$1 AND owner_hash=$2 AND expires_at>now() AND
      (state IN ('queued','failed','cancelled') OR (state='running' AND (lease_until IS NULL OR lease_until<=now()))) RETURNING *`, [id, this.owner]);
    if (!rows[0]) { const existing = await this.row(id); if (existing.state === "running") throw new ApiError(409, "This job is already running. Refresh its status."); return this.view(existing); }
    const row = rows[0];
    let snapshot = await this.snapshot(row);
    // Keep completed reads across recovery, but let unavailable/empty sources
    // run again. A failed attempt is not a permanently completed read.
    const completed = new Set(snapshot.checkpoint.searches.filter((search) => search.status === "done").map((search) => search.plugin));
    snapshot = { ...snapshot, steps: [], artifact: undefined, message: undefined,
      checkpoint: { ...snapshot.checkpoint, searches: snapshot.checkpoint.searches.filter((search) => completed.has(search.plugin)) } };
    let pending = Promise.resolve();
    let storageError: unknown;
    const controller = new AbortController();
    let monitoring = true;
    let checking: Promise<void> | undefined;
    // A stop/delete from another request must cancel in-flight reads too.
    // Persistence fencing alone prevents stale writes but leaves those reads running.
    const timer = setInterval(() => {
      if (!monitoring || checking) return;
      checking = (async () => {
        try {
          const current = await this.row(id);
          if (!monitoring) return;
          if (current.version !== row.version || current.state !== "running")
            throw new ApiError(409, "The job changed or was stopped. Refresh its status.");
        } catch (error) {
          if (monitoring) {
            storageError = error;
            controller.abort(error);
          }
        }
      })().finally(() => { checking = undefined; });
    }, 1000);
    timer.unref?.();
    const emit = (event: RunEvent) => {
      let state: JobState = "running";
      if (event.type === "started") snapshot = { ...snapshot, plan: event.plan, message: undefined, artifact: undefined };
      if (event.type === "step") snapshot = { ...snapshot, steps: [...snapshot.steps.filter((step) => step.id !== event.id), event] };
      if (event.type === "approval") { snapshot = { ...snapshot, artifact: event.artifact }; state = "approval"; }
      if (event.type === "failed") { snapshot = { ...snapshot, message: event.message }; state = "failed"; }
      if (event.type === "cancelled") state = "cancelled";
      if (state !== "running") { monitoring = false; clearInterval(timer); }
      const copy = structuredClone(snapshot);
      pending = pending.then(async () => { if (!storageError) try { await this.persist(id, row.version, state, copy); } catch (error) { storageError = error; controller.abort(error); } });
    };
    try {
      await runAgent(snapshot.request, { ...overrides, runId: id, checkpoint: snapshot.checkpoint, signal: controller.signal, emit,
        saveCheckpoint: async (checkpoint) => { await pending; if (storageError) throw storageError; snapshot = { ...snapshot, checkpoint: structuredClone(checkpoint) }; await this.persist(id, row.version, "running", snapshot); },
      });
      await pending;
      if (storageError) throw storageError;
      return this.view(await this.row(id));
    } finally {
      monitoring = false;
      clearInterval(timer);
      await checking;
    }
  }
  async stop(id: string) {
    await this.db.query("UPDATE ns_agent_jobs SET state='cancelled',version=version+1,lease_until=NULL WHERE id=$1 AND owner_hash=$2 AND state IN ('queued','running','failed')", [id, this.owner]);
    return this.view(await this.row(id));
  }
  async approve(id: string, sha256: string) {
    const row = await this.row(id);
    const snapshot = await this.snapshot(row);
    if (snapshot.artifact?.sha256 !== sha256 || Date.parse(snapshot.artifact.expiresAt) <= Date.now()) throw new ApiError(409, "This approval preview changed or expired. Prepare a fresh run.");
    const rows = await this.db.query<Row>("UPDATE ns_agent_jobs SET state='completed',version=version+1 WHERE id=$1 AND owner_hash=$2 AND state='approval' AND version=$3 RETURNING *", [id, this.owner, row.version]);
    if (!rows[0]) throw new ApiError(409, "This export has already been approved or rejected.");
    return this.view(rows[0]);
  }
  async reject(id: string) {
    await this.row(id);
    const rows = await this.db.query<Row>("UPDATE ns_agent_jobs SET state='rejected',version=version+1 WHERE id=$1 AND owner_hash=$2 AND state='approval' RETURNING *", [id, this.owner]);
    if (!rows[0]) throw new ApiError(409, "This export has already been approved or rejected.");
    return this.view(rows[0]);
  }
  async remove(id: string) { await this.db.query("DELETE FROM ns_agent_jobs WHERE id=$1 AND owner_hash=$2", [id, this.owner]); }
}
