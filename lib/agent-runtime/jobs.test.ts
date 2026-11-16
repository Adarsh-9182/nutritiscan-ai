import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { createLocalDatabase, type Database } from "@/lib/workspace/database";
import { AgentJobs } from "./jobs";
import { RESEARCH_AGENT } from "./contracts";
const request = { agent: { ...RESEARCH_AGENT, plugins: ["library", "artifact"] as ("library" | "artifact")[] }, task: "vegetarian nutrition" };
const source = { id: "library:nutrition", title: "Nutrition", kind: "reference" as const, url: "https://medlineplus.gov/nutrition.html", detail: "Food needs vary." };
let db: Database;
beforeAll(async () => { db = await createLocalDatabase(); }, 20000);
afterAll(async () => { await db?.close(); });
describe("durable research jobs", () => {
  it("encrypts job payloads and isolates owners", async () => {
    const jobs = new AgentJobs(db, "owner-a");
    const job = await jobs.create(request);
    const rows = await db.query<{ payload: string }>("SELECT payload FROM ns_agent_jobs WHERE id=$1", [job.id]);
    expect(rows[0].payload).not.toContain(request.task);
    await expect(new AgentJobs(db, "owner-b").row(job.id)).rejects.toMatchObject({ status: 404 });
    expect((await jobs.list())[0].snapshot.request.task).toBe(request.task);
    await jobs.remove(job.id);
    await expect(jobs.row(job.id)).rejects.toMatchObject({ status: 404 });
  });
  it("resumes retained source reads and grants an export approval only once", async () => {
    const jobs = new AgentJobs(db, "owner-resume");
    const job = await jobs.create(request);
    await db.query("UPDATE ns_agent_jobs SET state='running',version=1 WHERE id=$1", [job.id]);
    const snapshot = await jobs.snapshot(await jobs.row(job.id));
    snapshot.checkpoint = { sources: [source], searches: [{ plugin: "library", query: request.task, status: "done", returned: 1, retry: false }] };
    await jobs.persist(job.id, 1, "running", snapshot);
    await db.query("UPDATE ns_agent_jobs SET lease_until=now()-interval '1 second' WHERE id=$1", [job.id]);
    const read = vi.fn();
    const ready = await jobs.execute(job.id, { read, synthesize: async () => null });
    expect(read).not.toHaveBeenCalled();
    expect(ready.state).toBe("approval");
    expect(ready.snapshot.artifact?.sources).toEqual([source]);
    const sha = ready.snapshot.artifact!.sha256;
    await expect(jobs.approve(job.id, "a".repeat(64))).rejects.toMatchObject({ status: 409 });
    const approvals = await Promise.allSettled([jobs.approve(job.id, sha), jobs.approve(job.id, sha)]);
    expect(approvals.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await jobs.execute(job.id, { read })).state).toBe("completed");
    expect(read).not.toHaveBeenCalled();
  });
  it("blocks concurrent workers and fences a stopped worker from saving", async () => {
    const jobs = new AgentJobs(db, "owner-stop");
    const job = await jobs.create(request);
    let release!: (sources: typeof source[]) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const work = jobs.execute(job.id, { read: () => { entered(); return new Promise((resolve) => { release = resolve; }); }, synthesize: async () => null });
    const settled = work.catch((error) => error);
    await started;
    await expect(jobs.execute(job.id)).rejects.toMatchObject({ status: 409 });
    expect((await jobs.stop(job.id)).state).toBe("cancelled");
    release([source]);
    expect(await settled).toMatchObject({ status: 409 });
    expect((await jobs.row(job.id)).state).toBe("cancelled");
  });
  it("expires jobs and removes expired ciphertext when storage is accessed", async () => {
    const jobs = new AgentJobs(db, "owner-expiry");
    const job = await jobs.create(request);
    await db.query("UPDATE ns_agent_jobs SET expires_at=now()-interval '1 second' WHERE id=$1", [job.id]);
    await expect(jobs.row(job.id)).rejects.toMatchObject({ status: 404 });
    expect(await jobs.list()).toEqual([]);
    expect(await db.query("SELECT id FROM ns_agent_jobs WHERE id=$1", [job.id])).toEqual([]);
  });
  it("aborts an in-flight tool after a stop without waiting for the tool to finish", async () => {
    const jobs = new AgentJobs(db, "owner-inflight");
    const job = await jobs.create(request);
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    let toolSignal: AbortSignal | undefined;
    const synthesize = vi.fn();
    const work = jobs.execute(job.id, {
      read: async (_agent, _plugin, _query, signal) => {
        toolSignal = signal;
        entered();
        return new Promise(() => {});
      },
      synthesize,
    }).catch((error) => error);
    await started;
    await jobs.stop(job.id);
    expect(await work).toMatchObject({ status: 409 });
    expect(toolSignal?.aborted).toBe(true);
    expect(synthesize).not.toHaveBeenCalled();
    expect((await jobs.row(job.id)).state).toBe("cancelled");
  });
  it("recovers a running job with no lease, as advertised by its resumable view", async () => {
    const jobs = new AgentJobs(db, "owner-missing-lease");
    const job = await jobs.create(request);
    await db.query("UPDATE ns_agent_jobs SET state='running',lease_until=NULL WHERE id=$1", [job.id]);
    expect((await jobs.view(await jobs.row(job.id))).resumable).toBe(true);
    const ready = await jobs.execute(job.id, { read: async () => [source], synthesize: async () => null });
    expect(ready.state).toBe("approval");
  });
});
