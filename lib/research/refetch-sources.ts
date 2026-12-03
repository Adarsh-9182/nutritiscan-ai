import type { AgentSource } from "@/lib/agent-runtime/contracts";
import { fetchPapers } from "@/lib/evidence/pubmed";
import { fetchTrial } from "@/lib/evidence/trials";
import { paperSource, trialSource } from "@/lib/evidence/records";

/** Source IDs are the only browser-controlled retrieval input. */
export async function refetchBriefSources(ids: string[], signal: AbortSignal): Promise<AgentSource[]> {
  signal.throwIfAborted();
  const budget = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  const pmids = ids.filter((id) => id.startsWith("pubmed:")).map((id) => id.slice(7));
  const tasks = [
    ...(pmids.length ? [fetchPapers(pmids, { signal: budget, strict: true }).then((papers) => papers.map(paperSource))] : []),
    ...ids.filter((id) => id.startsWith("trials:")).map(async (id) => { const trial = await fetchTrial(id.slice(7), budget); return trial ? [trialSource(trial)] : []; }),
  ];
  const results = await Promise.allSettled(tasks);
  signal.throwIfAborted();
  const byId = new Map(results.flatMap((r) => r.status === "fulfilled" ? r.value : []).filter((s) => ids.includes(s.id)).map((s) => [s.id, s]));
  return ids.flatMap((id) => byId.has(id) ? [byId.get(id)!] : []);
}
