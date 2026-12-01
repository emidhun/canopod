import { describe, expect, expectTypeOf, it } from "vitest";
import {
  createWorkspacePresentation, putWorkspaceTab, removeWorkspaceTab, restoreWorkspacePresentation,
  selectWorkspacePane, selectWorkspaceTab, serializeWorkspacePresentation, setWorkspaceDraft,
  setWorkspaceLayout, setWorkspaceTerminalRatio, workspaceIdentity, workspaceLayoutFromLegacy,
  workspaceLegacyPanes, type ProviderSessionId, type RunId, type SubagentId, type TaskId,
  type TerminalId, type WorkspacePresentation, type WorkspaceTab,
} from "./workspace";

const wt = "/repo/.worktrees/feature";
const terminalId = `${wt}::agent#legacy-launch-3`;
const terminal: WorkspaceTab = {
  id: workspaceIdentity("tab", "terminal-tab"), kind: "terminal", title: "Claude",
  terminal: { id: workspaceIdentity("terminal", terminalId), generation: 2 },
  run: {
    taskId: workspaceIdentity("task", "task-42"), runId: workspaceIdentity("run", "run-7"),
    providerId: workspaceIdentity("provider", "claude"),
    providerSessionId: workspaceIdentity("provider-session", "provider-session-9"),
    subagentId: workspaceIdentity("subagent", "child-4"),
  },
};
const file: WorkspaceTab = { id: workspaceIdentity("tab", "file-tab"), kind: "file", title: "index.ts", path: "src/index.ts" };
const chat: WorkspaceTab = { id: workspaceIdentity("tab", "chat-tab"), kind: "context", title: "Chat", section: "chat", taskId: workspaceIdentity("task", "task-42") };
const inventory = Object.freeze([Object.freeze({ id: terminalId, wtKey: wt, gen: 2, running: false, command: "claude private-prompt" })]);
const populated = () => [terminal, file, chat].reduce((state, tab) => putWorkspaceTab(state, tab), createWorkspacePresentation(wt));

describe("workspace identity and legacy presentation", () => {
  it("keeps backend and provider identities distinct while preserving existing terminal IDs verbatim", () => {
    expectTypeOf<TaskId>().not.toEqualTypeOf<RunId>();
    expectTypeOf<RunId>().not.toEqualTypeOf<TerminalId>();
    expectTypeOf<ProviderSessionId>().not.toEqualTypeOf<SubagentId>();
    const restored = restoreWorkspacePresentation(serializeWorkspacePresentation(populated()), wt, inventory);
    expect(restored.tabs[0]).toEqual(terminal);
    expect(restored.tabs[0].kind === "terminal" && restored.tabs[0].terminal.id).toBe(terminalId);
    expect(() => workspaceIdentity("task", " ")).toThrow(TypeError);
  });

  it.each([
    ["runtime", "logs", ["logs"]],
    ["agent", "terminal", ["shell"]],
    ["terminal", "terminal", ["shell"]],
    ["shell", "terminal-logs", ["shell", "logs"]],
    ["split", "terminal-logs", ["shell", "logs"]],
  ] as const)("migrates %s without inventing terminal sessions", (legacy, preset, panes) => {
    const restored = restoreWorkspacePresentation(JSON.stringify(legacy), wt);
    expect(restored.layout.preset).toBe(preset);
    expect(workspaceLegacyPanes(restored.layout)).toEqual(panes);
    expect(restored.tabs).toEqual([]);
    expect(restored.panes).toEqual([]);
  });

  it("normalizes legacy pane arrays and remembers companion logs and the divider across view changes", () => {
    expect(workspaceLayoutFromLegacy(["agent", "logs"]).preset).toBe("terminal-logs");
    expect(workspaceLayoutFromLegacy(["agent", "shell"]).preset).toBe("terminal");
    let state = setWorkspaceTerminalRatio(createWorkspacePresentation(wt, "split"), .71);
    state = setWorkspaceLayout(state, ["logs"]);
    expect(state.layout).toEqual({ preset: "logs", terminalRatio: .71, logsAlongside: true });
    state = restoreWorkspacePresentation(serializeWorkspacePresentation(state), wt);
    state = setWorkspaceLayout(state, state.layout.logsAlongside ? "shell" : "terminal");
    expect(state.layout).toEqual({ preset: "terminal-logs", terminalRatio: .71, logsAlongside: true });
    expect(setWorkspaceTerminalRatio(state, 9).layout.terminalRatio).toBe(.75);
    expect(setWorkspaceTerminalRatio(state, -1).layout.terminalRatio).toBe(.35);
    expect(setWorkspaceTerminalRatio(state, Number.NaN).layout.terminalRatio).toBe(.6);
  });
});

