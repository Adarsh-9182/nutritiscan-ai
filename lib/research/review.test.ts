import { describe, expect, it } from "vitest";
import { hasDesignSupport, resolvePassageReview, validateReview } from "./review";
import { draft, source } from "./test-fixtures";

const item = { index: 0, verdict: "supported", reason: "The whole association claim follows from the selected passage.", evidenceIndexes: [0] };
describe("reviewed passage selection", () => {
  it("requires comparison evidence for explicit causal wording and allows a descriptive before-and-after observation", () => {
    const finding = { ...draft.findings[0], text: "The intervention led to improvements in the measured outcome." };
    expect(hasDesignSupport(finding, [{ ...source, metadata: { hasAbstract: true, publicationTypes: ["Clinical Trial"] } }])).toBe(false);
    expect(hasDesignSupport({ ...finding, text: "The outcome changed during follow-up in this cohort." }, [source])).toBe(true);
    const quote = "Participants were randomly assigned to the intervention or placebo.";
    const withDesign = { ...finding, excerpts: [...finding.excerpts, { sourceId: source.id, quote }] };
    expect(hasDesignSupport(withDesign, [{ ...source, detail: source.detail + " " + quote }])).toBe(true);
    expect(hasDesignSupport(withDesign, [{ ...source, kind: "trial" }])).toBe(false);
  });
  it("resolves only existing exact passages and still runs provenance validation", () => {
    const review = resolvePassageReview({ items: [item] }, draft.findings);
    expect(review?.items[0].evidence).toEqual(draft.findings[0].excerpts);
    expect(validateReview(review, { points: draft.findings }, [source])).not.toBeNull();
    expect(validateReview(review, { points: draft.findings }, [{ ...source, detail: "A different document." }])).toBeNull();
  });
  it("rejects invented or duplicate passage indexes", () => {
    expect(resolvePassageReview({ items: [{ ...item, evidenceIndexes: [2] }] }, draft.findings)).toBeNull();
    expect(resolvePassageReview({ items: [{ ...item, evidenceIndexes: [0, 0] }] }, draft.findings)).toBeNull();
    expect(resolvePassageReview({ items: [{ ...item, evidenceIndexes: [] }] }, draft.findings)).toBeNull();
  });
  it("requires passages covering every source in a supported finding", () => {
    const other = { sourceId: "pubmed:456", quote: "A second exact source passage is available." };
    const findings = [{ ...draft.findings[0], sourceIds: [source.id, other.sourceId], excerpts: [...draft.findings[0].excerpts, other] }];
    expect(resolvePassageReview({ items: [item] }, findings)).toBeNull();
    expect(resolvePassageReview({ items: [{ ...item, evidenceIndexes: [0, 1] }] }, findings)).not.toBeNull();
  });
});
