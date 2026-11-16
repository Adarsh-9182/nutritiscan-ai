"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { consumeRun, verifiedArtifactBlob } from "@/lib/agent-runtime/client";
import { PLUGINS, RESEARCH_AGENT, RunRequestSchema, type AgentDefinition, type RunEvent, type RunRequest } from "@/lib/agent-runtime/contracts";
import { JobViewSchema, type JobView } from "@/lib/agent-runtime/jobs-contracts";
import { planResearch } from "@/lib/agent-runtime/plan";
import { SYNTHETIC_CASE_CHOICES } from "@/lib/agent-runtime/synthetic-history";
import { useAgentDefinitions } from "@/lib/agent-runtime/store";
import { removeSavedRun, saveRun, updateSavedRun, useSavedRuns, type SavedRun } from "@/lib/agent-runtime/history";
import ResearchBrief from "./research-brief";
import { useHydrated } from "@/lib/memory/store";

type Status = "planned" | "running" | "interrupted" | "failed" | "cancelled" | "approved" | SavedRun["status"];
type Task = Omit<SavedRun, "status" | "artifact"> & { status: Status; artifact?: SavedRun["artifact"]; jobId?: string; resumable?: boolean };
const LABELS: Record<Status, string> = { planned: "Plan ready", running: "Working", interrupted: "Ready to resume", failed: "Needs attention", cancelled: "Stopped", approval: "Ready for review", approved: "Export already approved", completed: "Download initiated", rejected: "Export rejected" };
const message = (error: unknown) => error instanceof Error ? error.message : "The task could not finish. Please try again.";

