import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/research/chat/route";
import { researchBackup, parseResearchBackup, mergeResearchBackup } from "./backup";
import { briefText, EvidenceBriefSchema } from "./brief";
import { resolveBriefExtraction, runBrief } from "./brief-agent";
import { includedRecords, researchExport, researchHistory, type ResearchThread, type ResearchTurn } from "./client";
import { ResearchChatRequest } from "./contracts";
import { newTrace } from "./diagnostics";
import { createStudyProtocol } from "./protocol";
import { planSearch } from "./search";
import { runScience } from "./scientist";
import { reply, request, source } from "./test-fixtures";

const scope = { disease: "Stage II colon cancer", population: "Adults after surgery", outcome: "Recurrence-free survival" };
const study = { ...request, message: "What about follow-up?", studyScope: scope };
const storedRequest = { message: study.message, mode: study.mode, sources: study.sources, query: study.query, studyScope: scope };
const turn: ResearchTurn = { id: "t", request: storedRequest, phase: "done", reply };
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllEnvs());

describe("context throughout a disease investigation", () => {
  it("retains the opening question after eight messages and isolates the latest review decisions", () => {
    const turns = Array.from({ length: 10 }, (_, i) => ({ ...turn, id: String(i), request: { ...study, message: i ? "Question " + i : "Stage II colon cancer?" } }));
    const history = researchHistory(turns, storedRequest);
    expect(history).toHaveLength(8);
    expect(history[0].content).toBe("Stage II colon cancer?");
    expect(history.at(-2)?.content).toBe("Question 9");
    const longHistory = researchHistory(turns.map((t) => ({ ...t, request: { ...storedRequest, message: "研".repeat(2000) } })), study);
    expect(new TextEncoder().encode(JSON.stringify({ ...study, history: longHistory })).length).toBeLessThanOrEqual(40_000);
    const reviewed = { ...turn, sourceReviews: [{ sourceId: source.id, decision: "include" as const, note: "Investigator private note", updatedAt: "2026-12-01T00:00:00Z" }] };
    const thread: ResearchThread = { id: "p", title: "Study", query: "", updatedAt: 1, turns: [reviewed] };
    expect(includedRecords(thread)).toEqual([source]);
    expect(JSON.stringify(researchHistory(thread.turns, storedRequest))).not.toContain("Investigator private note");
    const excluded = { ...reviewed, id: "later", sourceReviews: [{ ...reviewed.sourceReviews[0], decision: "exclude" as const, updatedAt: "2026-12-02T00:00:00Z" }] };
    expect(includedRecords({ ...thread, turns: [reviewed, excluded] })).toEqual([]);
  });

  it("uses the pinned disease in degraded automatic searches and preserves an explicit manual query", async () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    const plan = await planSearch({ ...study, searchMode: "auto" }, signal(), vi.fn(), newTrace());
    for (const database of ["pubmed", "trials"] as const) {
      expect(plan[database][0]).toContain("colon cancer");
      expect(plan[database][0]).toContain("recurrence-free survival");
      expect(plan[database].at(-1)).toBe("stage ii colon cancer");
    }
    expect((await planSearch(study, signal(), vi.fn(), newTrace())).pubmed).toEqual([request.query]);
  });

  it("refetches earlier IDs, deduplicates against the new search, reports unavailable IDs, and grounds drafting in current documents", async () => {
    const missing = "pubmed:999";
    const earlier = { ...source, id: "pubmed:456", url: "https://pubmed.ncbi.nlm.nih.gov/456/" };
    const refetch = vi.fn(async () => [earlier, source]);
    const draft = vi.fn(async () => null);
    const result = await runScience({ ...study, selectedRecordIds: [earlier.id, source.id, missing] }, signal(), vi.fn(), {
      read: async () => [source], refetch, draft,
    });
    expect(refetch.mock.calls[0]).toEqual([[earlier.id, source.id, missing], expect.any(AbortSignal)]);
    expect(result.sources.map((s) => s.id)).toEqual([earlier.id, source.id]);
    expect(result.missingSelectedIds).toEqual([missing]);
    expect(draft).toHaveBeenCalledWith(expect.objectContaining({ studyScope: scope }), result.sources, expect.anything(), expect.anything(), expect.anything());
    expect(result.status).toBe("sources-only");
  });

  it("rejects an oversized scope, arbitrary URLs and IDs from disabled public sources", async () => {
    for (const invalid of [{ studyScope: { disease: "x".repeat(181) } }, { selectedRecordIds: [source.url] }, { studyScope: { modelInstructions: "text" } }]) {
      expect(ResearchChatRequest.safeParse({ ...study, ...invalid }).success).toBe(false);
    }
    const response = await POST(new Request("http://localhost/api/research/chat", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" },
      body: JSON.stringify({ ...study, sources: ["trials"], selectedRecordIds: [source.id] }) }));
    expect(response.status).toBe(400);
  });

  it("preserves the original scope in the brief, exports and protocol after a project is edited", async () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    const brief = await runBrief({ question: study.message, studyScope: scope, sourceIds: [source.id] }, signal(), { read: async () => [source] });
    const protocol = createStudyProtocol(study.message, [source.id], reply, scope);
    expect(protocol.fields.population).toContain(scope.population);
    expect(protocol.fields.outcomes).toBe(scope.outcome);
    expect(protocol.fields.sampleSize).toBe("");
    expect(protocol.reviewedAt).toBeNull();
    expect(briefText(brief)).toContain(scope.disease);
    expect(researchExport(study, reply)).toContain(scope.outcome);
    const thread = { id: "p", title: "Study", query: "", updatedAt: 1, studyScope: scope, turns: [{ ...turn, briefs: [brief], protocol }] };
    const changed = { ...thread, studyScope: { ...scope, disease: "Stage III colon cancer" } };
    const backup = parseResearchBackup(researchBackup([changed]));
    expect(backup.threads[0].turns[0].request.studyScope).toEqual(scope);
    expect(mergeResearchBackup([thread], backup).threads).toHaveLength(2);
  });

  it("keeps historical briefs readable and prevents registry descriptions becoming observed outcomes or harms", async () => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
    const trial = { ...source, kind: "trial" as const, id: "trials:NCT01234567", url: "https://clinicaltrials.gov/study/NCT01234567" };
    const brief = await runBrief({ question: study.message, sourceIds: [trial.id] }, signal(), { read: async () => [trial] });
    const cells = { ...brief.rows[0].cells };
    const legacy = Object.fromEntries(Object.entries(cells).filter(([key]) => !["results", "harms", "followUp"].includes(key)));
    expect(EvidenceBriefSchema.parse({ ...brief, rows: [{ sourceId: trial.id, cells: legacy }] }).rows[0].cells.harms.status).toBe("unavailable");
    for (const field of ["results", "harms"] as const) {
      const quote = source.detail;
      expect(resolveBriefExtraction({ cells: [{ sourceId: trial.id, field, quote }] }, { items: [{ index: 0, supported: true }] }, [trial])?.[0].cells[field].status).toBe("unavailable");
      expect(EvidenceBriefSchema.safeParse({ ...brief, rows: [{ sourceId: trial.id, cells: { ...cells, [field]: { status: "quoted", quote } } }] }).success).toBe(false);
      expect(resolveBriefExtraction({ cells: [{ sourceId: source.id, field, quote }] }, { items: [{ index: 0, supported: true }] }, [source])?.[0].cells[field].status).toBe("quoted");
    }
  });
});
