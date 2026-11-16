import { createHash } from "node:crypto";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RESEARCH_AGENT } from "@/lib/agent-runtime/contracts";
import AgentStudio from "./agent-studio";

const runId = "8d7983ed-d3d5-4c4c-8c94-14a1b65e97e1";
function completedRun(withSummary = false) {
  const content = "# Protein brief\nReview the published nutrition source.\n";
  const at = new Date().toISOString();
  const events = [
    { type: "started", runId, at, plan: ["Read the library", "Draft a brief", "Wait for approval"] },
    { type: "step", runId, at, id: "library", label: "Health library", status: "done", detail: "1 source retrieved" },
    { type: "approval", runId, at, artifact: { filename: "research-brief-test.md", content, bytes: Buffer.byteLength(content), sha256: createHash("sha256").update(content).digest("hex"), sources: [{ id: "library:nutrition", title: "Nutrition", url: "https://medlineplus.gov/nutrition.html", kind: "reference", detail: "Nutrition reference" }], mode: withSummary ? "model-assisted" : "source-collection", summary: withSummary ? { points: [{ text: "Food needs vary by individual.", sourceIds: ["library:nutrition"] }], gaps: ["Full text was not assessed."] } : undefined, expiresAt: new Date(Date.now() + 60000).toISOString() } },
  ];
  return new Response(events.map((event) => JSON.stringify(event)).join("\n") + "\n");
}
beforeEach(() => vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => completedRun())));

describe("Agent Studio", () => {
  it("creates and saves a reusable agent with selected permissions", async () => {
    render(<AgentStudio />);
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    fireEvent.change(screen.getByLabelText("Agent name", { exact: true }), { target: { value: "My evidence agent" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /PubMed/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save agent on this device" }));
    expect(screen.getByRole("button", { name: /My evidence agent.*plugins/ })).toBeInTheDocument();
    const saved = JSON.parse(localStorage.getItem("ns-agent-definitions-v1")!);
    const agent = saved.find((item: { name: string }) => item.name === "My evidence agent");
    expect(agent.plugins).not.toContain("pubmed");
    expect(agent.plugins).toContain("artifact");
  });

  it("runs a task, shows its tool activity, and requires review before download", async () => {
    render(<AgentStudio />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "protein in vegetarian diets" } });
    fireEvent.click(screen.getByRole("button", { name: "Run agent" }));
    expect(await screen.findByRole("button", { name: "Approve & download" })).toBeInTheDocument();
    expect(screen.getByLabelText("Brief preview")).toHaveTextContent("Protein brief");
    expect(screen.getByRole("list", { name: "Agent steps" })).toHaveTextContent("1 source retrieved");
    expect(screen.queryByText(/browser download started/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reject export" }));
    expect(screen.queryByRole("button", { name: "Approve & download" })).not.toBeInTheDocument();
    expect(screen.getByText("Export rejected")).toBeInTheDocument();
  });

  it("sends selected depth and displays source-linked answers with the executed question", async () => {
    vi.mocked(fetch).mockImplementation(async () => completedRun(true));
    render(<AgentStudio />);
    fireEvent.change(screen.getByLabelText("Search terms (optional)"), { target: { value: "vegetarian protein" } });
    fireEvent.change(screen.getByLabelText(/Research depth/), { target: { value: "quick" } });
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "protein in vegetarian diets" } });
    fireEvent.click(screen.getByRole("button", { name: "Run agent" }));
    await screen.findByRole("button", { name: "Approve & download" });
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)).searchTerms).toBe("vegetarian protein");
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)).agent.depth).toBe("quick");
    expect(screen.getByRole("link", { name: "Citation 1: Nutrition" })).toHaveAttribute("href", "https://medlineplus.gov/nutrition.html");
    expect(screen.getByLabelText("Source-linked answer")).toHaveTextContent("Food needs vary by individual.");
    expect(screen.getByText("Full text was not assessed.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "unsent draft" } });
    expect(screen.getByText("protein in vegetarian diets")).toBeInTheDocument();
    expect(screen.getByLabelText("Source coverage")).toHaveTextContent("Reference notes");
  });

  it("creates an opted-in server job and reopens its result after refresh", async () => {
    const at = new Date().toISOString();
    const artifact = JSON.parse((await completedRun().text()).trim().split("\n").at(-1)!).artifact;
    let job = { id: runId, state: "queued", createdAt: at, expiresAt: new Date(Date.now() + 86400000).toISOString(), resumable: true,
      snapshot: { request: { agent: RESEARCH_AGENT, task: "vegetarian nutrition" }, plan: [], steps: [], artifact: undefined as unknown } };
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      if (!init?.method) return Response.json({ jobs: job.state === "queued" ? [] : [job] });
      const body = JSON.parse(String(init.body));
      if (body.action === "create") job = { ...job, snapshot: { ...job.snapshot, request: body.request } };
      if (body.action === "resume") job = { ...job, state: "approval", resumable: false, snapshot: { ...job.snapshot, artifact } };
      if (body.action === "reject") job = { ...job, state: "rejected" };
      return Response.json({ job });
    });
    const view = render(<AgentStudio />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Save server checkpoints for this run/ }));
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "vegetarian nutrition" } });
    fireEvent.click(screen.getByRole("button", { name: "Run agent" }));
    await screen.findByRole("button", { name: "Approve & download" });
    expect(screen.getByRole("button", { name: "Open job" })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.body && JSON.parse(String(init.body)).action === "create")).toBe(true);
    view.unmount();
    render(<AgentStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Open job" }));
    expect(screen.getByLabelText("Agent task")).toHaveValue("vegetarian nutrition");
    fireEvent.click(screen.getByRole("button", { name: "Reject export" }));
    await waitFor(() => expect(screen.getByText("Export rejected")).toBeInTheDocument());
    expect(job.state).toBe("rejected");
  });

  it("stops an in-flight run and allows a new task", async () => {
    vi.mocked(fetch).mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true });
    }));
    render(<AgentStudio />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "protein" } });
    fireEvent.click(screen.getByRole("button", { name: "Run agent" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop run" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Run agent" })).toBeEnabled());
    expect(screen.getByText("Stopped")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve & download" })).not.toBeInTheDocument();
  });

  it("saves the executed task and restores its result after remount without rerunning it", async () => {
    const view = render(<AgentStudio />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "protein in vegetarian diets" } });
    fireEvent.click(screen.getByRole("button", { name: "Run agent" }));
    await screen.findByRole("button", { name: "Approve & download" });
    // A new, unsent draft must not rename the task that produced this result.
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "sleep duration" } });
    fireEvent.click(screen.getByRole("button", { name: "Save result on this device" }));
    view.unmount();
    render(<AgentStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Restore result: protein in vegetarian diets" }));
    expect(screen.getByLabelText("Agent task")).toHaveValue("protein in vegetarian diets");
    expect(screen.getByLabelText("Brief preview")).toHaveTextContent("Protein brief");
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Reject export" }));
    const retained = JSON.parse(localStorage.getItem("ns-agent-run-history-v1")!);
    expect(retained[0].status).toBe("rejected");
  });
});
