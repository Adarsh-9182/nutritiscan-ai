import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/agents/jobs/route";
import { RESEARCH_AGENT } from "./contracts";
const request = (body: unknown, origin = "https://nutritiscan.com") => new Request("https://nutritiscan.com/api/agents/jobs", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "x-real-ip": String(Math.random()) }, body: JSON.stringify(body) });
describe("saved job authority boundary", () => {
  it("rejects cross-site mutations", async () => {
    expect((await POST(request({ action: "create", request: { agent: RESEARCH_AGENT, task: "food needs" } }, "https://example.com"))).status).toBe(403);
  });
  it("rejects injected authority and malformed job identifiers before storage", async () => {
    expect((await POST(request({ action: "create", request: { agent: RESEARCH_AGENT, task: "food needs" }, owner: "someone-else" }))).status).toBe(400);
    expect((await POST(request({ action: "resume", id: "invalid" }))).status).toBe(400);
    expect((await POST(request({ action: "approve", id: "8d7983ed-d3d5-4c4c-8c94-14a1b65e97e1", sha256: "invalid" }))).status).toBe(400);
  });
});
