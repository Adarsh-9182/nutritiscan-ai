import { HistoryReadSchema, type HistoryFact, type HistoryRead, type HistorySelection, type SyntheticCaseId } from "./contracts";

type Fixture = {
  id: SyntheticCaseId;
  label: string;
  accessKey: string;
  facts: Omit<HistoryFact, "conflictsWith">[];
  missing: string[];
};

/** Fixed fictional records for development. These are not patient data. */
const CASES: Fixture[] = [
  {
    id: "case-a",
    label: "Synthetic adult A",
    accessKey: "owner-a",
    facts: [
      { id: "fact:sleep-recorded", label: "Sleep duration", value: "6 hours", status: "recorded", recordedAt: "2026-03-02", provenance: "Intake form, page 1, line 4" },
      { id: "fact:sleep-reported", label: "Sleep duration", value: "8 hours", status: "patient-reported", recordedAt: "2026-03-02", provenance: "Patient statement in the same visit note, page 1, line 18" },
      { id: "fact:hba1c", label: "HbA1c", value: "7.2%", status: "recorded", recordedAt: "2026-02-11", provenance: "Lab report, page 2, line 11" },
    ],
    missing: ["Medicine list", "Allergy list"],
  },
  {
    id: "case-b",
    label: "Synthetic adult B",
    accessKey: "owner-b",
    facts: [
      { id: "fact:metformin", label: "Medicine", value: "metformin 500 mg", status: "recorded", recordedAt: "2026-01-20", provenance: "Discharge note, page 1, line 9" },
    ],
    missing: ["Recent lab results"],
  },
];

export const SYNTHETIC_CASE_CHOICES = CASES.map(({ id, label, accessKey }) => ({ id, label, accessKey }));

function linkConflicts(facts: Omit<HistoryFact, "conflictsWith">[]): { facts: HistoryFact[]; conflicts: string[] } {
  const conflicts: string[] = [];
  const linked = facts.map((fact) => {
    const others = facts.filter((other) => other.label === fact.label && other.value !== fact.value);
    if (others.length && fact.id < others[0].id) {
      conflicts.push(`${fact.label} disagrees: ${fact.value} (${fact.status}) and ${others.map((other) => `${other.value} (${other.status})`).join(", ")}. Both values are kept.`);
    }
    return { ...fact, conflictsWith: others.map((other) => other.id) };
  });
  return { facts: linked, conflicts };
}

/** Wrong access returns no facts and does not describe the other record. */
export function readSyntheticHistory(selection: HistorySelection): HistoryRead {
  const fixture = CASES.find((item) => item.id === selection.caseId);
  if (!fixture || fixture.accessKey !== selection.accessKey) {
    return HistoryReadSchema.parse({ caseId: selection.caseId, access: "denied", facts: [], missing: [], conflicts: [] });
  }
  const { facts, conflicts } = linkConflicts(fixture.facts);
  return HistoryReadSchema.parse({ caseId: fixture.id, access: "read", facts, missing: fixture.missing, conflicts });
}
