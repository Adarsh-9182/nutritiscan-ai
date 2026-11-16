import { describe, expect, it, vi } from "vitest";
import { RESEARCH_AGENT, RunRequestSchema, type RunEvent } from "./contracts";
import { executeReadPlugin } from "./plugins";
import { planResearch } from "./plan";
import { runAgent } from "./run";
import { readSyntheticHistory } from "./synthetic-history";

const agent = { ...RESEARCH_AGENT, plugins: ["history", "library", "artifact"] as ("history" | "library" | "artifact")[] };
const task = "What does the selected record say about sleep?";

describe("synthetic health history", () => {
  it("keeps disagreeing facts and names what the fixture does not contain", () => {
    const read = readSyntheticHistory({ caseId: "case-a", accessKey: "owner-a" });
    expect(read.access).toBe("read");
    expect(read.facts.map((fact) => fact.value)).toEqual(["6 hours", "8 hours", "7.2%"]);
    expect(read.conflicts[0]).toContain("6 hours");
    expect(read.conflicts[0]).toContain("8 hours");
    expect(read.missing).toEqual(["Medicine list", "Allergy list"]);
    expect(read.facts.find((fact) => fact.id === "fact:sleep-recorded")?.provenance).toContain("page 1");
  });

  it("returns no facts for another record's access key", () => {
    const read = readSyntheticHistory({ caseId: "case-b", accessKey: "owner-a" });
    expect(read).toEqual({ caseId: "case-b", access: "denied", facts: [], missing: [], conflicts: [] });
    expect(JSON.stringify(read)).not.toContain("metformin");
  });

  it("does not send record facts to public search and does not export a denied record", async () => {
    const events: RunEvent[] = [];
    const read = vi.fn().mockResolvedValue([{ id: "library:sleep", title: "Sleep", url: "https://medlineplus.gov/sleep.html", kind: "reference", detail: "Sleep needs vary." }]);
    await runAgent({ agent, task, history: { caseId: "case-b", accessKey: "owner-a" } }, {
      signal: new AbortController().signal, emit: (event) => events.push(event), read, synthesize: async () => null,
    });
    expect(read.mock.calls[0][2]).toBe(task);
    expect(JSON.stringify(read.mock.calls)).not.toContain("metformin");
    const final = events.at(-1);
    expect(final?.type).toBe("approval");
    if (final?.type !== "approval") throw new Error("Missing approval");
    expect(final.artifact.history?.access).toBe("denied");
    expect(final.artifact.content).not.toContain("metformin");
    expect(final.artifact.content).toContain("No facts from the selected record");
    expect(planResearch({ agent, task, history: { caseId: "case-b", accessKey: "owner-a" } }).readers).toEqual(["library"]);
  });

  it("includes a granted record without treating it as a public source", async () => {
    const events: RunEvent[] = [];
    await runAgent({
      agent: { ...agent, plugins: ["history", "artifact"] },
      task,
      history: { caseId: "case-a", accessKey: "owner-a" },
    }, { signal: new AbortController().signal, emit: (event) => events.push(event), read: vi.fn(), synthesize: async () => null });
    const final = events.at(-1);
    expect(final?.type).toBe("approval");
    if (final?.type !== "approval") throw new Error("Missing approval");
    expect(final.artifact.sources).toHaveLength(0);
    expect(final.artifact.content).toContain("6 hours");
    expect(final.artifact.content).toContain("8 hours");
    expect(final.artifact.content).toContain("Medicine list");
    expect(final.artifact.content).not.toContain("metformin");
  });

  it("rejects a history selection that does not match the enabled plugins", async () => {
    expect(RunRequestSchema.safeParse({ agent: RESEARCH_AGENT, task, history: { caseId: "case-a", accessKey: "owner-a" } }).success).toBe(false);
    expect(RunRequestSchema.safeParse({ agent, task }).success).toBe(false);
    await expect(executeReadPlugin(agent, "history", task, new AbortController().signal)).rejects.toThrow(/access check/);
  });
});
