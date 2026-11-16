import { z } from "zod";

export const PluginId = z.enum(["library", "pubmed", "trials", "history", "artifact"]);
export type PluginId = z.infer<typeof PluginId>;

export const AgentDefinitionSchema = z.object({
  id: z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().trim().min(2).max(60),
  instructions: z.string().trim().min(10).max(1200),
  depth: z.enum(["quick", "standard"]).optional(),
  plugins: z.array(PluginId).min(2).max(5)
    .refine((ids) => new Set(ids).size === ids.length, "Choose each plugin once.")
    .refine((ids) => ids.includes("artifact") && ids.some((id) => id !== "artifact"), "Enable a source plugin and the brief export plugin."),
}).strict();
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;

export const SyntheticCaseId = z.enum(["case-a", "case-b"]);
export type SyntheticCaseId = z.infer<typeof SyntheticCaseId>;

export const HistorySelectionSchema = z.object({
  caseId: SyntheticCaseId,
  accessKey: z.string().trim().min(1).max(40),
}).strict();
export type HistorySelection = z.infer<typeof HistorySelectionSchema>;

export const HistoryFactSchema = z.object({
  id: z.string().regex(/^fact:[a-z0-9-]{1,40}$/),
  label: z.string().max(80),
  value: z.string().max(200),
  status: z.enum(["recorded", "patient-reported"]),
  recordedAt: z.string().max(40),
  provenance: z.string().max(200),
  conflictsWith: z.array(z.string().max(50)).max(3),
}).strict();
export type HistoryFact = z.infer<typeof HistoryFactSchema>;

export const HistoryReadSchema = z.object({
  caseId: SyntheticCaseId,
  access: z.enum(["read", "denied"]),
  facts: z.array(HistoryFactSchema).max(8),
  missing: z.array(z.string().max(80)).max(6),
  conflicts: z.array(z.string().max(160)).max(4),
}).strict().refine((history) => history.access === "read"
  ? history.facts.length > 0
  : history.facts.length === 0 && history.missing.length === 0 && history.conflicts.length === 0,
"A denied record includes no facts, and a granted read includes the fixture facts.");
export type HistoryRead = z.infer<typeof HistoryReadSchema>;

export const RunRequestSchema = z.object({
  agent: AgentDefinitionSchema,
  task: z.string().trim().min(3).max(300),
  searchTerms: z.string().trim().min(3).max(300).optional(),
  history: HistorySelectionSchema.optional(),
}).strict().refine((request) => request.agent.plugins.includes("history") === Boolean(request.history),
  "Select a synthetic record only when the history plugin is enabled.");
export type RunRequest = z.infer<typeof RunRequestSchema>;

export const PLUGINS: { id: PluginId; name: string; description: string; scope: string; approval: boolean; version: string }[] = [
  { id: "library", name: "Health library", description: "Read curated educational notes and their published sources.", scope: "Local reference notes", approval: false, version: "1.0.0" },
  { id: "pubmed", name: "PubMed", description: "Search public paper metadata and available abstracts.", scope: "Public search terms → NCBI", approval: false, version: "1.0.0" },
  { id: "trials", name: "ClinicalTrials.gov", description: "Find registered studies and their reported status.", scope: "Public search terms → study registry", approval: false, version: "1.0.0" },
  { id: "history", name: "Synthetic health record", description: "Read one fixed fictional record. Facts stay out of public search.", scope: "Selected synthetic case only", approval: false, version: "1.0.0" },
  { id: "artifact", name: "Brief export", description: "Prepare a Markdown file for your review and download.", scope: "Download to this device", approval: true, version: "1.0.0" },
];

