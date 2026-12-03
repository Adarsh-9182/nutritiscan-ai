import { z } from "zod";

export const studyLabels = {
  disease: "Disease or subtype",
  population: "Study population",
  exposure: "Intervention or exposure of interest",
  comparator: "Comparison group",
  outcome: "Outcome and follow-up",
} as const;
export type StudyField = keyof typeof studyLabels;
export const studyFields = Object.keys(studyLabels) as StudyField[];
const field = z.string().max(180).optional();
export const StudyScope = z.object({
  disease: field, population: field, exposure: field, comparator: field, outcome: field,
}).strict();
export type StudyScope = z.infer<typeof StudyScope>;
export function studyScopeText(scope?: StudyScope) {
  return studyFields.flatMap((key) => {
    const value = scope?.[key]?.trim();
    return value ? [`${studyLabels[key]}: ${value}`] : [];
  }).join("\n");
}

export const PublicRecordId = z.string().regex(/^(pubmed:\d{1,12}|trials:NCT\d{8})$/);
export const SelectedRecordIds = z.array(PublicRecordId).max(6)
  .refine((ids) => new Set(ids).size === ids.length, "Select each public record once.");