describe("scoped presentation transitions", () => {
  it("selects only real tabs/panes and closes a presentation tab without changing process records", () => {
    const processesBefore = JSON.stringify(inventory);
    const before = populated(), serializedBefore = serializeWorkspacePresentation(before);
    let state = selectWorkspaceTab(before, terminal.id);
    expect(state.selection.tabId).toBe(terminal.id);
    expect(state.selection.paneId).toBe("pane:terminal-tab");
    expect(selectWorkspaceTab(state, "stale")).toBe(state);
    expect(selectWorkspacePane(state, "stale")).toBe(state);
    state = selectWorkspacePane(state, "pane:file-tab");
    expect(state.selection.tabId).toBe(file.id);
    state = removeWorkspaceTab(state, file.id);
    expect(state.selection.tabId).toBe(chat.id);
    state = removeWorkspaceTab(state, terminal.id);
    expect(state.tabs).toEqual([chat]);
    expect(JSON.stringify(inventory)).toBe(processesBefore);
    expect(serializeWorkspacePresentation(before)).toBe(serializedBefore);
  });

  it("isolates drafts by worktree and tab, and never treats a draft as PTY input", () => {
    const other = putWorkspaceTab(createWorkspacePresentation("/other"), chat);
    let state = setWorkspaceDraft(populated(), chat.id, "Keep this chat draft");
    state = setWorkspaceDraft(state, file.id, "unsaved editor content");
    expect(setWorkspaceDraft(state, terminal.id, "rm -rf example")).toBe(state);
    expect(setWorkspaceDraft(state, "unknown", "orphan")).toBe(state);
    expect(other.drafts).toEqual([]);
    const restored = restoreWorkspacePresentation(serializeWorkspacePresentation(state), wt, inventory);
    expect(restored.drafts).toEqual([{ tabId: chat.id, text: "Keep this chat draft" }, { tabId: file.id, text: "unsaved editor content" }]);
    expect(restoreWorkspacePresentation(serializeWorkspacePresentation(state), "/other", inventory).tabs).toEqual([]);
    expect(restoreWorkspacePresentation(serializeWorkspacePresentation(state), "/other", inventory).drafts).toEqual([]);
    expect(removeWorkspaceTab(restored, chat.id).drafts).toEqual([{ tabId: file.id, text: "unsaved editor content" }]);
  });

  it("does not carry a draft into a different task or file when a tab ID is reused", () => {
    const state = setWorkspaceDraft(setWorkspaceDraft(populated(), chat.id, "Task A"), file.id, "File A");
    expect(putWorkspaceTab(state, { ...chat, title: "Renamed" }).drafts).toEqual(state.drafts);
    expect(putWorkspaceTab(state, { ...chat, taskId: workspaceIdentity("task", "task-B") }).drafts).toEqual([{ tabId: file.id, text: "File A" }]);
    expect(putWorkspaceTab(state, { ...file, path: "src/other.ts" }).drafts).toEqual([{ tabId: chat.id, text: "Task A" }]);
    expect(putWorkspaceTab(state, { id: file.id, title: "Preview", kind: "preview", url: "http://localhost:3000" }).drafts).toEqual([{ tabId: chat.id, text: "Task A" }]);
  });

  it("refuses a pane ID collision without replacing another tab", () => {
    const state = putWorkspaceTab(createWorkspacePresentation(wt), file);
    expect(putWorkspaceTab(state, chat, workspaceIdentity("pane", "pane:file-tab"))).toBe(state);
  });
});

describe("versioned presentation restoration", () => {
  it.each([
    { current: [] },
    { current: [{ id: terminalId, wtKey: wt, gen: 3 }] },
    { current: [{ id: terminalId, wtKey: "/different-worktree", gen: 2 }] },
  ])("drops unmatched terminal executions and repairs selection without spawning replacements", ({ current }) => {
    const state = selectWorkspaceTab(populated(), terminal.id);
    const restored = restoreWorkspacePresentation(serializeWorkspacePresentation(state), wt, current);
    expect(restored.tabs.map(t => t.kind)).toEqual(["file", "context"]);
    expect(restored.panes.some(p => p.tabId === terminal.id)).toBe(false);
    expect(restored.selection).toEqual({ tabId: file.id, paneId: "pane:file-tab" });
  });

  it("rejects future versions, invalid JSON, and foreign scope without guessing backend state", () => {
    const state = populated();
    for (const invalid of ["{broken", { ...state, schemaVersion: 2 }, { ...state, scope: "processes" }]) {
      expect(restoreWorkspacePresentation(invalid, wt, inventory)).toEqual(createWorkspacePresentation(wt));
    }
  });

  it("sanitizes malformed tabs, duplicate IDs, unsafe preview addresses and stale pane/draft references", () => {
    const state = populated();
    const restored = restoreWorkspacePresentation({
      ...state,
      tabs: [file, file, { ...terminal, terminal: { id: terminalId, generation: -1 } }, { id: "bad", kind: "preview", title: "Bad", url: "javascript:alert(1)" }, { id: "unknown", kind: "future" }],
      panes: [
        { id: "valid", kind: "file", tabId: file.id },
        { id: "valid", kind: "file", tabId: file.id },
        { id: "mismatch", kind: "terminal", tabId: file.id },
        { id: "missing", kind: "file", tabId: "removed" },
      ],
      selection: { tabId: "removed", paneId: "missing" },
      drafts: [{ tabId: "removed", text: "orphan" }, { tabId: file.id, text: "keep" }, { tabId: file.id, text: "duplicate" }],
    }, wt, inventory);
    expect(restored.tabs).toEqual([file]);
    expect(restored.panes).toEqual([{ id: "valid", kind: "file", tabId: file.id }]);
    expect(restored.selection).toEqual({ tabId: file.id, paneId: "valid" });
    expect(restored.drafts).toEqual([{ tabId: file.id, text: "keep" }]);
  });

  it("serializes only presentation fields even if runtime fields were accidentally attached", () => {
    const state = {
      ...populated(), processes: inventory, command: "secret", running: true,
      tabs: [{ ...terminal, command: "secret", buffer: "private terminal bytes", terminal: { ...(terminal.kind === "terminal" ? terminal.terminal : {}), running: true } }],
    } as unknown as WorkspacePresentation;
    const serialized = serializeWorkspacePresentation(state);
    expect(serialized).not.toMatch(/secret|running|buffer|processes|private terminal/);
    expect(JSON.parse(serialized).scope).toBe("presentation");
    // With no authoritative inventory, a stored reference is not reattached.
    expect(restoreWorkspacePresentation(serialized, wt).tabs).toEqual([]);
  });
});
