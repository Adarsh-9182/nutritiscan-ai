import { z } from "zod";
import { ArtifactSchema, RunRequestSchema, SourceSchema, SearchAuditSchema, StepEventSchema } from "./contracts";

export const JobSnapshotSchema = z.object({
  request: RunRequestSchema,
  plan: z.array(z.string().max(200)).max(9),
  steps: z.array(StepEventSchema).max(8),
  checkpoint: z.object({ sources: z.array(SourceSchema).max(13), searches: z.array(SearchAuditSchema).max(4) }).strict(),
  artifact: ArtifactSchema.optional(),
  message: z.string().max(2000).optional(),
}).strict();
export type JobSnapshot = z.infer<typeof JobSnapshotSchema>;
export const JobStateSchema = z.enum(["queued", "running", "approval", "completed", "rejected", "failed", "cancelled"]);
export type JobState = z.infer<typeof JobStateSchema>;
export const JobViewSchema = z.object({
  id: z.string().uuid(), state: JobStateSchema, createdAt: z.string().datetime(), expiresAt: z.string().datetime(),
  resumable: z.boolean(), snapshot: JobSnapshotSchema.omit({ checkpoint: true }),
}).strict();
export type JobView = z.infer<typeof JobViewSchema>;
