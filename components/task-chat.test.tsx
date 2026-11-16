import { createHash, webcrypto } from "node:crypto";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESEARCH_AGENT } from "@/lib/agent-runtime/contracts";
import TaskChat from "./task-chat";

const id = "8d7983ed-d3d5-4c4c-8c94-14a1b65e97e1";
function fixture() {
  const at = new Date().toISOString();
  const content = "# Sleep evidence\nA source-linked research brief.";
  const artifact = { filename: "sleep-brief.md", content, bytes: Buffer.byteLength(content), sha256: createHash("sha256").update(content).digest("hex"),
    mode: "model-assisted", sources: [{ id: "library:sleep", title: "Sleep", url: "https://medlineplus.gov/healthysleep.html", kind: "reference", detail: "Sleep needs vary by individual." }],
    summary: { points: [{ text: "Sleep needs vary by individual.", sourceIds: ["library:sleep"] }], gaps: ["Only one reference was retrieved."] }, expiresAt: new Date(Date.now() + 60000).toISOString() };
  const events = [{ type: "started", runId: id, at, plan: ["Read public sources", "Prepare a brief"] },
    { type: "step", runId: id, at, id: "library", label: "Health library", status: "done", detail: "One reference read" },
    { type: "approval", runId: id, at, artifact }];
  const job = { id, state: "approval", resumable: false, createdAt: at, expiresAt: new Date(Date.now() + 86400000).toISOString(),
    snapshot: { request: { agent: RESEARCH_AGENT, task: "sleep evidence" }, plan: ["Read public sources"], steps: [events[1]], artifact } };
  return { events, job };
}
function stream() { return new Response(fixture().events.map((event) => JSON.stringify(event)).join("\n") + "\n"); }
function enter() { fireEvent.change(screen.getByRole("textbox", { name: "Research task" }), { target: { value: "sleep evidence" } }); }
beforeEach(() => { vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("fetch", vi.fn(async () => stream())); });
afterEach(() => vi.restoreAllMocks());

describe("task conversations", () => {
  it("previews a plan without network reads and executes the exact plan after editing the composer", async () => {
    render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("button", { name: "Plan only" }));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("Read PubMed")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Research task" }), { target: { value: "an unsent different question" } });
    fireEvent.click(screen.getByRole("button", { name: "Run this plan" }));
    await screen.findByRole("button", { name: "Approve & download" });
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.task).toBe("sleep evidence");
    expect(payload).not.toHaveProperty("profile");
    expect(payload).not.toHaveProperty("meals");
    expect(screen.getByLabelText("Tool activity")).toHaveTextContent("One reference read");
    expect(screen.getByLabelText("Source-linked answer")).toHaveTextContent("Sleep needs vary by individual.");
    expect(screen.getByLabelText("Export preview")).toHaveTextContent("Sleep evidence");
  });
  it("sends only the selected source permissions and depth", async () => {
    render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("checkbox", { name: "PubMed" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Task depth" }), { target: { value: "quick" } });
    fireEvent.click(screen.getByRole("button", { name: "Run task" }));
    await screen.findByRole("button", { name: "Approve & download" });
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.agent.plugins).not.toContain("pubmed");
    expect(payload.agent.depth).toBe("quick");
  });
  it("restores a saved result without executing again and retains a rejection", async () => {
    const view = render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("button", { name: "Run task" }));
    await screen.findByRole("button", { name: "Approve & download" });
    fireEvent.click(screen.getByRole("button", { name: "Save result on this device" }));
    view.unmount(); render(<TaskChat />);
    fireEvent.click(screen.getByRole("button", { name: "sleep evidence" }));
    expect(screen.getByLabelText("Export preview")).toHaveTextContent("Sleep evidence");
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Reject export" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve & download" })).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem("ns-agent-run-history-v1")!)[0].status).toBe("rejected");
  });
  it("does not expose an approval when the stream ends before completion", async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(fixture().events[0]) + "\n"));
    render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("button", { name: "Run task" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("connection ended before the run completed");
    expect(screen.queryByRole("button", { name: "Approve & download" })).not.toBeInTheDocument();
  });
  it("stops a waiting stream and makes another task available", async () => {
    vi.mocked(fetch).mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true });
    }));
    render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("button", { name: "Run task" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop task" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Run task" })).toBeEnabled());
    expect(screen.queryByRole("button", { name: "Approve & download" })).not.toBeInTheDocument();
  });
  it("recovers a retained server task and preserves server authority over approval", async () => {
    let job = fixture().job;
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      if (!init?.method) return Response.json({ jobs: [job] });
      const body = JSON.parse(String(init.body));
      if (body.action === "create") job = { ...job, state: "queued", resumable: true, snapshot: { ...job.snapshot, request: body.request } };
      if (body.action === "resume") job = { ...job, state: "approval", resumable: false };
      if (body.action === "reject") job = { ...job, state: "rejected" };
      return Response.json({ job });
    });
    const view = render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("checkbox", { name: /Save encrypted server checkpoints/ }));
    fireEvent.click(screen.getByRole("button", { name: "Run task" }));
    await screen.findByRole("button", { name: "Approve & download" });
    expect(screen.queryByRole("button", { name: "Save result on this device" })).not.toBeInTheDocument();
    view.unmount(); render(<TaskChat />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh server tasks" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open task" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject export" }));
    await waitFor(() => expect(job.state).toBe("rejected"));
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.body && JSON.parse(String(init.body)).action === "reject")).toBe(true);
  });
  it("does not offer another approval for a server export that was already approved", async () => {
    vi.mocked(fetch).mockImplementation(async () => Response.json({ jobs: [{ ...fixture().job, state: "completed" }] }));
    render(<TaskChat />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh server tasks" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open task" }));
    expect(screen.getByText(/Export already approved/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve & download" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save result on this device" })).not.toBeInTheDocument();
  });
  it("verifies the file before download and records a single receipt", async () => {
    const createURL = vi.fn(() => "blob:verified-task");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("button", { name: "Run task" }));
    const approve = await screen.findByRole("button", { name: "Approve & download" });
    fireEvent.click(approve); fireEvent.click(approve);
    expect(await screen.findByText(/Receipt: sleep-brief.md/)).toBeInTheDocument();
    expect(createURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Approve & download" })).not.toBeInTheDocument();
  });
  it("rejects a mismatched fingerprint without starting a download", async () => {
    const events = fixture().events;
    events[2].artifact!.sha256 = "a".repeat(64);
    vi.mocked(fetch).mockImplementation(async () => new Response(events.map((event) => JSON.stringify(event)).join("\n") + "\n"));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<TaskChat />); enter();
    fireEvent.click(screen.getByRole("button", { name: "Run task" }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve & download" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("does not match the approval preview");
    expect(click).not.toHaveBeenCalled();
  });
});