export const SourceSchema = z.object({
  id: z.string().max(80),
  title: z.string().max(2000),
  url: z.string().url().max(2000).refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !url.port &&
        ["medlineplus.gov", "ods.od.nih.gov", "pubmed.ncbi.nlm.nih.gov", "clinicaltrials.gov"].includes(url.hostname);
    } catch { return false; }
  }, "Only approved public source URLs are supported."),
  kind: z.enum(["reference", "paper", "trial"]),
  detail: z.string().max(12000),
  metadata: z.object({
    year: z.number().int().min(1000).max(9999).nullable().optional(),
    publicationTypes: z.array(z.string().max(200)).max(30).optional(),
    hasAbstract: z.boolean().optional(),
    studyType: z.string().max(200).optional(),
    status: z.string().max(200).optional(),
  }).strict().optional(),
}).strict();
export type AgentSource = z.infer<typeof SourceSchema>;

export const SummarySchema = z.object({
  points: z.array(z.object({
    text: z.string().min(1).max(700),
    sourceIds: z.array(z.string().max(80)).min(1).max(3),
  }).strict()).min(1).max(6),
  gaps: z.array(z.string().max(500)).max(5),
}).strict();
export type Summary = z.infer<typeof SummarySchema>;

export const SearchAuditSchema = z.object({
  plugin: z.enum(["library", "pubmed", "trials"]),
  query: z.string().min(3).max(300),
  status: z.enum(["done", "empty", "failed"]),
  returned: z.number().int().nonnegative().max(13),
  retry: z.boolean(),
}).strict();
export type SearchAudit = z.infer<typeof SearchAuditSchema>;

export const ClaimReviewSchema = z.object({
  status: z.enum(["checked", "unavailable"]),
  items: z.array(z.object({
    index: z.number().int().min(0).max(5),
    verdict: z.enum(["supported", "partial", "unsupported"]),
    reason: z.string().min(1).max(400),
    evidence: z.array(z.object({ sourceId: z.string().max(80), quote: z.string().min(15).max(350) }).strict()).max(3),
  }).strict()).max(6),
}).strict();
export type ClaimReview = z.infer<typeof ClaimReviewSchema>;

export const ArtifactSchema = z.object({
  filename: z.string().regex(/^[a-z0-9_-]+\.md$/).max(100),
  content: z.string().max(100000),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().nonnegative().max(400000),
  sources: z.array(SourceSchema).max(13),
  mode: z.enum(["model-assisted", "source-collection"]),
  expiresAt: z.string().datetime(),
  summary: SummarySchema.optional(),
  searches: z.array(SearchAuditSchema).max(4).optional(),
  review: ClaimReviewSchema.optional(),
  history: HistoryReadSchema.optional(),
}).strict().refine((artifact) => !artifact.summary || (
  artifact.mode === "model-assisted" && artifact.summary.points.every((point) =>
    point.sourceIds.every((id) => artifact.sources.some((source) => source.id === id)))
), "Summary citations must refer to collected sources.");
export type AgentArtifact = z.infer<typeof ArtifactSchema>;

const eventBase = { runId: z.string().uuid(), at: z.string().datetime() };
export const StepEventSchema = z.object({ ...eventBase, type: z.literal("step"), id: z.string().max(40), label: z.string().max(200), status: z.enum(["running", "done", "empty", "failed", "cancelled"]), detail: z.string().max(500) }).strict();
export const RunEventSchema = z.discriminatedUnion("type", [
  z.object({ ...eventBase, type: z.literal("started"), plan: z.array(z.string().max(200)).max(9) }).strict(),
  StepEventSchema,
  z.object({ ...eventBase, type: z.literal("approval"), artifact: ArtifactSchema }).strict(),
  z.object({ ...eventBase, type: z.literal("failed"), message: z.string().max(2000) }).strict(),
  z.object({ ...eventBase, type: z.literal("cancelled") }).strict(),
]);
export type RunEvent = z.infer<typeof RunEventSchema>;

export const RESEARCH_AGENT: AgentDefinition = {
  id: "research-starter",
  name: "Evidence scout",
  instructions: "Gather public evidence for the question. Keep the brief concise, explain source coverage and limitations, and distinguish papers from registered studies.",
  plugins: ["library", "pubmed", "trials", "artifact"],
};
