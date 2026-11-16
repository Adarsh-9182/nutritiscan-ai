import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateText } from "ai";
import { reviewSummary, validateReview } from "./review";
import type { AgentSource } from "./contracts";
vi.mock("ai", async (original) => ({ ...await original<typeof import("ai")>(), generateText: vi.fn() }));
vi.mock("@/lib/agents/provider", () => ({ hasAnyModel: () => true, MODEL_TIERS: 3, resolveModel: () => ({ id: "fixture", model: "fixture", providerOptions: {} }) }));
const source: AgentSource = { id: "library:nutrition", title: "Nutrition", kind: "reference", url: "https://medlineplus.gov/nutrition.html", detail: "Individual food needs vary across people. A varied diet includes different food groups." };
const summary = { points: [{ text: "Food needs vary.", sourceIds: [source.id] }, { text: "A diet cures everything.", sourceIds: [source.id] }], gaps: [] };
const review = { items: [
  { index: 0, verdict: "supported", reason: "The source describes varied individual needs.", evidence: [{ sourceId: source.id, quote: "Individual food needs vary across people." }] },
  { index: 1, verdict: "unsupported", reason: "No cure claim appears in the source.", evidence: [] },
] };
beforeEach(() => { vi.mocked(generateText).mockReset(); });
describe("claim support review", () => {
  it("withholds unsupported claims while retaining exact quoted support", async () => {
    vi.mocked(generateText).mockResolvedValue({ output: review } as never);
    const result = await reviewSummary(summary, [source], new AbortController().signal);
    expect(result.summary?.points).toEqual([summary.points[0]]);
    expect(result.summary?.gaps).toContain("1 draft claim(s) were withheld because full source support was not established.");
    expect(result.review.status).toBe("checked");
  });
  it("rejects fabricated quotes, foreign citations, repeated indices and incomplete reviews", () => {
    expect(validateReview({ items: [{ ...review.items[0], evidence: [{ sourceId: source.id, quote: "A fabricated sentence does not occur." }] }, review.items[1]] }, summary, [source])).toBeNull();
    expect(validateReview({ items: [{ ...review.items[0], evidence: [{ sourceId: "fake:1", quote: source.detail }] }, review.items[1]] }, summary, [source])).toBeNull();
    expect(validateReview({ items: [review.items[0], review.items[0]] }, summary, [source])).toBeNull();
    expect(validateReview({ items: [review.items[0]] }, summary, [source])).toBeNull();
  });
  it("does not publish an unreviewed answer when review is unavailable", async () => {
    vi.mocked(generateText).mockRejectedValue(new Error("quota"));
    expect(await reviewSummary(summary, [source], new AbortController().signal)).toEqual({ summary: null, review: { status: "unavailable", items: [] } });
  });
});
