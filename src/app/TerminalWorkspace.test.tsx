import { useEffect, useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import * as bridge from "../ipc";
import { nextTermId, useStore } from "../store";
import type { RepoNode, WorktreeNode } from "../types";
import { MOCK } from "./settings/mocks";

const renderers = vi.hoisted(() => ({
  next: 0,
  mounted: vi.fn(),
  disposed: vi.fn(),
  startAgent: vi.fn(),
  startShell: vi.fn(),
}));

// Keep App's real routing, WorktreeView, WorkSurface and shared host. Replace
// xterm with an uncontrolled input so moving/recreating its DOM is observable;
// TerminalPane's separate tests cover the actual xterm and PTY byte contracts.
vi.mock("./TerminalPane", () => ({
  default: ({ termId, cwd, command, hidden, readOnly }: {
    termId: string; cwd: string; command?: string; hidden?: boolean; readOnly?: boolean;
  }) => {
    const [instance] = useState(() => ++renderers.next);
    useEffect(() => {
      renderers.mounted(termId, instance);
      if (!readOnly) void bridge.ipc.terminalOpen(termId, cwd, 80, 24, command);
      return () => { renderers.disposed(termId, instance); };
    }, []);
    return <div data-testid={`renderer-${termId}`} data-instance={instance} data-hidden={String(!!hidden)} data-readonly={String(!!readOnly)}>
      <textarea aria-label={`Input ${termId}`} defaultValue="" readOnly={readOnly} />
    </div>;
  },
}));
vi.mock("../store", async importOriginal => ({
  ...await importOriginal<typeof import("../store")>(),
  initSync: vi.fn(() => () => {}),
}));
vi.mock("./canopod/laneLaunch", () => ({
  useLaneLaunch: () => ({ agents: [], startAgent: renderers.startAgent, startShell: renderers.startShell }),
}));
vi.mock("./canopod/TopBar", () => ({
  TopBar: ({ onOverview, onSettings }: { onOverview: () => void; onSettings: () => void }) => <header>
    <button onClick={onOverview}>All worktrees</button><button onClick={onSettings}>Settings</button>
  </header>,
  AttentionPop: () => null,
}));
vi.mock("./canopod/SidebarNav", () => ({
  default: ({ onSelect }: { onSelect: (key: string) => void }) => <nav aria-label="Worktree navigation">
    <button onClick={() => onSelect("/repo/a")}>Worktree A</button>
    <button onClick={() => onSelect("/repo/b")}>Worktree B</button>
    <button onClick={() => onSelect("/repo/empty")}>Empty worktree</button>
  </nav>,
}));
vi.mock("./canopod/Overview", () => ({ default: () => <main aria-label="Worktree overview" /> }));
vi.mock("./settings/SettingsView", () => ({
  default: ({ onClose }: { onClose: () => void }) => <main aria-label="Application settings"><button onClick={onClose}>Close settings</button></main>,
}));
vi.mock("./canopod/ServiceRail", () => ({ default: () => null }));
vi.mock("./canopod/StatusBar", () => ({ default: () => null }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: { getByLabel: vi.fn(async () => ({ close: vi.fn(async () => {}) })) },
}));

const worktree = (name: string): WorktreeNode => ({
  wtKey: `/repo/${name}`, path: `/repo/${name}`, branch: name, services: [],
  isMain: name === "a", dbName: null, git: null,
} as unknown as WorktreeNode);
const a = worktree("a"), b = worktree("b"), empty = worktree("empty");
const repo = { repoId: "repo", name: "Repo", path: "/repo", worktrees: [a, b, empty] } as RepoNode;

