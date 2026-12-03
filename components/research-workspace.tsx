"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { ArrowUp, BookOpen, ChevronRight, Copy, Download, FlaskConical, HeartPulse, History, Lightbulb, LoaderCircle, Moon, PanelLeft, Plus, Search, SlidersHorizontal, Square, Sun, Trash2, X } from "lucide-react";
import type { AgentSource } from "@/lib/agent-runtime/contracts";
import type { ResearchReply, ResearchRequest } from "@/lib/research/contracts";
import { consumeResearch, readResearch, researchHistory, includedRecords, researchExport, researchTimestamp, saveResearch, type ResearchThread, type ResearchTurn } from "@/lib/research/client";
import { researchBackup, mergeResearchBackup, type ResearchBackup } from "@/lib/research/backup";
import { includedSourcesRis } from "@/lib/research/references";
import { ResearchProjects, ResearchProjectTitle } from "./research-projects";
import { ResearchCloud } from "./research-cloud";
import { ResearchBrief } from "./research-evidence-brief";
import { ResearchProtocol } from "./research-protocol";
import { createStudyProtocol, StudyProtocolSchema, type StudyProtocol } from "@/lib/research/protocol";
import { EvidenceBriefSchema, type EvidenceBrief } from "@/lib/research/brief";
import { ResearchStudyContext } from "./research-study-context";
import { studyScopeText, type StudyScope } from "@/lib/research/study-context";
import { ResearchEvidence } from "./research-evidence";
import { ResearchSourceReview } from "./research-source-review";
import { SourceReviewSchema, sourceReviewCsv, type SourceReview } from "@/lib/research/source-review";
import AccountControls from "./account-controls";
import { PlanUpsell } from "./plan-cards";

