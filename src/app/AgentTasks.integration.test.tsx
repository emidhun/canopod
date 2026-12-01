import { useEffect, useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import * as bridge from "../ipc";
import { nextTermId, useStore } from "../store";
import { AGENT_TASKS_STORAGE_KEY, useAgentTasks, type AgentTask } from "../agentTasks";
import type { LaneSession } from "../store";
import type { RepoNode, WorktreeNode } from "../types";
import type { AttnItem } from "./nextAction";
import { MOCK } from "./settings/mocks";
import { readWtContext, seedWtContext } from "./WorktreeContext";

const terminals = vi.hoisted(() => ({
  next: 0, mounted: vi.fn(), disposed: vi.fn(), find: vi.fn(), startAgent: vi.fn(), startShell: vi.fn(),
}));
// Exercise the production App, navigator, WorkSurface and persistent portal host.
// An uncontrolled textarea reveals accidental renderer remounts and focus theft.
vi.mock("./TerminalPane", () => ({
  requestTerminalSearch: terminals.find,
  default: ({ termId, hidden, readOnly }: { termId: string; hidden?: boolean; readOnly?: boolean }) => {
    const [instance] = useState(() => ++terminals.next);
    useEffect(() => {
      terminals.mounted(termId, instance);
      return () => { terminals.disposed(termId, instance); };
    }, []);
    return <div className="xterm" data-testid={`terminal-${termId}`} data-instance={instance} data-hidden={String(!!hidden)}>
      <textarea className="xterm-helper-textarea" aria-label={`Terminal input ${termId}`} readOnly={readOnly} defaultValue="" />
    </div>;
  },
}));
vi.mock("../store", async original => ({ ...await original<typeof import("../store")>(), initSync: vi.fn(() => () => {}) }));
vi.mock("./canopod/laneLaunch", () => ({ useLaneLaunch: () => ({ agents: [], startAgent: terminals.startAgent, startShell: terminals.startShell }) }));
vi.mock("./canopod/TopBar", () => ({
  TopBar: ({ onAgentMode, onSettings }: { onAgentMode?: () => void; onSettings: () => void }) => <header>
    {onAgentMode && <button onClick={onAgentMode}>Agent mode</button>}<button onClick={onSettings}>Settings</button>
  </header>,
  AttentionPop: ({ items, onPick }: { items: AttnItem[]; onPick: (item: AttnItem) => void }) => <aside role="dialog" aria-label="Global activity">
    {items.map(item => <button key={item.id} onClick={() => onPick(item)}>{item.title}</button>)}
  </aside>,
}));
vi.mock("./canopod/SidebarNav", () => ({ default: ({ onSelect }: { onSelect: (id: string) => void }) => <nav aria-label="Worktree navigation">
  <button onClick={() => onSelect("/repo-one/main")}>Repository One main</button>
  <button onClick={() => onSelect("/repo-two/main")}>Repository Two main</button>
</nav> }));
vi.mock("./canopod/Overview", () => ({ default: () => <main aria-label="Worktree overview" /> }));
vi.mock("./settings/SettingsView", () => ({ default: ({ onClose }: { onClose: () => void }) => <main aria-label="Application settings"><button onClick={onClose}>Close settings</button></main> }));
vi.mock("./canopod/ServiceRail", () => ({ default: ({ wt }: { wt: WorktreeNode }) => <div aria-label="Service controls">Services for {wt.path}</div> }));
vi.mock("./canopod/StatusBar", () => ({ default: () => null }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const worktree = (repo: string): WorktreeNode => ({
  wtKey: `/${repo}/main`, path: `/${repo}/main`, branch: "main", services: [], isMain: true,
  dbName: null, git: null, setup: null, setupConfigured: false, pinned: false,
});
const a = worktree("repo-one"), b = worktree("repo-two");
const repositories: RepoNode[] = [
  { repoId: "one", name: "Repository One", path: "/repo-one", worktrees: [a] },
  { repoId: "two", name: "Repository Two", path: "/repo-two", worktrees: [b] },
];
let ids: { a: string; aSecond: string; aThird: string; b: string; waiting: string };

beforeEach(() => {
  localStorage.clear();
  useAgentTasks.getState().reloadFromStorage();
  terminals.next = 0;
  terminals.mounted.mockClear(); terminals.disposed.mockClear(); terminals.find.mockClear();
  terminals.startAgent.mockReset(); terminals.startShell.mockReset();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  vi.spyOn(bridge, "hasBackend").mockReturnValue(true);
  vi.spyOn(bridge.ipc, "getSettings").mockResolvedValue(MOCK);
  vi.spyOn(bridge.ipc, "terminalOpen").mockResolvedValue();
  vi.spyOn(bridge.ipc, "terminalClose").mockResolvedValue();
  vi.spyOn(bridge.ipc, "terminalWrite").mockResolvedValue();
  vi.spyOn(bridge.ipc, "writeWorktreeContext").mockResolvedValue();
  vi.spyOn(bridge.ipc, "terminalGetBuffer").mockResolvedValue(null);
  useStore.setState({ tree: repositories, selKey: a.wtKey, sessions: {}, activeTerm: {}, workspaceViews: {}, detachedTerms: new Set(),
    logs: {}, notices: [], dismissedReminders: {}, creating: {}, removing: {}, query: "", addRepoOpen: false,
    primeLogs: vi.fn(), showToast: vi.fn(), toast: "", showSwitchBranch: false });
  for (const wt of [a, b]) useStore.getState().setWorkspaceLayout(wt.wtKey, "terminal");
  ids = {
    a: open(a, "Alpha shell"), aSecond: open(a, "Alpha second"), aThird: open(a, "Alpha third"),
    b: open(b, "Bravo shell"), waiting: open(b, "Bravo worker", "agent", "waiting"),
  };
  useStore.getState().setActiveTerm(a.wtKey, ids.a);
  useStore.getState().setActiveTerm(b.wtKey, ids.b);
});
function open(wt: WorktreeNode, title: string, kind: LaneSession["kind"] = "shell", activity?: LaneSession["activity"]) {
  const id = nextTermId(wt.wtKey, kind);
  useStore.getState().openSession({ id, wtKey: wt.wtKey, kind, title, ...(activity ? { activity } : {}) });
  return id;
}
const input = (id: string) => screen.getByLabelText(`Terminal input ${id}`) as HTMLTextAreaElement;
const renderer = (id: string) => screen.getByTestId(`terminal-${id}`);
const allIds = () => Object.values(ids);
const assertNoProcessSideEffects = () => {
  expect(terminals.startAgent).not.toHaveBeenCalled();
  expect(terminals.startShell).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalOpen).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalWrite).not.toHaveBeenCalled();
  expect(bridge.ipc.writeWorktreeContext).not.toHaveBeenCalled();
};
async function enterAgent(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
}
async function createTask(user: ReturnType<typeof userEvent.setup>, title: string, wt: WorktreeNode, session?: string) {
  await user.click(screen.getByRole("button", { name: "New task" }));
  const dialog = screen.getByRole("dialog", { name: "Create task" });
  await user.type(within(dialog).getByRole("textbox", { name: "Task title" }), title);
  await user.selectOptions(within(dialog).getByRole("combobox", { name: "Worktree" }), wt.wtKey);
  if (session) await user.selectOptions(within(dialog).getByRole("combobox", { name: /Attach session/ }), session);
  await user.click(within(dialog).getByRole("button", { name: "Create task" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Create task" })).not.toBeInTheDocument());
}
async function openTask(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(screen.getByRole("button", { name: `Open task ${title}` }));
}

it("peeks across identical branch names without changing selection, input, focus or five renderer identities", async () => {
  const user = userEvent.setup();
  await enterAgent(user);
  await createTask(user, "Alpha task", a, ids.a);
  await createTask(user, "Bravo task", b, ids.b);
  await openTask(user, "Alpha task");
  const original = allIds().map(renderer);
  await user.type(input(ids.a), "git diff --cached");
  input(ids.a).setSelectionRange(4, 8);
  const before = { selKey: useStore.getState().selKey, activeTerm: { ...useStore.getState().activeTerm } };
  await user.click(screen.getByRole("button", { name: "Peek task Bravo task" }));
  expect(useStore.getState().selKey).toBe(before.selKey);
  expect(useStore.getState().activeTerm).toEqual(before.activeTerm);
  expect(input(ids.a)).toHaveValue("git diff --cached");
  expect(input(ids.a)).toHaveFocus();
  expect(input(ids.a).selectionStart).toBe(4);
  expect(input(ids.a).selectionEnd).toBe(8);
  expect(within(screen.getByRole("complementary", { name: "Read-only peek" })).getByRole("button", { name: "Open task" })).toBeEnabled();
  allIds().forEach((id, index) => expect(renderer(id)).toBe(original[index]));
  await user.click(within(screen.getByRole("complementary", { name: "Read-only peek" })).getByRole("button", { name: "Open task" }));
  expect(useStore.getState().selKey).toBe(b.wtKey);
  expect(useStore.getState().activeTerm[b.wtKey]).toBe(ids.b);
  expect(renderer(ids.b)).toHaveAttribute("data-hidden", "false");
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

function seedTask(title: string, wt: WorktreeNode, sessionId?: string): AgentTask {
  const owner = repositories.find(r => r.worktrees.includes(wt))!;
  const session = useStore.getState().sessions[wt.wtKey].find(s => s.id === sessionId);
  const result = useAgentTasks.getState().createTask({ requestId: crypto.randomUUID(), title, repoId: owner.repoId, wtKey: wt.wtKey,
    context: readWtContext(wt.wtKey), ...(session ? { session: { sessionId: session.id, generation: session.gen } } : {}) });
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
const taskNamed = (title: string) => useAgentTasks.getState().tasks.find(task => task.title === title)!;
async function panel(user: ReturnType<typeof userEvent.setup>, name: string) {
  if (!screen.queryByRole("navigation", { name: "Task panels" })) await user.click(screen.getByRole("button", { name: "Toggle side panel" }));
  await user.click(within(screen.getByRole("navigation", { name: "Task panels" })).getByRole("button", { name }));
}

it("attaches an existing session without switching input, then restores each task's session and panel", async () => {
  const user = userEvent.setup();
  seedTask("Alpha task", a, ids.a); seedTask("Bravo task", b, ids.b);
  await enterAgent(user);
  await openTask(user, "Alpha task");
  await panel(user, "Context");
  await user.click(screen.getByRole("button", { name: "Attach existing session…" }));
  const attach = screen.getByRole("dialog", { name: "Attach session" });
  await user.selectOptions(within(attach).getByRole("combobox", { name: "Session" }), ids.aSecond);
  await user.click(within(attach).getByRole("button", { name: "Attach session" }));
  expect(useStore.getState().selKey).toBe(a.wtKey);
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.a);
  expect(taskNamed("Alpha task").sessionRefs).toHaveLength(2);
  await user.click(screen.getByRole("tab", { name: /Alpha second/ }));
  await panel(user, "Services");
  expect(taskNamed("Alpha task").lastSessionId).toBe(ids.aSecond);
  expect(taskNamed("Alpha task").panel).toBe("services");
  await openTask(user, "Bravo task");
  await panel(user, "Context");
  await openTask(user, "Alpha task");
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.aSecond);
  expect(screen.getByLabelText("Service controls")).toHaveTextContent(a.path);
  expect(within(screen.getByRole("navigation", { name: "Task panels" })).getByRole("button", { name: "Services" })).toHaveAttribute("aria-pressed", "true");
  expect(taskNamed("Bravo task").panel).toBe("context");
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("saves an independent task revision without changing sibling snapshots, attached-session snapshots or the shared worktree brief", async () => {
  const user = userEvent.setup();
  seedWtContext(a.wtKey, { title: "Original captured brief", body: "Alpha acceptance criteria", links: [{ label: "https://example.invalid/alpha", kind: "issue" }], files: ["src/alpha.ts"] });
  const alpha = seedTask("Alpha task", a, ids.a);
  const originalSessionRevision = alpha.sessionRefs[0].contextSnapshotId;
  const originalSnapshot = alpha.contextSnapshots.find(snapshot => snapshot.id === originalSessionRevision)!;
  seedWtContext(a.wtKey, { title: "Sibling captured brief", body: "Sibling acceptance criteria", links: [{ label: "https://example.invalid/sibling", kind: "issue" }], files: ["src/sibling.ts"] });
  const sibling = seedTask("Sibling task", a, ids.aSecond);
  const sharedBrief = readWtContext(a.wtKey);
  await enterAgent(user);
  await openTask(user, "Alpha task");
  await panel(user, "Context");
  expect(screen.getByText("Alpha acceptance criteria")).toBeInTheDocument();
  expect(screen.getByText(/Revisions are not sent to running agents/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Write a new revision" }));
  const body = screen.getByRole("textbox", { name: "Task context" });
  await user.clear(body); await user.type(body, "Only Alpha gets this new saved revision");
  await user.click(screen.getByRole("button", { name: "Save new revision" }));
  const updated = taskNamed("Alpha task");
  expect(updated.contextSnapshots).toHaveLength(alpha.contextSnapshots.length + 1);
  expect(updated.sessionRefs[0].contextSnapshotId).toBe(originalSessionRevision);
  expect(updated.contextSnapshots.find(snapshot => snapshot.id === originalSessionRevision)).toEqual(originalSnapshot);
  expect(taskNamed("Sibling task")).toEqual(sibling);
  expect(readWtContext(a.wtKey)).toEqual(sharedBrief);
  await openTask(user, "Sibling task");
  await panel(user, "Context");
  expect(screen.getByText("Sibling acceptance criteria")).toBeInTheDocument();
  expect(screen.queryByText("Only Alpha gets this new saved revision")).not.toBeInTheDocument();
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("keeps unavailable task metadata inspectable without selecting a different repository's identical branch", async () => {
  const user = userEvent.setup();
  seedTask("Alpha task", a, ids.a); seedTask("Bravo task", b, ids.b);
  await enterAgent(user);
  await openTask(user, "Alpha task");
  const original = renderer(ids.a), selection = { ...useStore.getState().activeTerm };
  act(() => useStore.setState({ tree: [repositories[0]] }));
  await user.click(screen.getByRole("button", { name: "Peek task Bravo task" }));
  const peek = screen.getByRole("complementary", { name: "Read-only peek" });
  expect(within(peek).getByText(/This worktree is unavailable/)).toBeInTheDocument();
  await user.click(within(peek).getByRole("button", { name: "Open task" }));
  expect(useStore.getState().selKey).toBe(a.wtKey);
  expect(useStore.getState().activeTerm).toEqual(selection);
  expect(renderer(ids.a)).toBe(original);
  expect(useAgentTasks.getState().activeTaskId).toBe(taskNamed("Bravo task").id);
  assertNoProcessSideEffects();
});

it("does not resolve a stale task attachment to a replacement execution with the same terminal id", async () => {
  const user = userEvent.setup();
  seedTask("Alpha task", a, ids.a); seedTask("Bravo task", b, ids.b);
  await enterAgent(user);
  await openTask(user, "Alpha task");
  act(() => useStore.setState(state => ({ sessions: { ...state.sessions, [b.wtKey]: state.sessions[b.wtKey].map(session => session.id === ids.b ? { ...session, gen: session.gen + 1 } : session) } })));
  await user.click(screen.getByRole("button", { name: "Peek task Bravo task" }));
  const peek = screen.getByRole("complementary", { name: "Read-only peek" });
  expect(within(peek).getByText(/Unavailable execution/)).toBeInTheDocument();
  expect(within(peek).queryByText("Output when peek opened")).not.toBeInTheDocument();
  expect(useStore.getState().selKey).toBe(a.wtKey);
  expect(bridge.ipc.terminalGetBuffer).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("drops a deleted peek target instead of opening a different task or session", async () => {
  const user = userEvent.setup();
  const alpha = seedTask("Alpha task", a, ids.a);
  seedTask("Bravo task", b, ids.b);
  await enterAgent(user); await openTask(user, "Alpha task");
  await user.click(screen.getByRole("button", { name: "Peek task Bravo task" }));
  act(() => {
    const stored = JSON.parse(localStorage.getItem(AGENT_TASKS_STORAGE_KEY)!);
    stored.tasks = stored.tasks.filter((task: AgentTask) => task.id === alpha.id);
    stored.activeTaskId = alpha.id;
    localStorage.setItem(AGENT_TASKS_STORAGE_KEY, JSON.stringify(stored));
    useAgentTasks.getState().reloadFromStorage();
  });
  const peek = screen.queryByRole("complementary", { name: "Read-only peek" });
  if (peek) {
    expect(within(peek).queryByRole("button", { name: "Open task" })).not.toBeInTheDocument();
    const openTerminal = within(peek).queryByRole("button", { name: "Open terminal" });
    if (openTerminal) expect(openTerminal).toBeDisabled();
  }
  expect(useStore.getState().selKey).toBe(a.wtKey);
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.a);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("keeps global Activity able to reveal the exact waiting worker while tasks and peek are open", async () => {
  const user = userEvent.setup();
  seedTask("Alpha task", a, ids.a); seedTask("Bravo task", b, ids.b);
  await enterAgent(user); await openTask(user, "Alpha task");
  const original = allIds().map(renderer);
  await user.click(screen.getByRole("button", { name: "Peek task Bravo task" }));
  await user.click(screen.getByRole("button", { name: /^Activity/ }));
  const activity = screen.getByRole("dialog", { name: "Global activity" });
  await user.click(within(activity).getByRole("button", { name: "Bravo worker is waiting for a decision" }));
  expect(useStore.getState().selKey).toBe(b.wtKey);
  expect(useStore.getState().activeTerm[b.wtKey]).toBe(ids.waiting);
  expect(renderer(ids.waiting)).toHaveAttribute("data-hidden", "false");
  allIds().forEach((id, index) => expect(renderer(id)).toBe(original[index]));
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("ignores a delayed output snapshot after the peek target changes", async () => {
  const user = userEvent.setup();
  useStore.setState(state => ({ sessions: Object.fromEntries(Object.entries(state.sessions).map(([key, sessions]) =>
    [key, sessions.map(session => ({ ...session, backendGeneration: key === a.wtKey ? 101 : 201 }))])) }));
  seedTask("Alpha task", a, ids.a); seedTask("Bravo task", b, ids.b);
  let resolveBravo!: (value: bridge.TerminalSnapshot) => void;
  const lateBravo = new Promise<bridge.TerminalSnapshot>(resolve => { resolveBravo = resolve; });
  vi.mocked(bridge.ipc.terminalGetBuffer).mockImplementation(id => id === ids.b ? lateBravo : Promise.resolve({
    buffer: btoa("Current Alpha output"), seq: 1, generation: 101, running: true,
  }));
  await enterAgent(user); await openTask(user, "Alpha task");
  const original = allIds().map(renderer);
  await user.type(input(ids.a), "npm test -- ");
  await user.click(screen.getByRole("button", { name: "Peek task Bravo task" }));
  expect(bridge.ipc.terminalGetBuffer).toHaveBeenCalledWith(ids.b);
  await user.click(screen.getByRole("button", { name: "Peek task Alpha task" }));
  const peek = screen.getByRole("complementary", { name: "Read-only peek" });
  expect(await within(peek).findByText("Current Alpha output")).toBeInTheDocument();
  await act(async () => { resolveBravo({ buffer: btoa("Stale Bravo output"), seq: 1, generation: 201, running: true }); await lateBravo; });
  expect(within(peek).getByText("Current Alpha output")).toBeInTheDocument();
  expect(within(peek).queryByText("Stale Bravo output")).not.toBeInTheDocument();
  expect(useStore.getState().selKey).toBe(a.wtKey);
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.a);
  expect(input(ids.a)).toHaveValue("npm test -- ");
  expect(input(ids.a)).toHaveFocus();
  allIds().forEach((id, index) => expect(renderer(id)).toBe(original[index]));
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("ignores an in-flight output snapshot after its attached execution is replaced", async () => {
  const user = userEvent.setup();
  useStore.setState(state => ({ sessions: { ...state.sessions, [b.wtKey]: state.sessions[b.wtKey].map(session =>
    session.id === ids.b ? { ...session, backendGeneration: 201 } : session) } }));
  seedTask("Alpha task", a, ids.a); seedTask("Bravo task", b, ids.b);
  let resolveBravo!: (value: bridge.TerminalSnapshot) => void;
  const lateBravo = new Promise<bridge.TerminalSnapshot>(resolve => { resolveBravo = resolve; });
  vi.mocked(bridge.ipc.terminalGetBuffer).mockReturnValue(lateBravo);
  await enterAgent(user); await openTask(user, "Alpha task");
  const originalActive = renderer(ids.a);
  await user.type(input(ids.a), "git status --short");
  await user.click(screen.getByRole("button", { name: "Peek task Bravo task" }));
  expect(bridge.ipc.terminalGetBuffer).toHaveBeenCalledWith(ids.b);
  act(() => useStore.setState(state => ({ sessions: { ...state.sessions, [b.wtKey]: state.sessions[b.wtKey].map(session =>
    session.id === ids.b ? { ...session, gen: session.gen + 1, backendGeneration: 202 } : session) } })));
  await act(async () => { resolveBravo({ buffer: btoa("Output from replaced execution"), seq: 1, generation: 201, running: true }); await lateBravo; });
  const peek = screen.getByRole("complementary", { name: "Read-only peek" });
  expect(within(peek).getByText(/Unavailable execution/)).toBeInTheDocument();
  expect(within(peek).queryByText("Output from replaced execution")).not.toBeInTheDocument();
  expect(within(peek).queryByText("Output when peek opened")).not.toBeInTheDocument();
  expect(renderer(ids.a)).toBe(originalActive);
  expect(input(ids.a)).toHaveValue("git status --short");
  expect(input(ids.a)).toHaveFocus();
  expect(useStore.getState().selKey).toBe(a.wtKey);
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.a);
  assertNoProcessSideEffects();
});

it("clears a task when Worktrees selects an unrelated session in the same worktree before returning to Agent mode", async () => {
  const user = userEvent.setup();
  seedTask("Alpha task", a, ids.a);
  await enterAgent(user); await openTask(user, "Alpha task");
  await panel(user, "Context");
  const original = allIds().map(renderer);
  await user.type(input(ids.a), "git diff --stat");
  await user.click(screen.getByRole("button", { name: "Canopod menu" }));
  await user.click(screen.getByRole("menuitem", { name: "Worktrees" }));
  await user.click(screen.getByRole("button", { name: /^Alpha second.*Running$/ }));
  await user.type(input(ids.aSecond), "npm test --watch");
  await user.click(screen.getByRole("button", { name: "Agent mode" }));
  expect(useStore.getState().selKey).toBe(a.wtKey);
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.aSecond);
  expect(useAgentTasks.getState().activeTaskId).toBeNull();
  expect(screen.getByRole("button", { name: "Worktree and session menu" })).not.toHaveTextContent("Alpha task");
  expect(screen.queryByRole("complementary", { name: "Task details" })).not.toBeInTheDocument();
  expect(renderer(ids.aSecond)).toHaveAttribute("data-hidden", "false");
  expect(input(ids.a)).toHaveValue("git diff --stat");
  expect(input(ids.aSecond)).toHaveValue("npm test --watch");
  allIds().forEach((id, index) => expect(renderer(id)).toBe(original[index]));
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("reveals an unattached waiting session from Activity even when its plain worktree was left showing Logs", async () => {
  const user = userEvent.setup();
  useStore.setState(state => ({ sessions: { ...state.sessions, [a.wtKey]: state.sessions[a.wtKey].map(session =>
    session.id === ids.aSecond ? { ...session, title: "Alpha waiting worker", kind: "agent", activity: "waiting" } : session) } }));
  seedTask("Alpha task", a, ids.a);
  useAgentTasks.getState().clearActiveTask();
  await enterAgent(user);
  const original = allIds().map(renderer);
  await user.click(screen.getByRole("button", { name: "Show logs" }));
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  await openTask(user, "Alpha task");
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "false");
  await user.click(screen.getByRole("button", { name: /^Activity/ }));
  await user.click(within(screen.getByRole("dialog", { name: "Global activity" })).getByRole("button", { name: "Alpha waiting worker is waiting for a decision" }));
  expect(useAgentTasks.getState().activeTaskId).toBeNull();
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.aSecond);
  expect(renderer(ids.aSecond)).toHaveAttribute("data-hidden", "false");
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  expect(screen.getByRole("button", { name: "Worktree and session menu" })).not.toHaveTextContent("Alpha task");
  allIds().forEach((id, index) => expect(renderer(id)).toBe(original[index]));
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("reveals an explicitly opened attached session while ordinary task reopening preserves its Logs view", async () => {
  const user = userEvent.setup();
  seedTask("Alpha task", a, ids.a); seedTask("Bravo task", b, ids.b);
  await enterAgent(user); await openTask(user, "Alpha task");
  const original = allIds().map(renderer);
  await user.type(input(ids.a), "git log --oneline");
  await user.click(screen.getByRole("button", { name: "Show logs" }));
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  await openTask(user, "Bravo task"); await openTask(user, "Alpha task");
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  await user.click(screen.getByRole("button", { name: "Open Alpha shell in task Alpha task" }));
  expect(useAgentTasks.getState().activeTaskId).toBe(taskNamed("Alpha task").id);
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.a);
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "false");
  expect(input(ids.a)).toHaveValue("git log --oneline");
  allIds().forEach((id, index) => expect(renderer(id)).toBe(original[index]));
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});

it("removes an already-open worktree menu when its task worktree disappears instead of applying actions to the fallback worktree", async () => {
  const user = userEvent.setup();
  const task = seedTask("Bravo task", b, ids.b);
  await enterAgent(user); await openTask(user, "Bravo task");
  await user.click(screen.getByRole("button", { name: "Worktree and session menu" }));
  expect(screen.getByRole("menu", { name: "Worktree and session" })).toBeInTheDocument();
  act(() => useStore.setState({ tree: [repositories[0]], selKey: a.wtKey }));
  expect(screen.queryByRole("menu", { name: "Worktree and session" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Worktree and session menu" })).toBeDisabled();
  expect(useAgentTasks.getState().activeTaskId).toBe(task.id);
  expect(useStore.getState().selKey).toBe(a.wtKey);
  await user.click(screen.getByRole("button", { name: "View saved context" }));
  expect(screen.getByRole("complementary", { name: "Task details" })).toHaveTextContent("Bravo task");
  assertNoProcessSideEffects();
});

it("keeps the old attachment disabled when a new execution with the same terminal id is explicitly attached", async () => {
  const user = userEvent.setup();
  const originalTask = seedTask("Alpha task", a, ids.a);
  useStore.setState(state => ({ sessions: { ...state.sessions, [a.wtKey]: state.sessions[a.wtKey].map(session =>
    session.id === ids.a ? { ...session, gen: session.gen + 1 } : session) } }));
  const replacement = useStore.getState().sessions[a.wtKey].find(session => session.id === ids.a)!;
  const attached = useAgentTasks.getState().attachSession({ taskId: originalTask.id, sessionId: ids.a, generation: replacement.gen, context: readWtContext(a.wtKey) });
  expect(attached.ok).toBe(true);
  useAgentTasks.getState().clearActiveTask();
  useStore.getState().setActiveTerm(a.wtKey, ids.aSecond);
  await enterAgent(user); await openTask(user, "Alpha task");
  const choices = screen.getAllByRole("button", { name: "Open Alpha shell in task Alpha task" });
  expect(choices).toHaveLength(2);
  expect(choices[0]).toBeDisabled(); expect(choices[1]).toBeEnabled();
  await user.click(choices[0]);
  expect(taskNamed("Alpha task").lastSessionGeneration).toBe(originalTask.lastSessionGeneration);
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  await user.click(choices[1]);
  expect(taskNamed("Alpha task").lastSessionGeneration).toBe(replacement.gen);
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "false");
  assertNoProcessSideEffects();
});

it("restores each same-worktree task's split, ratios, Logs, session and panel without changing Worktrees preferences", async () => {
  const user = userEvent.setup();
  const alpha = seedTask("Alpha task", a, ids.a);
  const second = useStore.getState().sessions[a.wtKey].find(session => session.id === ids.aSecond)!;
  expect(useAgentTasks.getState().attachSession({ taskId: alpha.id, sessionId: second.id, generation: second.gen, context: readWtContext(a.wtKey) }).ok).toBe(true);
  seedTask("Beta task", a, ids.aThird);
  useStore.getState().setWorkspaceLayout(a.wtKey, "shell");
  useStore.getState().setWorkspaceTerminalRatio(a.wtKey, .71);
  const worktreeLayout = { ...useStore.getState().workspaceViews[a.wtKey].layout };
  await enterAgent(user); await openTask(user, "Alpha task");
  const original = allIds().map(renderer);
  await user.type(input(ids.a), "git diff --name-only");
  await panel(user, "Context");
  await user.click(screen.getByRole("button", { name: "Split terminal side by side" }));
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.aSecond);
  expect(screen.getAllByRole("tabpanel")).toHaveLength(2);
  fireEvent.keyDown(screen.getByRole("separator", { name: "Resize terminal split" }), { key: "ArrowRight" });
  expect(screen.getByRole("separator", { name: "Resize terminal split" })).toHaveAttribute("aria-valuenow", "55");
  await user.type(input(ids.aSecond), "npm run verify -- ");
  await user.click(screen.getByRole("button", { name: "Terminal actions" }));
  await user.click(screen.getByRole("menuitem", { name: "Logs alongside" }));
  fireEvent.keyDown(screen.getByRole("separator", { name: "Resize terminal pane" }), { key: "ArrowRight" });
  fireEvent.keyDown(screen.getByRole("separator", { name: "Resize terminal pane" }), { key: "ArrowRight" });
  expect(screen.getByRole("separator", { name: "Resize terminal pane" })).toHaveAttribute("aria-valuenow", "64");
  await user.click(screen.getByRole("button", { name: "Show logs" }));
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  expect(renderer(ids.aSecond)).toHaveAttribute("data-hidden", "true");

  await openTask(user, "Beta task");
  await panel(user, "Services");
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.aThird);
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  expect(renderer(ids.aThird)).toHaveAttribute("data-hidden", "false");
  expect(screen.queryByRole("separator", { name: "Resize terminal split" })).not.toBeInTheDocument();
  expect(screen.queryByRole("separator", { name: "Resize terminal pane" })).not.toBeInTheDocument();
  await user.type(input(ids.aThird), "git status --short");

  await openTask(user, "Alpha task");
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.aSecond);
  expect(within(screen.getByRole("navigation", { name: "Task panels" })).getByRole("button", { name: "Context" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Show terminals" })).toBeInTheDocument();
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "true");
  expect(renderer(ids.aSecond)).toHaveAttribute("data-hidden", "true");
  await user.click(screen.getByRole("button", { name: "Show terminals" }));
  expect(screen.getAllByRole("tabpanel")).toHaveLength(2);
  expect(renderer(ids.a)).toHaveAttribute("data-hidden", "false");
  expect(renderer(ids.aSecond)).toHaveAttribute("data-hidden", "false");
  expect(renderer(ids.aThird)).toHaveAttribute("data-hidden", "true");
  expect(screen.getByRole("separator", { name: "Resize terminal split" })).toHaveAttribute("aria-valuenow", "55");
  expect(screen.getByRole("separator", { name: "Resize terminal pane" })).toHaveAttribute("aria-valuenow", "64");

  await openTask(user, "Beta task");
  expect(useStore.getState().activeTerm[a.wtKey]).toBe(ids.aThird);
  expect(within(screen.getByRole("navigation", { name: "Task panels" })).getByRole("button", { name: "Services" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  expect(renderer(ids.aThird)).toHaveAttribute("data-hidden", "false");
  expect(screen.queryByRole("separator", { name: "Resize terminal split" })).not.toBeInTheDocument();
  expect(screen.queryByRole("separator", { name: "Resize terminal pane" })).not.toBeInTheDocument();
  expect(useStore.getState().workspaceViews[a.wtKey].layout).toEqual(worktreeLayout);
  await user.click(screen.getByRole("button", { name: "Canopod menu" }));
  await user.click(screen.getByRole("menuitem", { name: "Worktrees" }));
  expect(screen.getByRole("button", { name: "Logs alongside" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("separator", { name: "Resize terminal pane" })).toHaveAttribute("aria-valuenow", "71");
  expect(useStore.getState().workspaceViews[a.wtKey].layout).toEqual(worktreeLayout);
  expect(input(ids.a)).toHaveValue("git diff --name-only");
  expect(input(ids.aSecond)).toHaveValue("npm run verify -- ");
  expect(input(ids.aThird)).toHaveValue("git status --short");
  allIds().forEach((id, index) => expect(renderer(id)).toBe(original[index]));
  expect(terminals.mounted).toHaveBeenCalledTimes(5);
  expect(terminals.disposed).not.toHaveBeenCalled();
  assertNoProcessSideEffects();
});