beforeEach(() => {
  renderers.next = 0;
  renderers.mounted.mockClear();
  renderers.disposed.mockClear();
  renderers.startAgent.mockClear();
  renderers.startShell.mockClear();
  vi.spyOn(bridge, "hasBackend").mockReturnValue(true);
  vi.spyOn(bridge.ipc, "getSettings").mockResolvedValue(MOCK);
  vi.spyOn(bridge.ipc, "terminalOpen").mockResolvedValue();
  vi.spyOn(bridge.ipc, "terminalClose").mockResolvedValue();
  useStore.setState({
    tree: [repo], selKey: a.wtKey, sessions: {}, activeTerm: {}, detachedTerms: new Set(), workspaceViews: {},
    logs: {}, notices: [], dismissedReminders: {}, creating: {}, removing: {}, query: "", addRepoOpen: false,
    primeLogs: vi.fn(), showToast: vi.fn(), toast: "",
  });
  for (const wt of repo.worktrees) useStore.getState().setWorkspaceLayout(wt.wtKey, "terminal");
});

function open(wt: WorktreeNode, title: string, kind: "agent" | "shell" = "shell") {
  const id = nextTermId(wt.wtKey, kind);
  useStore.getState().openSession({ id, wtKey: wt.wtKey, title, kind });
  return id;
}
const renderer = (id: string) => screen.getByTestId(`renderer-${id}`);
const input = (id: string) => screen.getByLabelText(`Input ${id}`) as HTMLTextAreaElement;