const MODES = [{ id: "evidence", label: "Evidence review", icon: BookOpen }, { id: "hypotheses", label: "Develop hypotheses", icon: Lightbulb }, { id: "study-plan", label: "Plan a study", icon: FlaskConical }] as const;
const EXAMPLES = [
  { title: "Investigate disease biology", text: "What human evidence links insulin resistance with cellular senescence?", mode: "evidence" },
  { title: "Develop a testable hypothesis", text: "Develop testable hypotheses about metabolic dysfunction and age-related inflammation.", mode: "hypotheses" },
  { title: "Plan reproducible research", text: "Plan an independent replication study of DNA methylation aging biomarkers.", mode: "study-plan" },
] as const;
const messageOf = (e: unknown) => e instanceof Error ? e.message : "Research could not be completed. Please retry.";
const subscribeHydration = () => () => {};
const THEME_KEY = "ns-research-theme";
function initialTheme(): "light" | "dark" {
  try { return typeof window !== "undefined" && localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"; }
  catch { return "dark"; }
}
function initialResearch() {
  const empty = { threads: [] as ResearchThread[], activeId: null as string | null, notice: "" };
  if (typeof window === "undefined") return empty;
  try { return { ...readResearch(), notice: "" }; }
  catch { return { ...empty, notice: "Saved research could not be loaded. New work can continue in this tab." }; }
}

export default function ResearchWorkspace() {
  const [theme, setTheme] = useState(initialTheme);
  const [initial] = useState(initialResearch);
  const [threads, setThreads] = useState<ResearchThread[]>(initial.threads);
  const [activeId, setActiveId] = useState<string | null>(initial.activeId);
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [rail, setRail] = useState(false);
  const [input, setInput] = useState("");
  const initialRequest = initial.threads.find((t) => t.id === initial.activeId)?.turns.at(-1)?.request;
  const [mode, setMode] = useState<ResearchRequest["mode"]>(initialRequest?.mode ?? "evidence");
  const [query, setQuery] = useState(() => { const t = initial.threads.find((t) => t.id === initial.activeId); return t?.turns.at(-1)?.request.searchMode === "manual" ? t.query : ""; });
  const [newScope, setNewScope] = useState<StudyScope>({});
  const [recordIds, setRecordIds] = useState<string[]>([]);
  const [enabled, setEnabled] = useState<ResearchRequest["sources"]>(initialRequest?.sources ?? ["pubmed", "trials"]);
  const [busy, setBusy] = useState(false);
  const [briefTurn, setBriefTurn] = useState<string | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [notice, setNotice] = useState(initial.notice);
  const [inspected, setInspected] = useState<{ source: AgentSource; quote?: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const snapshot = useRef<ResearchThread[]>(initial.threads);
  const end = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const thread = threads.find((t) => t.id === activeId);

  const scope = thread ? thread.studyScope ?? {} : newScope;
  const availableRecords = includedRecords(thread).filter((source) => enabled.includes(source.kind === "paper" ? "pubmed" : "trials"));
  const selectedIds = recordIds.filter((id) => availableRecords.some((source) => source.id === id));

  function editScope(value: StudyScope) {
    if (locked.current) return;
    if (thread) update(thread.id, (current) => ({ ...current, studyScope: value, updatedAt: researchTimestamp() }));
    else setNewScope(value);
  }

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end", behavior: "auto" }); }, [activeId, thread?.turns.length, busy]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setRail(false); setInspected(null); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);

  function persist(next: ResearchThread[], selected: string | null) {
    snapshot.current = next; setThreads(next);
    try { saveResearch(next, selected); }
    catch { setNotice("Your work is open in this tab but could not be saved on this device. Export it or delete an older research conversation before closing."); }
  }
  function update(id: string, change: (value: ResearchThread) => ResearchThread) { persist(snapshot.current.map((t) => t.id === id ? change(t) : t), id); }
  function resetComposer(target?: ResearchThread) {
    const last = target?.turns.at(-1)?.request;
    setNewScope({}); setRecordIds([]); setInput(""); setInspected(null); setSteps([]);
    setMode(last?.mode ?? "evidence"); setEnabled(last?.sources ?? ["pubmed", "trials"]);
    setQuery(last?.searchMode === "manual" ? last.query : "");
  }
  function open(t: ResearchThread) {
    if (locked.current) return;
    resetComposer(t); setActiveId(t.id); setRail(false); persist(snapshot.current, t.id);
  }
  function newConversation() {
    if (locked.current) return;
    resetComposer(); setActiveId(null); setRail(false); persist(snapshot.current, null); composer.current?.focus();
  }
  async function send(text: string, retry?: ResearchTurn, repeatRequest?: ResearchTurn["request"]): Promise<void> {
    if (locked.current || text.trim().length < 3) return;
    if (!retry && !repeatRequest && !enabled.length) { setNotice("Choose at least one public source in Research settings."); return; }
    let current = snapshot.current.find((t) => t.id === activeId);
    if (retry && current?.turns.at(-1)?.id !== retry.id) return;
    // Investigator-authored work stays attached to its original source snapshot.
    // A fresh search is a new turn rather than a replacement for that work.
    if (retry?.protocol || retry?.briefs?.length || retry?.sourceReviews?.length) return send(text, undefined, retry.request);
    if (!current && snapshot.current.length >= 8) { setNotice("You have eight saved research conversations. Export and delete an older one before starting another."); return; }
    if (current && !retry && current.turns.length >= 12) { setNotice("This conversation has reached twelve questions. Start a new research conversation to keep context focused."); return; }
    locked.current = true; setBusy(true); setNotice(""); setSteps([]); setInput(""); setInspected(null);
    const abort = new AbortController(); controller.current = abort;
    const requestedAt = researchTimestamp();
    if (!current) current = { id: crypto.randomUUID(), title: text.slice(0, 160), query: query.trim(), updatedAt: requestedAt, studyScope: newScope, turns: [] };
    const id = current.id;
    const request = repeatRequest ?? retry?.request ?? { message: text.trim(), query: query.trim(), searchMode: query.trim() ? "manual" as const : "auto" as const, mode, sources: enabled,
      ...(studyScopeText(scope) ? { studyScope: { ...scope } } : {}),
      ...(selectedIds.length ? { selectedRecordIds: selectedIds } : {}),
    };
    const turn: ResearchTurn = { id: retry?.id ?? crypto.randomUUID(), request, phase: "working", reply: null };
    const previous = retry ? current.turns.slice(0, -1) : current.turns;
    const history = researchHistory(previous, request);
    setRecordIds([]);
    current = { ...current, query: request.query, updatedAt: requestedAt, turns: retry ? [...previous, turn] : [...current.turns, turn] };
    setActiveId(id); setQuery(request.query);
    persist(snapshot.current.some((t) => t.id === id) ? snapshot.current.map((t) => t.id === id ? current! : t) : [current, ...snapshot.current], id);
    const finish = (patch: Partial<ResearchTurn>) => { const finishedAt = researchTimestamp(); update(id, (t) => ({ ...t, updatedAt: finishedAt, turns: t.turns.map((v) => v.id === turn.id ? { ...v, ...patch } : v) })); };
    let result: ResearchReply | null = null;
    try {
      const response = await fetch("/api/research/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...request, history }), signal: abort.signal });
      await consumeResearch(response, (event) => {
        if (event.type === "step") setSteps((s) => [...s, event.text]);
        if (event.type === "error") throw new Error(event.error);
        if (event.type === "result") result = event.result;
      });
      abort.signal.throwIfAborted();
      if (!result) throw new Error("The research run ended without a result.");
      finish({ phase: "done", reply: result, error: undefined });
    } catch (e) { finish({ phase: abort.signal.aborted ? "stopped" : "failed", error: abort.signal.aborted ? "Research stopped. Retry to perform a fresh search." : messageOf(e), reply: null }); }
    finally { locked.current = false; setBusy(false); controller.current = null; }
  }
  function submit(e: FormEvent) { e.preventDefault(); void send(input); }
  function changeTheme(value: "light" | "dark") {
    setTheme(value);
    try { localStorage.setItem(THEME_KEY, value); }
    catch { setNotice("Theme changed for this tab. This device could not save your theme preference."); }
  }
  function remove(id: string) { if (locked.current) return; const next = snapshot.current.filter((t) => t.id !== id); const selected = activeId === id ? null : activeId; persist(next, selected); if (!selected) { resetComposer(); setActiveId(null); } }
  function reviewSource(turnId: string, sourceId: string, value: { decision: SourceReview["decision"]; note: string } | null) {
    if (locked.current || !activeId) return;
    const current = snapshot.current.find((t) => t.id === activeId)?.turns.find((t) => t.id === turnId);
    if (current?.phase !== "done" || !current.reply?.sources.some((s) => s.id === sourceId)) return;
    const updatedAt = new Date(researchTimestamp()).toISOString();
    const review = value ? SourceReviewSchema.parse({ ...value, sourceId, updatedAt }) : null;
    update(activeId, (t) => ({ ...t, updatedAt: researchTimestamp(), turns: t.turns.map((v) => v.id === turnId ? { ...v, sourceReviews: [...(v.sourceReviews ?? []).filter((r) => r.sourceId !== sourceId), ...(review ? [review] : [])], ...(v.protocol ? { protocol: { ...v.protocol, reviewedAt: null } } : {}) } : v) }));
  }
  async function buildBrief(turnId: string) {
    if (locked.current || !activeId) return;
    const id = activeId;
    const turn = snapshot.current.find((t) => t.id === id)?.turns.find((t) => t.id === turnId);
    if (!turn?.reply || turn.phase !== "done" || (turn.briefs?.length ?? 0) >= 2) return;
    const sourceIds = turn.reply.sources.filter((s) => turn.sourceReviews?.some((r) => r.sourceId === s.id && r.decision === "include")).map((s) => s.id);
    if (!sourceIds.length || sourceIds.length > 6) return;
    locked.current = true; setBusy(true); setBriefTurn(turnId); setNotice("");
    const abort = new AbortController(); controller.current = abort;
    try {
      const response = await fetch("/api/research/brief", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: turn.request.message, sourceIds, studyScope: turn.request.studyScope }), signal: abort.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Brief could not finish. Retry later.");
      const brief = EvidenceBriefSchema.parse(body);
      abort.signal.throwIfAborted();
      if (brief.question !== turn.request.message || studyScopeText(brief.studyScope) !== studyScopeText(turn.request.studyScope) || brief.selectedIds.length !== sourceIds.length || brief.selectedIds.some((sourceId) => !sourceIds.includes(sourceId))) throw new Error("Brief selection did not match this question. Existing work is unchanged.");
      update(id, (t) => ({ ...t, updatedAt: researchTimestamp(), turns: t.turns.map((v) => v.id === turnId ? { ...v, briefs: [...(v.briefs ?? []), brief] } : v) }));
    } catch (e) { setNotice(abort.signal.aborted ? "Brief generation stopped. Saved versions are unchanged." : messageOf(e)); }
    finally { locked.current = false; setBusy(false); setBriefTurn(null); controller.current = null; }
  }
  function editBrief(turnId: string, briefId: string, patch: Pick<EvidenceBrief, "title" | "notes" | "reviewedAt">) {
    if (locked.current || !activeId) return;
    update(activeId, (t) => ({ ...t, updatedAt: researchTimestamp(), turns: t.turns.map((v) => v.id === turnId ? { ...v, briefs: v.briefs?.map((b) => b.id === briefId ? EvidenceBriefSchema.parse({ ...b, ...patch }) : b) } : v) }));
  }
  function createProtocol(turnId: string) {
    if (locked.current || !activeId) return;
    const turn = snapshot.current.find((t) => t.id === activeId)?.turns.find((t) => t.id === turnId);
    if (!turn?.reply || turn.phase !== "done" || turn.protocol) return;
    const ids = turn.reply.sources.filter((source) => turn.sourceReviews?.some((review) => review.sourceId === source.id && review.decision === "include")).map((source) => source.id);
    try {
      const protocol = createStudyProtocol(turn.request.message, ids, turn.reply, turn.request.studyScope);
      update(activeId, (t) => ({ ...t, updatedAt: researchTimestamp(), turns: t.turns.map((v) => v.id === turnId ? { ...v, protocol } : v) }));
    } catch { setNotice("Choose valid included sources from this question before creating a protocol."); }
  }
  function editProtocol(turnId: string, patch: Partial<Pick<StudyProtocol, "title" | "fields" | "sourceIds" | "reviewedAt">>) {
    if (locked.current || !activeId) return;
    const turn = snapshot.current.find((t) => t.id === activeId)?.turns.find((t) => t.id === turnId);
    if (!turn?.protocol || !turn.reply || turn.phase !== "done") return;
    if (patch.sourceIds?.some((id) => !turn.sourceReviews?.some((review) => review.sourceId === id && review.decision === "include"))) return;
    try {
      const protocol = StudyProtocolSchema.parse({ ...turn.protocol, ...patch, updatedAt: new Date().toISOString() });
      update(activeId, (t) => ({ ...t, updatedAt: researchTimestamp(), turns: t.turns.map((v) => v.id === turnId ? { ...v, protocol } : v) }));
    } catch { setNotice("The protocol change could not be saved. Keep each section under 2,000 characters and retain at least one source."); }
  }
  function deleteBrief(turnId: string, briefId: string) {
    if (locked.current || !activeId) return;
    update(activeId, (t) => ({ ...t, updatedAt: researchTimestamp(), turns: t.turns.map((v) => v.id === turnId ? { ...v, briefs: v.briefs?.filter((b) => b.id !== briefId) } : v) }));
  }
  function restoreBackup(backup: ResearchBackup) {
    if (locked.current) throw new Error("Wait for research to finish before importing.");
    const merged = mergeResearchBackup(snapshot.current, backup);
    // Commit device storage before changing UI, so quota failures leave current work intact.
    saveResearch(merged.threads, activeId);
    snapshot.current = merged.threads; setThreads(merged.threads);
    setNotice(`${merged.added} conversations imported. Existing work was preserved. Imported source content has not been revalidated.`);
  }
  function exportBackup() {
    try { download(researchBackup(snapshot.current), "nutritiscan-research-backup.json", "application/json;charset=utf-8"); }
    catch (e) { setNotice(messageOf(e)); }
  }
  async function copy(request: ResearchTurn["request"], reply: ResearchReply, reviews?: SourceReview[], importedAt?: string, protocol?: StudyProtocol) { try { await navigator.clipboard.writeText(researchExport(request, reply, reviews, importedAt, protocol)); setNotice("Research draft copied with sources, limitations and researcher decisions."); } catch { setNotice("Copy is unavailable in this browser. Use Export research instead."); } }
  function download(content: string, filename: string, type: string) {
    try {
      const url = URL.createObjectURL(new Blob([content], { type }));
      const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Research export prepared; browser download requested.");
    } catch { setNotice("The browser could not prepare the research export."); }
  }

  if (!hydrated) return <div className="ns-research-theme grid h-[100svh] place-items-center text-sm text-[var(--text-dim)]">Loading research conversations…</div>;
  return <div data-research-theme={theme} className="ns-research-theme flex h-[100svh] flex-col overflow-hidden">
    <header className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border)] px-3 py-2.5 sm:gap-3 max-sm:flex-nowrap">
      <button type="button" className="btn-ghost grid h-9 w-9 shrink-0 place-items-center rounded-lg" aria-label="Show or hide research conversations" aria-expanded={rail} onClick={() => setRail(!rail)}><PanelLeft size={17} /></button>
      <Link href="/" aria-label="NutritiScan home" className="flex min-w-0 items-center gap-2 rounded-lg focus-ring"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[linear-gradient(135deg,var(--emerald),var(--cyan))] text-[var(--research-on-accent)]"><FlaskConical size={16} /></span><span className="hidden whitespace-nowrap text-[13px] font-semibold sm:inline">NutritiScan <span className="hidden font-normal text-[var(--text-dim)] sm:inline">/ Research</span></span></Link>
      <div role="group" aria-label="Research colour theme" className="ml-auto flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 max-sm:hidden">
        {([{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }] as const).map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-pressed={theme === value} onClick={() => changeTheme(value)} className={`flex min-h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors ${theme === value ? "bg-[var(--said)] text-[var(--text)]" : "text-[var(--text-dim)] hover:text-[var(--text)]"}`}><Icon size={12} aria-hidden />{label}</button>)}
      </div>
      <Link href="/download" aria-label="Download for Mac" className="btn-ghost flex h-9 items-center justify-center gap-1.5 rounded-full px-2.5 text-xs sm:px-3 max-sm:hidden"><Download size={15} /><span className="hidden sm:inline">Download for Mac</span></Link>
      <Link href="/chat" aria-label="Health chat" className="btn-ghost flex h-9 items-center justify-center gap-1.5 rounded-full px-2.5 text-xs sm:px-3 max-sm:ml-auto"><HeartPulse size={15} className="sm:hidden" /><span>Health chat</span></Link>
      <button type="button" aria-label="New research conversation" onClick={newConversation} disabled={busy} className="btn-ghost grid h-9 w-9 shrink-0 place-items-center rounded-lg disabled:opacity-40 max-sm:hidden"><Plus size={18} /></button>
      <AccountControls returnTo="/research" compactOnMobile />
    </header>
    <div className="relative flex min-h-0 flex-1">
      {rail && <><button type="button" aria-label="Close research conversations" onClick={() => setRail(false)} className="absolute inset-0 z-20 bg-black/60 lg:hidden" /><aside aria-label="Research conversations" className="ns-float ns-float-solid absolute bottom-3 left-3 top-3 z-30 flex w-[264px] max-w-[calc(100vw-24px)] shrink-0 flex-col overflow-y-auto p-4 lg:relative lg:inset-auto lg:m-3">
        <div className="mb-4 flex items-center justify-between"><p className="t-label text-[var(--text-dim)]">RESEARCH CONVERSATIONS</p><button type="button" aria-label="Close conversation history" onClick={() => setRail(false)} className="btn-ghost rounded p-1"><X size={15} /></button></div>
        <button type="button" onClick={newConversation} disabled={busy} className="mb-5 flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2.5 text-xs font-medium disabled:opacity-40"><Plus size={14} /> New research</button>
        <div className="max-h-[35svh] shrink-0 space-y-2 overflow-y-auto">{threads.map((t) => <div key={t.id} className={`group flex items-center rounded-xl border ${t.id === activeId ? "border-[var(--border-strong)] bg-[var(--surface)]" : "border-transparent"}`}><button type="button" disabled={busy} onClick={() => open(t)} className="min-w-0 flex-1 px-3 py-3 text-left"><span className="block truncate text-xs">{t.title}</span><span className="mt-1 block text-[10px] text-[var(--text-dim)]">{t.turns.length} questions · on this device</span></button><button type="button" disabled={busy} onClick={() => remove(t.id)} aria-label={`Delete research conversation: ${t.title}`} className="btn-ghost mr-1 rounded-lg p-2"><Trash2 size={13} /></button></div>)}{!threads.length && <p className="text-xs leading-6 text-[var(--text-dim)]">Your research conversations appear here. Health chats are kept separately.</p>}</div>
        <ResearchProjects threads={threads} disabled={busy} onExport={exportBackup} onImport={restoreBackup} />
        <ResearchCloud threads={threads} disabled={busy} onRestore={restoreBackup} />
        <div role="group" aria-label="Research colour theme" className="my-4 flex items-center justify-between gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] p-1 sm:hidden">{([{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }] as const).map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-pressed={theme === value} onClick={() => changeTheme(value)} className={`flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium ${theme === value ? "bg-[var(--said)] text-[var(--text)]" : "text-[var(--text-dim)]"}`}><Icon size={12} aria-hidden />{label}</button>)}</div>
        <PlanUpsell />
        <p className="mt-4 border-t border-[var(--border)] pt-4 text-[11px] leading-5 text-[var(--text-dim)]">Saved on this device, up to eight conversations. Selected research history goes to the model on follow-up. Your health profile is not included.</p>
      </aside></>}
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-8 sm:py-9">
            {thread && <ResearchProjectTitle key={thread.id} thread={thread} disabled={busy} onRename={(title) => update(thread.id, (t) => ({ ...t, title, updatedAt: researchTimestamp() }))} />}
            {!thread?.turns.length ? <section className="pb-6 pt-7 sm:pt-14">
              <div className="mb-6 grid h-14 w-14 place-items-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--emerald)]"><FlaskConical size={25} strokeWidth={1.5} /></div>
              <p className="t-label mb-3 text-[var(--emerald)]">YOUR HUMAN-BIOLOGY RESEARCH PARTNER</p>
              <h1 className="ns-hero-title max-w-lg text-3xl font-medium leading-tight tracking-tight sm:text-5xl">What should we<br /> investigate together?</h1>
              <p className="mt-5 max-w-lg text-sm leading-7 text-[var(--text-muted)]">Investigate a research question, review the sources, and turn your selected evidence into an editable working study protocol.</p>
              <ol aria-label="Research workflow" className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-[var(--text-dim)]"><li>01 · Ask a question</li><li>02 · Review and include sources</li><li>03 · Draft and export your protocol</li></ol><div className="mt-8 grid gap-3 sm:grid-cols-3">{EXAMPLES.map((ex) => <button key={ex.title} type="button" onClick={() => { setInput(ex.text); setMode(ex.mode); composer.current?.focus(); }} className="group rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)]"><span className="mb-3 flex items-start justify-between gap-2 text-xs font-medium">{ex.title}<ChevronRight size={14} className="shrink-0 text-[var(--emerald)]" /></span><span className="block text-xs leading-6 text-[var(--text-dim)]">{ex.text}</span></button>)}</div>
              <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-[var(--text-dim)]"><span className="flex items-center gap-1.5"><Search size={12} /> PubMed + ClinicalTrials.gov</span><span className="flex items-center gap-1.5"><History size={12} /> Research context stays together</span></div>
            </section> : <div className="space-y-9" aria-label="Research conversation">{thread.turns.map((turn, index) => <section key={turn.id} className="space-y-5">
              <div className="ml-8 rounded-2xl rounded-br-md border border-[var(--border)] bg-[var(--said)] px-5 py-4"><p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-[var(--text-dim)]">You · {MODES.find((m) => m.id === turn.request.mode)?.label}</p><p className="whitespace-pre-wrap break-words text-sm leading-7">{turn.request.message}</p></div>
              <div><div className="mb-4 flex items-center gap-2.5 text-xs font-medium"><span className="grid h-7 w-7 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--emerald)]"><FlaskConical size={14} /></span>NutritiScan Research<span className="ml-auto text-[10px] font-normal text-[var(--text-dim)]">{turn.reply?.model ?? (turn.phase === "working" ? "Researching" : "Public evidence")}</span></div>
                {turn.phase === "working" && <div role="status" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"><p className="flex items-center gap-2 text-xs text-[var(--emerald)]"><LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" />{steps.at(-1) ?? "Preparing your research question…"}</p>{steps.length > 1 && <details className="mt-3 text-xs text-[var(--text-dim)]"><summary className="cursor-pointer">View tool activity</summary><ol className="mt-2 space-y-2">{steps.slice(0, -1).map((s, i) => <li key={i}>{s}</li>)}</ol></details>}</div>}
                {turn.error && <div role="alert" className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-4 text-sm leading-6"><p>{turn.error}</p>{index === thread.turns.length - 1 && <button type="button" disabled={busy} onClick={() => void send(turn.request.message, turn)} className="mt-3 text-xs font-medium text-[var(--emerald)]">Retry question</button>}</div>}
                {turn.reply && <ResearchAnswer reply={turn.reply} onInspect={(source, quote) => setInspected({ source, quote })} onCopy={() => void copy(turn.request, turn.reply!, turn.sourceReviews, thread.importedAt, turn.protocol)} onExport={() => download(researchExport(turn.request, turn.reply!, turn.sourceReviews, thread.importedAt, turn.protocol), "nutritiscan-research.txt", "text/plain;charset=utf-8")} sourceReview={<ResearchSourceReview reply={turn.reply} reviews={turn.sourceReviews} disabled={busy} onReview={(sourceId, value) => reviewSource(turn.id, sourceId, value)} onInspect={(source) => setInspected({ source })} onExportReferences={() => download(includedSourcesRis(turn.reply!, turn.sourceReviews), "nutritiscan-included-sources.ris", "application/x-research-info-systems;charset=utf-8")} onExport={() => download(sourceReviewCsv(turn.request.message, turn.reply!, turn.sourceReviews), "nutritiscan-source-review.csv", "text/csv;charset=utf-8")} />} />}
                {turn.reply && <ResearchBrief turn={turn} disabled={busy} generating={briefTurn === turn.id} imported={Boolean(thread.importedAt)} onBuild={() => buildBrief(turn.id)} onEdit={(id, patch) => editBrief(turn.id, id, patch)} onDelete={(id) => deleteBrief(turn.id, id)} onInspect={(source, quote) => setInspected({ source, quote })} onDownload={download} onNotice={setNotice} />}
                {(studyScopeText(turn.request.studyScope) || turn.request.selectedRecordIds?.length) ? <details className="mt-3 text-xs">
                  <summary className="cursor-pointer">Study context used for this question</summary>
                  <p className="mt-2 whitespace-pre-wrap">{studyScopeText(turn.request.studyScope)}</p>
                  {turn.request.selectedRecordIds?.length ? <p className="mt-2">Requested earlier records · {turn.request.selectedRecordIds.join(", ")}</p> : null}
                  {turn.reply?.missingSelectedIds?.length ? <p role="status">Unavailable this run · {turn.reply.missingSelectedIds.join(", ")}</p> : null}
                </details> : null}
                {turn.reply && <ResearchProtocol turn={turn} disabled={busy} imported={Boolean(thread.importedAt)} onCreate={() => createProtocol(turn.id)} onEdit={(patch) => editProtocol(turn.id, patch)} onDownload={download} onNotice={setNotice} />}
                {turn.reply?.status === "sources-only" && index === thread.turns.length - 1 && <button type="button" disabled={busy} onClick={() => void send(turn.request.message, turn)} className="mt-4 rounded-lg border border-[var(--border)] px-3 py-2 text-xs text-[var(--emerald)] disabled:opacity-40">{turn.protocol ? "Repeat search, keep protocol" : turn.briefs?.length || turn.sourceReviews?.length ? "Repeat search, keep review" : "Retry research"}</button>}
                {turn.reply && index === thread.turns.length - 1 && <div className="mt-5 flex flex-wrap gap-2">{[{ label: "Challenge the hypothesis", mode: "hypotheses" as const, text: "Challenge the current explanation. Propose competing hypotheses and what evidence would falsify them." }, { label: "Plan an independent test", mode: "study-plan" as const, text: "Plan an independent replication test for the findings above, including confounders, controls and appropriate endpoints." }].map((f) => <button key={f.label} disabled={busy} type="button" onClick={() => { setMode(f.mode); setInput(f.text); composer.current?.focus(); }} className="rounded-full border border-[var(--border)] px-3 py-2 text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]">{f.label} →</button>)}</div>}
              </div>
            </section>)}</div>}
            <div ref={end} />
          </div>
        </div>
        <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-7">
          {notice && <p role="status" className="mb-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs leading-5">{notice}</p>}
          <ResearchStudyContext scope={scope} onEdit={editScope} records={availableRecords} selected={selectedIds} onSelect={setRecordIds} disabled={busy} />
          <form onSubmit={submit} className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-3 shadow-lg">
            <div className="mb-2 flex flex-wrap gap-1" aria-label="Research objective">{MODES.map(({ id, label, icon: Icon }) => <button type="button" key={id} disabled={busy} aria-pressed={mode === id} onClick={() => setMode(id)} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] ${mode === id ? "bg-[var(--said)] text-[var(--emerald)]" : "text-[var(--text-dim)]"}`}><Icon size={12} />{label}</button>)}</div>
            <label htmlFor="research-message" className="sr-only">Research message</label><textarea ref={composer} id="research-message" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) void send(input); } }} disabled={busy} maxLength={2000} rows={2} placeholder={thread ? "Continue the investigation…" : "Ask a biology or disease-research question…"} className="max-h-36 min-h-16 w-full resize-y bg-transparent px-2 py-2 text-base leading-6 text-[var(--text)] outline-none placeholder:text-[var(--text-dim)]" />
            <div className="flex items-end justify-between gap-2 border-t border-[var(--border)] pt-2"><details className="min-w-0 flex-1"><summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1.5 text-[11px] text-[var(--text-dim)]"><SlidersHorizontal size={13} /> Research settings · {enabled.length} sources</summary><div className="space-y-3 px-2 pb-2 pt-3 text-xs"><label className="block">Public search terms · optional override<input aria-label="Public search terms" disabled={busy} value={query} onChange={(e) => setQuery(e.target.value)} maxLength={700} placeholder="Automatic: English concepts adapted to each question" className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base" /></label><div className="flex flex-wrap gap-4">{(["pubmed", "trials"] as const).map((s) => <label key={s} className="flex items-center gap-2"><input type="checkbox" checked={enabled.includes(s)} disabled={busy} onChange={(e) => setEnabled((v) => e.target.checked ? [...v, s] : v.filter((x) => x !== s))} />{s === "pubmed" ? "PubMed" : "ClinicalTrials.gov"}</label>)}</div><p className="text-[11px] leading-5 text-[var(--text-dim)]">Leave the override empty for automatic English scientific searches that adapt to follow-ups. A custom override stays fixed until you clear it. Executed terms appear in Search activity and go to the enabled public sources. Research messages, selected conversation history and evidence go to Google when AI is configured. Free-tier content may be used for product improvement. Use public research data.</p></div></details>
              {busy ? <button type="button" aria-label="Stop research" onClick={() => controller.current?.abort()} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--border-strong)]"><Square size={14} fill="currentColor" /></button> : <button type="submit" disabled={input.trim().length < 3 || !enabled.length} aria-label="Send research message" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--emerald)] text-[var(--research-on-accent)] disabled:opacity-30"><ArrowUp size={19} /></button>}
            </div>
          </form>
          <p className="px-2 pt-2 text-center text-[10px] leading-4 text-[var(--text-dim)]">Research assistance · Hypotheses and study plans are proposals · No experiments or code are executed</p>
        </div>
      </main>
      {inspected && <aside role="dialog" aria-label="Research source inspector" className="absolute inset-0 z-40 flex min-h-0 flex-col break-words border-l border-[var(--border)] bg-[var(--bg)] p-5 shadow-xl lg:static lg:w-80 lg:shrink-0"><div className="mb-5 flex items-center justify-between"><p className="t-label text-[var(--emerald)]">SOURCE INSPECTOR</p><button type="button" aria-label="Close source inspector" onClick={() => setInspected(null)} className="btn-ghost rounded-lg p-2"><X size={17} /></button></div><div className="min-h-0 flex-1 overflow-y-auto"><p className="mb-3 text-[10px] uppercase tracking-widest text-[var(--text-dim)]">{inspected.source.kind === "trial" ? "Registry record · not efficacy evidence" : "Metadata and available abstract"}</p><h2 className="text-base font-medium leading-7">{inspected.source.title}</h2>{inspected.quote && <blockquote className="mt-5 border-l-2 border-[var(--emerald)] pl-4 text-sm leading-7 text-[var(--text-muted)]">{inspected.quote}</blockquote>}<a href={inspected.source.url} target="_blank" rel="noreferrer" className="mt-4 inline-block text-xs text-[var(--emerald)]">Open original source ↗</a><p className="mt-6 whitespace-pre-wrap break-words text-xs leading-7 text-[var(--text-muted)]">{inspected.source.detail}</p><p className="mt-5 text-[10px] text-[var(--text-dim)]">Source ID: {inspected.source.id}</p></div></aside>}
    </div>
  </div>;
}

function ResearchAnswer({ reply, onInspect, onCopy, onExport, sourceReview }: { reply: ResearchReply; onInspect: (source: AgentSource, quote?: string) => void; onCopy: () => void; onExport: () => void; sourceReview: ReactNode }) {
  const answer = reply.answer;
  const citations = (ids: string[], excerpts?: { sourceId: string; quote: string }[]) => <div className="mt-2 flex flex-wrap gap-2">{ids.map((id) => { const index = reply.sources.findIndex((s) => s.id === id); const source = reply.sources[index]; return source ? <button key={id} type="button" onClick={() => onInspect(source, excerpts?.find((e) => e.sourceId === id)?.quote)} aria-label={`Inspect citation ${index + 1}: ${source.title}`} className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--emerald)]">[{index + 1}] {source.kind === "trial" ? "Registry" : "PubMed"} ↗</button> : null; })}</div>;
  return <div className="space-y-5 break-words">
    <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-[var(--border)] px-2 py-1 text-[10px] text-[var(--text-muted)]">{reply.status === "model-assisted" ? "Research draft" : "Source collection"}</span><span className="text-[10px] text-[var(--text-dim)]">{reply.sources.length} sources · {new Date(reply.retrievedAt).toLocaleDateString()}</span></div>
    {answer?.findings.length ? <section aria-label="Evidence findings" className="space-y-4">{answer.findings.map((finding, i) => <div key={i}><p className="whitespace-pre-wrap text-sm leading-7 text-[var(--text-muted)]">{finding.text}</p>{citations(finding.sourceIds, finding.excerpts)}</div>)}</section> : null}
    {answer?.hypotheses.length ? <section aria-label="Untested hypotheses" className="space-y-3"><h3 className="flex items-center gap-2 text-xs font-medium"><Lightbulb size={14} className="text-[var(--emerald)]" /> Untested hypotheses</h3>{answer.hypotheses.map((h, i) => <details key={i} open className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"><summary className="cursor-pointer text-sm font-medium leading-6">{h.title}</summary><p className="mt-3 text-xs leading-6 text-[var(--text-muted)]">{h.rationale}</p><dl className="mt-4 space-y-3 text-xs leading-6">{[["Prediction", h.prediction], ["Competing explanation", h.alternative], ["What would falsify it?", h.falsification]].map(([label, text]) => <div key={label}><dt className="font-medium text-[var(--text)]">{label}</dt><dd className="text-[var(--text-muted)]">{text}</dd></div>)}</dl>{citations(h.sourceIds)}</details>)}</section> : null}
    {answer?.plan.length ? <section aria-label="Proposed study plan" className="rounded-xl border border-[var(--border)] p-4"><h3 className="mb-3 text-xs font-medium">Proposed study plan · not executed</h3><ol className="list-decimal space-y-3 pl-5 text-sm leading-7 text-[var(--text-muted)]">{answer.plan.map((step, i) => <li key={i}>{step}</li>)}</ol></section> : null}
    {sourceReview}
    <ResearchEvidence reply={reply} onInspect={onInspect} />
    {answer && <details className="text-xs leading-6"><summary className="cursor-pointer font-medium text-[var(--text-muted)]">Uncertainty and limitations</summary><ul className="mt-3 list-disc space-y-2 pl-4 text-[var(--text-dim)]">{answer.limitations.map((item, i) => <li key={i}>{item}</li>)}</ul></details>}
    <p className="rounded-xl bg-[var(--surface)] p-3 text-[11px] leading-6 text-[var(--text-dim)]">{reply.notice}</p>
    <details className="text-xs"><summary className="cursor-pointer font-medium text-[var(--text-muted)]">Sources & search coverage</summary><div className="mt-3 space-y-3">{reply.coverage.map((c) => <p key={c.source} className="text-[11px] text-[var(--text-dim)]">{c.source === "pubmed" ? "PubMed" : "ClinicalTrials.gov"}: {c.status === "done" ? `${c.count} records returned` : c.status === "failed" ? "Read failed — coverage incomplete" : "No records returned — coverage uncertain"}</p>)}{reply.sources.map((source) => <button type="button" key={source.id} onClick={() => onInspect(source)} className="block w-full rounded-lg border border-[var(--border)] p-3 text-left leading-6 text-[var(--emerald)]">{source.title} ↗</button>)}</div><p className="mt-3 leading-6 text-[var(--text-dim)]">Available abstracts and registry metadata only. Search ranking is not evidence quality. Registered studies do not prove efficacy.</p></details>
    <div className="flex flex-wrap gap-4 border-t border-[var(--border)] pt-3"><button type="button" onClick={onCopy} className="flex items-center gap-1.5 text-[11px] text-[var(--text-dim)]"><Copy size={12} /> Copy with sources</button><button type="button" onClick={onExport} className="flex items-center gap-1.5 text-[11px] text-[var(--text-dim)]"><Download size={12} /> Export research</button></div>
  </div>;
}
