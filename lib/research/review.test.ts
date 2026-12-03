import { describe, expect, it } from "vitest";
import { hasDesignSupport, reviewedLimitations, resolvePassageReview, validateReview } from "./review";
import { draft, source } from "./test-fixtures";

const item = { index: 0, verdict: "supported", reason: "The whole association claim follows from the selected passage.", evidenceIndexes: [0] };
describe("reviewed passage selection", () => {
  it("requires comparison evidence for explicit causal wording and allows a descriptive before-and-after observation", () => {
    const finding = { ...draft.findings[0], text: "The intervention led to improvements in the measured outcome." };
    expect(hasDesignSupport(finding, [{ ...source, metadata: { hasAbstract: true, publicationTypes: ["Clinical Trial"] } }])).toBe(false);
    expect(hasDesignSupport({ ...finding, text: "The outcome changed during follow-up in this cohort." }, [source])).toBe(true);
    expect(hasDesignSupport({ ...finding, text: "A five-week feeding period reduced body weight while improving menstrual regularity." }, [source])).toBe(false);
    expect(hasDesignSupport({ ...finding, text: "At follow-up, participants weighed less than at baseline." }, [source])).toBe(true);
    expect(hasDesignSupport({ ...finding, text: "The exposure was associated with reduced body weight." }, [source])).toBe(true);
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
  it("preserves uncertainty when a review suggests an effect", () => {
    const quote = "Our results suggest that intermittent fasting decreases androgen markers.";
    const paper = { ...source, detail: quote, metadata: { publicationTypes: ["Review"], hasAbstract: true } };
    const claim = { text: "Intermittent fasting decreases androgen markers.", sourceIds: [source.id], excerpts: [{ quote, sourceId: source.id }] };
    expect(hasDesignSupport(claim, [paper])).toBe(false);
    expect(hasDesignSupport({ ...claim, text: "The review suggests that intermittent fasting may decrease androgen markers." }, [paper])).toBe(true);
  });
  it("keeps limitations backed by a current passage and drops unsupported specificity", () => {
    const limits = ["Independent replication was not performed.", "The commercial assay is not standardized."];
    const checked = reviewedLimitations(limits, [
      { index: 0, sourceId: source.id, quote: "Independent replication was not performed." },
      { index: 1, sourceId: source.id, quote: "The assay was commercially supplied." },
      { index: 1, sourceId: source.id, quote: " ".repeat(20) },
    ], [source]);
    expect(checked).toEqual([`Independent replication was not performed. [${source.id}]`]);
    expect(reviewedLimitations(limits, [], [source])[0]).toContain("bounded set of public records");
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
