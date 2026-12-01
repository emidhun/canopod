import { useEffect, useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import * as bridge from "../ipc";
import { nextTermId, useStore } from "../store";
import type { RepoNode, WorktreeNode } from "../types";
import type { AttnItem } from "./nextAction";
import { MOCK } from "./settings/mocks";

const terminal = vi.hoisted(() => ({
  count: 0, mount: vi.fn(), dispose: vi.fn(), find: vi.fn(), startAgent: vi.fn(), startShell: vi.fn(),
}));
vi.mock("./TerminalPane", () => ({
  requestTerminalSearch: terminal.find,
  default: ({ termId, hidden, readOnly }: { termId: string; hidden?: boolean; readOnly?: boolean }) => {
    const [instance] = useState(() => ++terminal.count);
    useEffect(() => {
      terminal.mount(termId, instance);
      return () => { terminal.dispose(termId, instance); };
    }, []);
    return <div className="xterm" data-testid={`terminal-${termId}`} data-instance={instance} data-hidden={String(!!hidden)}>
      <textarea className="xterm-helper-textarea" aria-label={`Terminal input ${termId}`} readOnly={readOnly} defaultValue="" />
    </div>;
  },
}));
vi.mock("../store", async importOriginal => ({ ...await importOriginal<typeof import("../store")>(), initSync: vi.fn(() => () => {}) }));
vi.mock("./canopod/laneLaunch", () => ({ useLaneLaunch: () => ({ agents: [], startAgent: terminal.startAgent, startShell: terminal.startShell }) }));
vi.mock("./canopod/TopBar", () => ({
  TopBar: ({ onAgentMode, onSettings, onOverview }: { onAgentMode?: () => void; onSettings: () => void; onOverview: () => void }) => <header>
    {onAgentMode && <button onClick={onAgentMode}>Agent mode</button>}<button onClick={onSettings}>Settings</button><button onClick={onOverview}>Global overview</button>
  </header>,
  AttentionPop: ({ items, onPick }: { items: AttnItem[]; onPick: (item: AttnItem) => void }) => <aside role="dialog" aria-label="Global activity">
    Service crash and background operations
    {items.map(item => <button key={item.id} onClick={() => onPick(item)}>{item.title}</button>)}
  </aside>,
}));
vi.mock("./canopod/SidebarNav", () => ({
  default: ({ onSelect }: { onSelect: (id: string) => void }) => <nav aria-label="Worktree navigation">
    <button onClick={() => onSelect("/repo/a")}>Worktree A</button><button onClick={() => onSelect("/repo/b")}>Worktree B</button>
  </nav>,
}));
vi.mock("./canopod/Overview", () => ({ default: () => <main aria-label="Worktree overview" /> }));
vi.mock("./settings/SettingsView", () => ({
  default: ({ onClose }: { onClose: () => void }) => <main aria-label="Application settings"><input aria-label="Unsaved settings draft" defaultValue="" /><button onClick={onClose}>Close settings</button></main>,
}));
vi.mock("./canopod/ServiceRail", () => ({ default: () => <div aria-label="Service controls">Existing service controls</div> }));
vi.mock("./canopod/StatusBar", () => ({ default: () => null }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const wt = (branch: string): WorktreeNode => ({ wtKey: `/repo/${branch}`, path: `/repo/${branch}`, branch, services: [], isMain: branch === "a", dbName: null, git: null } as unknown as WorktreeNode);
const a = wt("a"), b = wt("b");
const repo = { repoId: "repo", name: "Repository", path: "/repo", worktrees: [a, b] } as RepoNode;
beforeEach(() => {
  terminal.count = 0;
  terminal.mount.mockClear(); terminal.dispose.mockClear(); terminal.find.mockClear();
  terminal.startAgent.mockReset(); terminal.startShell.mockReset();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  vi.spyOn(bridge, "hasBackend").mockReturnValue(true);
  vi.spyOn(bridge.ipc, "getSettings").mockResolvedValue(MOCK);
  vi.spyOn(bridge.ipc, "terminalOpen").mockResolvedValue();
  vi.spyOn(bridge.ipc, "terminalClose").mockResolvedValue();
  useStore.setState({ tree: [repo], selKey: a.wtKey, sessions: {}, activeTerm: {}, workspaceViews: {}, detachedTerms: new Set(),
    logs: {}, notices: [], dismissedReminders: {}, creating: {}, removing: {}, query: "", addRepoOpen: false,
    primeLogs: vi.fn(), showToast: vi.fn(), toast: "", showSwitchBranch: false });
  useStore.getState().setWorkspaceLayout(a.wtKey, "terminal");
  useStore.getState().setWorkspaceLayout(b.wtKey, "terminal");
});
function open(worktree: WorktreeNode, title: string) {
  const id = nextTermId(worktree.wtKey, "shell");
  useStore.getState().openSession({ id, wtKey: worktree.wtKey, kind: "shell", title });
  return id;
}
const input = (id: string) => screen.getByLabelText(`Terminal input ${id}`) as HTMLTextAreaElement;
const node = (id: string) => screen.getByTestId(`terminal-${id}`);
function key(target: HTMLElement, key: string, modifiers: Partial<KeyboardEventInit> = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers });
  fireEvent(target, event);
  return event;
}
async function paletteAction(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(screen.getByRole("button", { name: "Command palette" }));
  await user.click(screen.getByRole("button", { name }));
}

it("retains terminal DOM and unfinished input across Agent menus, focus, panels, settings and Worktrees", async () => {
  const user = userEvent.setup(), id = open(a, "Shell A"), other = open(b, "Shell B");
  render(<App />);
  const original = node(id), otherNode = node(other);
  await user.type(input(id), "git diff --stat");
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  expect(screen.getByRole("region", { name: "Agent workspace" })).toBeInTheDocument();
  expect(node(id)).toBe(original);
  await user.click(screen.getByRole("button", { name: "Toggle side panel" }));
  expect(screen.getByRole("complementary", { name: "Worktree context" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Focus terminal" }));
  expect(screen.getByRole("region", { name: "Agent workspace" })).toHaveClass("ag-workspace--focus");
  expect(screen.getByRole("button", { name: "Canopod menu" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Exit focus" }));
  await user.click(screen.getByRole("button", { name: "Services" }));
  expect(screen.getByRole("complementary", { name: "Worktree services" })).toHaveTextContent("Existing service controls");
  await user.click(screen.getByRole("button", { name: "Close side panel" }));
  await user.click(screen.getByRole("button", { name: "Canopod menu" }));
  await user.click(screen.getByRole("menuitem", { name: "Settings & keyboard shortcuts…" }));
  expect(screen.getByRole("main", { name: "Application settings" })).toBeInTheDocument();
  expect(node(id)).toHaveAttribute("data-hidden", "true");
  await user.click(screen.getByRole("button", { name: "Close settings" }));
  expect(screen.getByRole("region", { name: "Agent workspace" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Canopod menu" }));
  await user.click(screen.getByRole("menuitem", { name: "Worktrees" }));
  expect(screen.getByRole("navigation", { name: "Worktree navigation" })).toBeInTheDocument();
  expect(node(id)).toBe(original);
  expect(node(other)).toBe(otherNode);
  expect(input(id)).toHaveValue("git diff --stat");
  expect(terminal.mount).toHaveBeenCalledTimes(2);
  expect(terminal.dispose).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalOpen).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  expect(terminal.startShell).not.toHaveBeenCalled();
  expect(terminal.startAgent).not.toHaveBeenCalled();
});

it("routes numeric shortcuts to Worktree layouts or Agent tabs according to the current mode", async () => {
  const user = userEvent.setup(), first = open(a, "First"), second = open(a, "Second");
  render(<App />);
  await waitFor(() => expect(bridge.ipc.getSettings).toHaveBeenCalled());
  input(second).focus();
  key(input(second), "1", { metaKey: true });
  expect(screen.getByRole("button", { name: "Logs" })).toHaveAttribute("aria-pressed", "true");
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(second);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  input(second).focus();
  key(input(second), "1", { metaKey: true });
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(first);
  expect(screen.getByRole("tab", { name: /First.*Running/ })).toHaveAttribute("aria-selected", "true");
  expect(terminal.mount).toHaveBeenCalledTimes(2);
  expect(terminal.dispose).not.toHaveBeenCalled();
});

it.each(["MacIntel", "Linux x86_64"])("leaves raw terminal Ctrl+W/D/F/T untouched on %s", async platform => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  const user = userEvent.setup(), id = open(a, "Shell");
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  input(id).focus();
  for (const letter of ["w", "d", "f", "t"]) {
    const event = key(input(id), letter, { ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
  }
  expect(useStore.getState().sessions[a.wtKey]).toHaveLength(1);
  expect(terminal.startShell).not.toHaveBeenCalled();
  expect(terminal.find).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  const event = key(input(id), "f", platform === "MacIntel" ? { metaKey: true } : { ctrlKey: true, altKey: true });
  expect(event.defaultPrevented).toBe(true);
  expect(terminal.find).toHaveBeenCalledExactlyOnceWith(id);
});

it("honors remapping and leaves Agent shortcuts alone while a menu or text field owns input", async () => {
  vi.mocked(bridge.ipc.getSettings).mockResolvedValue({ ...MOCK, keybindings: { "agent-panel": "Mod+Alt+p" } });
  const user = userEvent.setup(), id = open(a, "Shell");
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  input(id).focus();
  key(input(id), "\\", { metaKey: true });
  expect(screen.queryByRole("complementary", { name: "Worktree context" })).not.toBeInTheDocument();
  key(input(id), "p", { metaKey: true, altKey: true });
  expect(screen.getByRole("complementary", { name: "Worktree context" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Close side panel" }));
  const search = screen.getByRole("textbox", { name: "Find sessions or worktrees" });
  search.focus();
  expect(key(search, "p", { metaKey: true, altKey: true }).defaultPrevented).toBe(false);
  expect(screen.queryByRole("complementary", { name: "Worktree context" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Canopod menu" }));
  const menu = screen.getByRole("menu", { name: "Canopod" });
  const worktrees = within(menu).getByRole("menuitem", { name: "Worktrees" });
  worktrees.focus();
  expect(key(worktrees, "p", { metaKey: true, altKey: true }).defaultPrevented).toBe(false);
  expect(screen.queryByRole("complementary", { name: "Worktree context" })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Canopod menu" })).toHaveFocus();
});

it("opens global activity and existing management actions from Agent mode", async () => {
  const user = userEvent.setup();
  open(a, "Shell");
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  await user.click(screen.getByRole("button", { name: "Activity" }));
  expect(screen.getByRole("dialog", { name: "Global activity" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Worktree and session menu" }));
  const menu = screen.getByRole("menu", { name: "Worktree and session" });
  for (const label of ["Manage worktree", "Context…", "Review changes…", "Pull", "Sync submodules", "Run setup…", "Database…", "Services", "Copy path"]) {
    expect(within(menu).getByRole("menuitem", { name: label })).toBeEnabled();
  }
  await user.click(within(menu).getByRole("menuitem", { name: "Manage worktree" }));
  expect(screen.getByRole("navigation", { name: "Worktree navigation" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Agent workspace" })).not.toBeInTheDocument();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});

it("applies palette layouts to Agent mode while preserving Worktrees presentation", async () => {
  const user = userEvent.setup(), id = open(a, "Shell");
  useStore.getState().setWorkspaceLayout(a.wtKey, "runtime");
  useStore.getState().setWorkspaceTerminalRatio(a.wtKey, .7);
  render(<App />);
  const original = node(id);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  expect(original).toHaveAttribute("data-hidden", "false");
  await paletteAction(user, /^Layout: Logs(?:\s|$)/);
  expect(original).toHaveAttribute("data-hidden", "true");
  await paletteAction(user, /^Layout: Terminal(?:\s*⌘2)?$/);
  expect(original).toHaveAttribute("data-hidden", "false");
  await paletteAction(user, /^Layout: Terminal \+ logs/);
  expect(screen.getByRole("separator", { name: "Resize terminal pane" })).toHaveAttribute("aria-valuenow", "60");
  expect(useStore.getState().workspaceViews[a.wtKey].layout).toMatchObject({ preset: "logs", terminalRatio: .7 });
  await user.click(screen.getByRole("button", { name: "Canopod menu" }));
  await user.click(screen.getByRole("menuitem", { name: "Worktrees" }));
  expect(screen.getByRole("button", { name: "Logs" })).toHaveAttribute("aria-pressed", "true");
  expect(original).toHaveAttribute("data-hidden", "true");
  expect(node(id)).toBe(original);
  expect(terminal.dispose).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});

it("reveals the actual launched agent when Start agent here is chosen from Agent Logs", async () => {
  const user = userEvent.setup(), shell = open(a, "Shell");
  terminal.startAgent.mockImplementation(async () => {
    const id = nextTermId(a.wtKey, "agent");
    useStore.getState().openSession({ id, wtKey: a.wtKey, kind: "agent", title: "Started agent", command: "claude" });
  });
  render(<App />);
  const original = node(shell);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  await paletteAction(user, /^Layout: Logs(?:\s|$)/);
  expect(original).toHaveAttribute("data-hidden", "true");
  await paletteAction(user, /^Start agent here$/);
  const started = useStore.getState().activeTerm[a.wtKey]!;
  expect(started).not.toBe(shell);
  expect(node(started)).toHaveAttribute("data-hidden", "false");
  expect(screen.getByRole("tab", { name: /Started agent.*Running/ })).toHaveAttribute("aria-selected", "true");
  expect(terminal.startAgent).toHaveBeenCalledExactlyOnceWith({ repo, wt: a });
  expect(node(shell)).toBe(original);
  expect(terminal.dispose).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});

it("restores immediate terminal input after focus and panel actions, and shows navigation from focus", async () => {
  const user = userEvent.setup(), id = open(a, "Shell");
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  await user.click(screen.getByRole("button", { name: "Toggle side panel" }));
  expect(screen.getByRole("complementary", { name: "Worktree context" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Focus terminal" }));
  await waitFor(() => expect(input(id)).toHaveFocus());
  expect(screen.queryByRole("complementary", { name: "Worktree context" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Toggle side panel" }));
  expect(screen.getByRole("complementary", { name: "Worktree context" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Close side panel" }));
  await waitFor(() => expect(input(id)).toHaveFocus());
  await user.click(screen.getByRole("button", { name: "Exit focus" }));
  await waitFor(() => expect(input(id)).toHaveFocus());
  expect(screen.getByRole("complementary", { name: "Worktree context" })).toBeInTheDocument();
  key(input(id), "Enter", { metaKey: true });
  expect(screen.getByRole("region", { name: "Agent workspace" })).toHaveClass("ag-workspace--focus");
  await waitFor(() => expect(input(id)).toHaveFocus());
  key(input(id), "B", { metaKey: true, shiftKey: true });
  expect(screen.getByRole("region", { name: "Agent workspace" })).not.toHaveClass("ag-workspace--focus");
  expect(screen.getByRole("complementary", { name: "Session navigator" })).toBeInTheDocument();
  expect(terminal.mount).toHaveBeenCalledTimes(1);
  expect(terminal.dispose).not.toHaveBeenCalled();
});

it("reveals the exact waiting agent from global Activity across worktrees and Agent Logs", async () => {
  const user = userEvent.setup(), first = open(a, "Shell A"), second = open(a, "Second shell A");
  const waiting = nextTermId(b.wtKey, "agent"), otherWaiting = nextTermId(b.wtKey, "agent");
  useStore.getState().openSession({ id: waiting, wtKey: b.wtKey, kind: "agent", title: "API worker", activity: "waiting" });
  useStore.getState().openSession({ id: otherWaiting, wtKey: b.wtKey, kind: "agent", title: "UI worker", activity: "waiting" });
  const other = open(b, "Shell B"), ids = [first, second, waiting, otherWaiting, other];
  render(<App />);
  const original = ids.map(node);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  await user.click(screen.getByTitle(b.path));
  await paletteAction(user, /^Layout: Logs(?:\s|$)/);
  expect(node(waiting)).toHaveAttribute("data-hidden", "true");
  await user.click(screen.getByTitle(a.path));
  await user.click(screen.getByRole("button", { name: /^Activity/ }));
  const activity = screen.getByRole("dialog", { name: "Global activity" });
  expect(within(activity).getByRole("button", { name: "UI worker is waiting for a decision" })).toBeInTheDocument();
  await user.click(within(activity).getByRole("button", { name: "API worker is waiting for a decision" }));
  expect(useStore.getState().selKey).toBe(b.wtKey);
  expect(useStore.getState().activeTerm[b.wtKey]).toBe(waiting);
  expect(node(waiting)).toHaveAttribute("data-hidden", "false");
  expect(node(otherWaiting)).toHaveAttribute("data-hidden", "true");
  expect(node(other)).toHaveAttribute("data-hidden", "true");
  ids.forEach((id, index) => expect(node(id)).toBe(original[index]));
  expect(terminal.mount).toHaveBeenCalledTimes(5);
  expect(terminal.dispose).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalOpen).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});

it("keeps settings mounted through global overview navigation until its close action", async () => {
  const user = userEvent.setup(), id = open(a, "Shell");
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  await user.click(screen.getByRole("button", { name: "Canopod menu" }));
  await user.click(screen.getByRole("menuitem", { name: "Settings & keyboard shortcuts…" }));
  const settings = screen.getByRole("main", { name: "Application settings" });
  const draft = within(settings).getByRole("textbox", { name: "Unsaved settings draft" });
  await user.type(draft, "Keep this unsaved edit");
  expect(screen.queryByRole("button", { name: "Agent mode" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Global overview" }));
  expect(screen.getByRole("main", { name: "Application settings" })).toBe(settings);
  expect(draft).toHaveValue("Keep this unsaved edit");
  expect(screen.queryByRole("region", { name: "Agent workspace" })).not.toBeInTheDocument();
  expect(node(id)).toHaveAttribute("data-hidden", "true");
  await user.click(within(settings).getByRole("button", { name: "Close settings" }));
  expect(screen.queryByRole("main", { name: "Application settings" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Agent workspace" })).toBeInTheDocument();
  expect(node(id)).toHaveAttribute("data-hidden", "false");
  expect(terminal.dispose).not.toHaveBeenCalled();
});
