import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorktreeNode } from "../../types";
import QaWorkspace from "./QaWorkspace";

vi.mock("./ClaudeChat", () => ({
  ClaudeChat: ({ worktreeId, onOpenTerminal }: { worktreeId: string; onOpenTerminal: () => void }) => (
    <div data-testid="chat"><label>{worktreeId} draft<input /></label><button onClick={onOpenTerminal}>Use terminal</button></div>
  ),
}));
vi.mock("./WorktreePreview", () => ({
  default: ({ wt, active, onClose }: { wt: WorktreeNode; active: boolean; onClose: () => void }) => (
    <div data-testid="preview" data-active={active}><label>{wt.branch} form<input /></label><button onClick={onClose}>Close preview</button></div>
  ),
}));

const wt = (branch: string): WorktreeNode => ({
  wtKey: `repo:${branch}`, branch, path: `/work/${branch}`, isMain: false, git: null,
  dbName: null, setup: null, setupConfigured: false, pinned: false, services: [],
});
const first = wt("first");
const second = wt("second");

function Harness({ worktree, enabled = true }: { worktree: WorktreeNode; enabled?: boolean }) {
  const [command, setCommand] = useState("");
  return <QaWorkspace wt={worktree} enabled={enabled}>
    {(visible) => <label data-visible={visible}>Command<input value={command} onChange={e => setCommand(e.target.value)} /></label>}
  </QaWorkspace>;
}

describe("Canopod QA workspace", () => {
  it("keeps the terminal, chat and app mounted during view changes", () => {
    render(<Harness worktree={first} />);
    const command = screen.getByLabelText("Command");
    fireEvent.change(command, { target: { value: "git st" } });
    fireEvent.click(screen.getByRole("button", { name: "Chat + preview" }));
    const chat = screen.getByLabelText("repo:first draft");
    const form = screen.getByLabelText("first form");
    fireEvent.change(chat, { target: { value: "Where is this change?" } });
    fireEvent.change(form, { target: { value: "unsaved form" } });
    fireEvent.click(screen.getByRole("button", { name: "Claude chat" }));
    expect(screen.getByTestId("preview")).toHaveAttribute("data-active", "false");
    fireEvent.click(screen.getByRole("button", { name: "App preview" }));
    expect(screen.getByLabelText("first form")).toBe(form);
    expect(form).toHaveValue("unsaved form");
    fireEvent.click(screen.getByRole("button", { name: "Chat + preview" }));
    expect(screen.getByLabelText("repo:first draft")).toBe(chat);
    expect(chat).toHaveValue("Where is this change?");
    fireEvent.click(screen.getByRole("button", { name: "Use terminal" }));
    expect(screen.getByLabelText("Command")).toBe(command);
    expect(command).toHaveValue("git st");
  });

  it("never shows the previous branch's tools in a new worktree", () => {
    const { rerender } = render(<Harness worktree={first} />);
    fireEvent.click(screen.getByRole("button", { name: "Chat + preview" }));
    rerender(<Harness worktree={second} />);
    expect(screen.queryByTestId("chat")).not.toBeInTheDocument();
    expect(screen.queryByTestId("preview")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chat + preview" }));
    expect(screen.getByLabelText("repo:second draft")).toBeVisible();
    expect(screen.getByLabelText("second form")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
    expect(screen.queryByTestId("preview")).not.toBeInTheDocument();
    expect(screen.getByLabelText("repo:second draft")).toBeVisible();
  });

  it("keeps the existing UI on surfaces with no native backend", () => {
    render(<Harness worktree={first} enabled={false} />);
    expect(screen.queryByRole("navigation", { name: "Worktree tools" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Command")).toBeVisible();
  });
});
