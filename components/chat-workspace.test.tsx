import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import ChatWorkspace from "./chat-workspace";

vi.mock("./chat", () => ({ default: () => <p>Health conversation</p> }));
vi.mock("./thread-sidebar", () => ({ default: () => <p>Conversation history</p> }));
vi.mock("./auth-nav", () => ({ default: () => null }));
vi.mock("./task-chat", () => ({ default: function Tasks() {
  const [started, setStarted] = useState(false);
  return <button onClick={() => setStarted(true)}>{started ? "Task in progress" : "Start test task"}</button>;
} }));

describe("chat workspace modes", () => {
  it("keeps a task mounted when switching back to health chat", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    render(<ChatWorkspace />);
    await screen.findByRole("button", { name: "Agent tasks" });
    expect(screen.getByText("Health conversation")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Agent tasks" }));
    expect(screen.getByText("Health conversation")).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Start test task" }));
    fireEvent.click(screen.getByRole("button", { name: "Health chat" }));
    expect(screen.getByText("Task in progress")).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Agent tasks" }));
    expect(screen.getByText("Task in progress")).toBeVisible();
    expect(screen.getByRole("button", { name: "Agent tasks" })).toHaveAttribute("aria-pressed", "true");
  });
});