it("keeps five renderer instances, input and selection through actual App routes", async () => {
  const user = userEvent.setup();
  const ids = [open(a, "A1", "agent"), open(a, "A2"), open(a, "A3"), open(b, "B1", "agent"), open(b, "B2")];
  useStore.getState().setActiveTerm(a.wtKey, ids[0]);
  useStore.getState().setActiveTerm(b.wtKey, ids[3]);
  render(<App />);
  const nodes = ids.map(renderer);
  const draft = input(ids[0]);
  await user.type(draft, "git diff --cached");
  draft.setSelectionRange(4, 8);
  draft.scrollTop = 29;
  expect(bridge.ipc.terminalOpen).toHaveBeenCalledTimes(5);

  await user.click(screen.getByRole("button", { name: "Worktree B" }));
  expect(nodes[0]).toHaveAttribute("data-hidden", "true");
  expect(nodes[3]).toHaveAttribute("data-hidden", "false");
  await user.type(input(ids[3]), "npm test");
  await user.click(screen.getByRole("button", { name: "All worktrees" }));
  expect(screen.getByRole("main", { name: "Worktree overview" })).toBeInTheDocument();
  for (const node of nodes) {
    expect(node).toHaveAttribute("data-hidden", "true");
    expect(node.closest("[data-terminal-parking]")).not.toBeNull();
  }
  await user.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByRole("main", { name: "Application settings" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Close settings" }));
  await user.click(screen.getByRole("button", { name: "Worktree A" }));

  ids.forEach((id, index) => expect(renderer(id)).toBe(nodes[index]));
  expect(input(ids[0])).toBe(draft);
  expect(draft).toHaveValue("git diff --cached");
  expect([draft.selectionStart, draft.selectionEnd, draft.scrollTop]).toEqual([4, 8, 29]);
  expect(input(ids[3])).toHaveValue("npm test");
  expect(nodes[0]).toHaveAttribute("data-hidden", "false");
  expect(useStore.getState().activeTerm).toMatchObject({ [a.wtKey]: ids[0], [b.wtKey]: ids[3] });
  expect(renderers.mounted).toHaveBeenCalledTimes(5);
  expect(renderers.disposed).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalOpen).toHaveBeenCalledTimes(5);
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  expect(renderers.startAgent).not.toHaveBeenCalled();
  expect(renderers.startShell).not.toHaveBeenCalled();
});

it("keeps a hidden ended renderer and replaces only an explicitly restarted generation", async () => {
  const user = userEvent.setup();
  const id = open(a, "A1"), other = open(b, "B1");
  render(<App />);
  const original = renderer(id), otherRenderer = renderer(other);
  await user.type(input(id), "retained output and input");
  await user.click(screen.getByRole("button", { name: "All worktrees" }));
  act(() => useStore.getState().updateTerminalSession(id, 0, { generation: 7, running: false }));
  expect(renderer(id)).toBe(original);
  expect(original).toHaveAttribute("data-readonly", "true");
  await user.click(screen.getByRole("button", { name: "Worktree A" }));
  expect(input(id)).toHaveValue("retained output and input");
  expect(bridge.ipc.terminalOpen).toHaveBeenCalledTimes(2);
  expect(renderers.disposed).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Restart" }));
  await waitFor(() => expect(useStore.getState().sessions[a.wtKey][0].gen).toBe(1));
  expect(renderer(id)).not.toBe(original);
  expect(renderer(other)).toBe(otherRenderer);
  expect(renderers.disposed).toHaveBeenCalledExactlyOnceWith(id, Number(original.dataset.instance));
  expect(bridge.ipc.terminalClose).toHaveBeenCalledExactlyOnceWith(id);
  expect(bridge.ipc.terminalOpen).toHaveBeenCalledTimes(3);
  await user.click(screen.getByRole("button", { name: "Close A1" }));
  expect(screen.queryByTestId(`renderer-${id}`)).not.toBeInTheDocument();
  expect(renderer(other)).toBe(otherRenderer);
  expect(useStore.getState().sessions[b.wtKey][0].gen).toBe(0);
  expect(vi.mocked(bridge.ipc.terminalClose).mock.calls).toEqual([[id], [id]]);
});

it("parks detached ownership without an inline writer and reattaches only on Bring back", async () => {
  const user = userEvent.setup();
  const detached = open(a, "Detached"), other = open(b, "B1");
  useStore.getState().setTermDetached(detached, true);
  render(<App />);
  const otherRenderer = renderer(other);
  expect(screen.getByText("Running in a detached window")).toBeInTheDocument();
  expect(screen.queryByTestId(`renderer-${detached}`)).not.toBeInTheDocument();
  expect(bridge.ipc.terminalOpen).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Worktree B" }));
  await user.click(screen.getByRole("button", { name: "Settings" }));
  await user.click(screen.getByRole("button", { name: "Close settings" }));
  await user.click(screen.getByRole("button", { name: "Worktree A" }));
  expect(screen.queryByTestId(`renderer-${detached}`)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Bring back" }));
  expect(renderer(detached)).toHaveAttribute("data-hidden", "false");
  expect(renderer(other)).toBe(otherRenderer);
  expect(screen.getAllByTestId(`renderer-${detached}`)).toHaveLength(1);
  expect(useStore.getState().sessions[a.wtKey][0].gen).toBe(0);
  expect(bridge.ipc.terminalOpen).toHaveBeenCalledTimes(2);
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  expect(renderers.startShell).not.toHaveBeenCalled();
});

it("restores each worktree's layout and split ratio without opening an empty workspace", async () => {
  const user = userEvent.setup();
  const id = open(a, "A1");
  render(<App />);
  const original = renderer(id);
  await user.click(screen.getByRole("button", { name: "Logs alongside" }));
  fireEvent.keyDown(screen.getByRole("separator", { name: "Resize terminal pane" }), { key: "ArrowRight" });
  expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", "62");
  await user.click(screen.getByRole("button", { name: "Worktree B" }));
  expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Logs" }));
  await user.click(screen.getByRole("button", { name: "Worktree A" }));
  expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", "62");
  await user.click(screen.getByRole("button", { name: "Logs" }));
  await user.click(screen.getByRole("button", { name: "Settings" }));
  await user.click(screen.getByRole("button", { name: "Close settings" }));
  await user.click(screen.getByRole("button", { name: "Terminal" }));
  expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", "62");
  await user.click(screen.getByRole("button", { name: "Worktree B" }));
  expect(screen.getByRole("button", { name: "Logs" })).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "Empty worktree" }));
  expect(screen.getByText("Start working in this terminal")).toBeInTheDocument();
  expect(renderer(id)).toBe(original);
  expect(bridge.ipc.terminalOpen).toHaveBeenCalledTimes(1);
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  expect(renderers.startAgent).not.toHaveBeenCalled();
  expect(renderers.startShell).not.toHaveBeenCalled();
});