async function jobAction(action: string, id?: string, extra: Record<string, unknown> = {}, signal?: AbortSignal): Promise<JobView> {
  const response = await fetch("/api/agents/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...(id ? { id } : {}), ...extra }), signal });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "The saved task could not be updated.");
  return JobViewSchema.parse(body.job);
}

function fromJob(job: JobView): Task {
  return { id: job.id, jobId: job.id, resumable: job.resumable, createdAt: job.createdAt, ...job.snapshot,
    steps: job.snapshot.steps.map((step) => job.state !== "running" && step.status === "running"
      ? { ...step, status: job.state === "cancelled" ? "cancelled" as const : "failed" as const, detail: "This step did not complete" } : step),
    status: job.state === "queued" ? "planned" : job.state === "completed" ? "approved" : job.state === "running" && job.resumable ? "interrupted" : job.state };
}

/** Task conversations use the same bounded runtime and approval contract as Studio. */
export default function TaskChat() {
  const hydrated = useHydrated();
  if (!hydrated) return <p className="p-5 text-sm">Loading your tasks…</p>;
  return <TaskConversation />;
}

function TaskConversation() {
  const agents = useAgentDefinitions();
  const saved = useSavedRuns();
  const [agent, setAgent] = useState<AgentDefinition>(() => agents[0] ?? RESEARCH_AGENT);
  const [input, setInput] = useState("");
  const [searchTerms, setSearchTerms] = useState("");
  const [historyCase, setHistoryCase] = useState<(typeof SYNTHETIC_CASE_CHOICES)[number]["id"]>("case-a");
  const [accessKey, setAccessKey] = useState("owner-a");
  const [task, setTask] = useState<Task | null>(null);
  const [retain, setRetain] = useState(false);
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const exportLock = useRef(false);
  const stopping = useRef(false);
  const jobId = useRef<string | undefined>(undefined);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; controller.current?.abort(); }; }, []);

  const loadJobs = async () => {
    try {
      const response = await fetch("/api/agents/jobs", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Saved tasks could not be loaded.");
      if (alive.current) setJobs(JobViewSchema.array().max(10).parse(body.jobs));
    } catch (cause) { if (alive.current) setError(message(cause)); }
  };

  const adopt = (job: JobView) => {
    if (!alive.current) return;
    jobId.current = job.id;
    setTask(fromJob(job));
    setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
    if (job.snapshot.message) setError(job.snapshot.message);
    if (job.state === "completed") setNotice("This server export was already approved. No new download was started.");
  };

  useEffect(() => {
    if (!task?.jobId || (!busy && task.status !== "running")) return;
    let active = true;
    let polling = false;
    const id = task.jobId;
    const timer = window.setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const response = await fetch("/api/agents/jobs", { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json();
        const listed = JobViewSchema.array().max(10).parse(body.jobs);
        const current = listed.find((job) => job.id === id);
        if (active && current) adopt(current);
      } catch { /* The execution response reports errors; a missed poll is retried. */ }
      finally { polling = false; }
    }, 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, [task?.jobId, task?.status, busy]);

  const request = (): RunRequest | null => {
    const parsed = RunRequestSchema.safeParse({ agent, task: input, ...(searchTerms.trim() ? { searchTerms: searchTerms.trim() } : {}), ...(agent.plugins.includes("history") ? { history: { caseId: historyCase, accessKey } } : {}) });
    if (!parsed.success) { setError("Enter a public research question between 3 and 300 characters, with at least one source enabled."); return null; }
    return parsed.data;
  };
  const preview = () => {
    if (controller.current || exportLock.current || stopping.current) return;
    const next = request();
    if (!next) return;
    jobId.current = undefined;
    setError(""); setNotice("Plan only: no sources have been contacted.");
    setTask({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), request: next, plan: planResearch(next).stages, steps: [], status: "planned" });
  };
  const receive = (event: RunEvent) => {
    setTask((current) => {
      if (!current) return current;
      if (event.type === "started") return { ...current, id: event.runId, createdAt: event.at, plan: event.plan };
      if (event.runId !== current.id) return current;
      if (event.type === "step") return { ...current, steps: [...current.steps.filter((step) => step.id !== event.id), event] };
      if (event.type === "approval") return { ...current, artifact: event.artifact, status: "approval" };
      return { ...current, status: event.type === "failed" ? "failed" : "cancelled", steps: current.steps.map((step) => step.status === "running" ? { ...step, status: event.type === "failed" ? "failed" : "cancelled" } : step) };
    });
    if (event.type === "failed") setError(event.message);
  };

  const execute = async (existing?: JobView, planned?: RunRequest) => {
    if (controller.current || exportLock.current || stopping.current) return;
    const next = existing?.snapshot.request ?? planned ?? request();
    if (!next) return;
    const abort = new AbortController(); controller.current = abort;
    jobId.current = existing?.id;
    setBusy(true); setError(""); setNotice("");
    setTask(existing ? { ...fromJob(existing), status: "running", artifact: undefined } : { id: crypto.randomUUID(), createdAt: new Date().toISOString(), request: next, plan: [], steps: [], status: "running" });
    try {
      if (existing || retain) {
        const job = existing ?? await jobAction("create", undefined, { request: next }, abort.signal);
        if (abort.signal.aborted) return;
        adopt(job);
        setTask((current) => current ? { ...current, status: "running", artifact: undefined } : current);
        const result = await jobAction("resume", job.id, {}, abort.signal);
        if (!abort.signal.aborted) adopt(result);
      } else {
        const response = await fetch("/api/agents/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next), signal: abort.signal });
        await consumeRun(response, (event) => { if (!abort.signal.aborted && alive.current) receive(event); });
      }
    } catch (cause) {
      if (alive.current) {
        setError(abort.signal.aborted ? "Stopped waiting. Refresh saved tasks to check any retained server progress." : message(cause));
        setTask((current) => current ? { ...current, status: abort.signal.aborted ? "cancelled" : "failed", artifact: undefined,
          steps: current.steps.map((step) => step.status === "running" ? { ...step, status: abort.signal.aborted ? "cancelled" : "failed" } : step) } : current);
      }
    } finally { if (controller.current === abort) controller.current = null; if (alive.current && !stopping.current) setBusy(false); }
  };

  const stop = async () => {
    if (stopping.current) return;
    stopping.current = true;
    controller.current?.abort();
    try { if (jobId.current) adopt(await jobAction("stop", jobId.current)); }
    catch (cause) { if (alive.current) setError(message(cause)); }
    finally { stopping.current = false; if (alive.current) setBusy(false); }
  };
  const download = async () => {
    if (!task?.artifact || task.status !== "approval" || exportLock.current || controller.current) return;
    exportLock.current = true; setExporting(true); setError("");
    try {
      const blob = await verifiedArtifactBlob(task.artifact);
      const url = URL.createObjectURL(blob);
      try {
        if (task.jobId) await jobAction("approve", task.jobId, { sha256: task.artifact.sha256 });
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = task.artifact.filename;
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 15000); }
      const receipt = { filename: task.artifact.filename, sha256: task.artifact.sha256, bytes: blob.size, at: new Date().toISOString() };
      setTask({ ...task, status: "completed", receipt });
      setNotice("File verified; browser download initiated. A device save cannot be confirmed here.");
      try { updateSavedRun(task.id, "completed", receipt); } catch { setNotice("Download initiated, but the saved receipt could not be updated."); }
    } catch (cause) { setError(message(cause)); }
    finally { exportLock.current = false; setExporting(false); }
  };
  const reject = async () => {
    if (!task || exportLock.current || controller.current) return;
    exportLock.current = true; setExporting(true);
    try {
      if (task.jobId) await jobAction("reject", task.jobId);
      setTask({ ...task, status: "rejected" }); setNotice("Export rejected. No download started.");
      updateSavedRun(task.id, "rejected");
    } catch (cause) { setError(message(cause)); }
    finally { exportLock.current = false; setExporting(false); }
  };
  const save = () => {
    if (!task?.artifact || task.jobId || !["approval", "completed", "rejected"].includes(task.status)) return;
    try {
      saveRun({ id: task.id, createdAt: task.createdAt, request: task.request, plan: task.plan, steps: task.steps, artifact: task.artifact, status: task.status as SavedRun["status"], receipt: task.receipt });
      setNotice("Result saved on this device. Reopen it from Saved results.");
    } catch (cause) { setError(message(cause)); }
  };
  const remoteRunning = Boolean(task?.jobId && task.status === "running");
  const locked = busy || exporting || remoteRunning;
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="t-label text-[var(--emerald)]">PUBLIC RESEARCH WORKSPACE</p><h1 className="mt-2 text-xl font-semibold">Give your agent a task.</h1></div><Link href="/agents" className="btn-ghost rounded-lg border border-[var(--border)] px-3 py-2 text-xs">Configure agents ↗</Link></div>
      <p className="mb-5 text-xs leading-6 text-[var(--text-dim)]">Research published sources, inspect the work, then review a brief. Your health profile, meals and other conversations are not included in research tasks.</p>
      <details className="mb-5 rounded-xl border border-[var(--border)] p-4"><summary className="cursor-pointer text-sm">Saved results and server tasks</summary>
        <ul className="mt-3 space-y-2">{saved.map((run) => <li key={run.id} className="flex gap-2"><button disabled={locked} onClick={() => { jobId.current = undefined; setTask(run); setError(""); setNotice("Saved result reopened; sources have not been refreshed."); }} className="min-w-0 flex-1 truncate text-left text-xs text-[var(--emerald)]">{run.request.task}</button><button disabled={locked} onClick={() => { try { removeSavedRun(run.id); } catch (cause) { setError(message(cause)); } }} aria-label={`Remove saved result: ${run.request.task}`} className="text-xs text-[var(--text-dim)]">Remove</button></li>)}</ul>
        {!saved.length && <p className="mt-3 text-xs text-[var(--text-dim)]">Save a reviewed result to reopen it here.</p>}
        <button disabled={locked} onClick={() => void loadJobs()} className="btn-ghost mt-3 rounded-lg border border-[var(--border)] px-3 py-2 text-xs">Refresh server tasks</button>
        <ul className="mt-3 space-y-3">{jobs.map((job) => <li key={job.id} className="rounded-lg bg-[var(--surface)] p-3"><p className="break-words text-xs">{job.snapshot.request.task} · {job.state}</p><div className="mt-2 flex gap-3"><button disabled={locked} onClick={() => { setError(""); setNotice(""); adopt(job); }} className="text-xs text-[var(--emerald)]">Open task</button>{job.resumable && <button disabled={locked} onClick={() => void execute(job)} className="text-xs text-[var(--emerald)]">Resume task</button>}<button disabled={locked} onClick={async () => { try { const response = await fetch("/api/agents/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id: job.id }) }); if (!response.ok) throw new Error("Task could not be deleted."); setJobs((current) => current.filter((item) => item.id !== job.id)); if (task?.jobId === job.id) { setTask(null); jobId.current = undefined; } } catch (cause) { setError(message(cause)); } }} className="text-xs text-[var(--text-dim)]">Delete</button></div></li>)}</ul>
      </details>
      {task && <section aria-label="Task conversation" className="space-y-5">
        <div className="ml-6 rounded-2xl bg-[var(--surface)] px-4 py-3"><p className="mb-2 t-label text-[var(--text-dim)]">YOU</p><p className="whitespace-pre-wrap break-words text-sm">{task.request.task}</p></div>
        <div><p role="status" className="mb-3 t-label text-[var(--emerald)]">{task.request.agent.name} · {LABELS[task.status]}</p>
          <p aria-label="Public search query" className="mb-4 break-words text-xs leading-6 text-[var(--text-dim)]">Public search terms: <span className="font-mono">{task.request.searchTerms ?? task.request.task}</span>. Only enabled source tools receive this query. The question and retrieved text are used to prepare the brief.</p>
          {!!task.plan.length && <details open={task.status === "planned"} className="mb-4 rounded-xl border border-[var(--border)] p-4"><summary className="cursor-pointer text-sm">Task plan</summary><ol className="mt-3 list-inside list-decimal space-y-2 text-xs leading-5 text-[var(--text-muted)]">{task.plan.map((stage, i) => <li key={i}>{stage}</li>)}</ol></details>}
          {!!task.steps.length && <ol aria-label="Tool activity" className="mb-5 space-y-2">{task.steps.map((step) => <li key={step.id} className="rounded-xl border border-[var(--border)] px-4 py-3"><p className="text-xs font-medium">{step.label} · {step.status}</p>{step.detail && <p className="mt-1 text-xs leading-5 text-[var(--text-dim)]">{step.detail}</p>}</li>)}</ol>}
          {task.status === "planned" && <button disabled={locked} onClick={() => void execute(jobs.find((job) => job.id === task.jobId), task.request)} className="btn-primary rounded-lg px-4 py-2 text-sm">Run this plan</button>}
          {task.jobId && task.resumable && task.status !== "planned" && <button disabled={locked} onClick={() => void execute(jobs.find((job) => job.id === task.jobId), task.request)} className="btn-primary rounded-lg px-4 py-2 text-sm">Resume this task</button>}
          {!task.jobId && ["failed", "cancelled"].includes(task.status) && <button disabled={locked} onClick={() => void execute(undefined, task.request)} className="btn-primary rounded-lg px-4 py-2 text-sm">Retry this task</button>}
          {task.artifact && <><ResearchBrief key={task.id} artifact={task.artifact} question={task.request.task} /><details className="mt-4 rounded-xl border border-[var(--border)] p-4"><summary className="cursor-pointer text-sm">Review exact export</summary><pre aria-label="Export preview" className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs">{task.artifact.content}</pre></details><div className="mt-4 flex flex-wrap gap-3">{task.status === "approval" && <><button disabled={locked} onClick={() => void download()} className="btn-primary rounded-lg px-4 py-2 text-sm">Approve & download</button><button disabled={locked} onClick={() => void reject()} className="btn-ghost rounded-lg border border-[var(--border)] px-4 py-2 text-sm">Reject export</button></>}{!task.jobId && <button disabled={locked} onClick={save} className="btn-ghost rounded-lg border border-[var(--border)] px-4 py-2 text-sm">Save result on this device</button>}</div>{task.receipt && <p className="mt-3 break-all text-xs text-[var(--text-dim)]">Receipt: {task.receipt.filename} · {task.receipt.bytes} bytes · {task.receipt.sha256}</p>}</>}
        </div>
      </section>}
      {error && <p role="alert" className="mt-4 rounded-xl border border-[var(--rose)] p-3 text-sm">{error}</p>}
      {notice && <p role="status" className="mt-4 text-xs leading-5 text-[var(--text-dim)]">{notice}</p>}
    </div>
    <form onSubmit={(event) => { event.preventDefault(); void execute(); }} className="shrink-0 space-y-3 border-t border-[var(--border)] bg-[var(--bg)] p-4">
      <div className="flex flex-wrap gap-3"><label className="text-xs">Agent<select aria-label="Task agent" disabled={locked} value={agent.id} onChange={(event) => setAgent(agents.find((item) => item.id === event.target.value) ?? RESEARCH_AGENT)} className="ml-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2">{agents.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="text-xs">Depth<select aria-label="Task depth" disabled={locked} value={agent.depth ?? "standard"} onChange={(event) => setAgent({ ...agent, depth: event.target.value as "quick" | "standard" })} className="ml-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2"><option value="quick">Quick</option><option value="standard">Standard</option></select></label></div>
      <fieldset disabled={locked} className="flex flex-wrap gap-x-4 gap-y-2 text-xs"><legend className="mb-2 text-[var(--text-dim)]">Permitted sources</legend>{PLUGINS.filter((plugin) => plugin.id !== "artifact").map((plugin) => <label key={plugin.id} className="flex items-center gap-2"><input type="checkbox" checked={agent.plugins.includes(plugin.id)} onChange={() => setAgent({ ...agent, plugins: agent.plugins.includes(plugin.id) ? agent.plugins.filter((id) => id !== plugin.id) : [...agent.plugins, plugin.id] })} />{plugin.name}</label>)}<span className="text-[var(--text-dim)]">Export: asks approval</span></fieldset>
      <label className="flex items-start gap-2 text-[11px] leading-5 text-[var(--text-dim)]"><input type="checkbox" disabled={locked} checked={retain} onChange={(event) => setRetain(event.target.checked)} className="mt-1" /><span>Save encrypted server checkpoints for recovery. Stores this question, settings, sources and result for 7 days, accessible through this browser. Work resumes manually. Turning this off does not delete saved tasks.</span></label>
      <textarea aria-label="Research task" maxLength={300} disabled={locked} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Compare published evidence about sleep duration and diabetes…" rows={2} className="w-full resize-none rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-sm focus-ring" />
      <label className="block text-xs text-[var(--text-dim)]">Public search terms (optional)<input disabled={locked} value={searchTerms} onChange={(event) => setSearchTerms(event.target.value)} maxLength={300} placeholder="For example: sleep duration diabetes adults" aria-describedby="search-terms-help" className="mt-2 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm focus-ring" /></label>
      {agent.plugins.includes("history") && <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs text-[var(--text-dim)]">Synthetic record<select aria-label="Synthetic record" disabled={locked} value={historyCase} onChange={(event) => { const choice = SYNTHETIC_CASE_CHOICES.find((item) => item.id === event.target.value); if (!choice) return; setHistoryCase(choice.id); setAccessKey(choice.accessKey); }} className="mt-2 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm">{SYNTHETIC_CASE_CHOICES.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></label><label className="text-xs text-[var(--text-dim)]">Synthetic access key<input aria-label="Synthetic access key" disabled={locked} value={accessKey} onChange={(event) => setAccessKey(event.target.value)} maxLength={40} className="mt-2 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm" /></label></div>}
      <p id="search-terms-help" className="text-[11px] leading-5 text-[var(--text-dim)]">Leave out names and personal details. If blank, your question becomes the public query. Review the exact query with Plan only before running.</p>
      <div className="flex justify-end gap-2">{busy || remoteRunning ? <button type="button" onClick={() => void stop()} className="btn-ghost rounded-lg border border-[var(--border)] px-4 py-2 text-sm">Stop task</button> : <><button type="button" disabled={locked} onClick={preview} className="btn-ghost rounded-lg border border-[var(--border)] px-4 py-2 text-sm">Plan only</button><button type="submit" disabled={locked} className="btn-primary rounded-lg px-4 py-2 text-sm">Run task</button></>}</div>
    </form>
  </div>;
}
