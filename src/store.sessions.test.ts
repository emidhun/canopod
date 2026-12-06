import { beforeEach, expect, it, vi } from "vitest";
import * as bridge from "./ipc";
import { initSync, nextTermId, useStore } from "./store";
import { MOCK } from "./app/settings/mocks";
import type { RepoNode, WorktreeNode } from "./types";

const handlers = vi.hoisted(() => new Map<string, (value: unknown) => void>());
const detached = vi.hoisted(() => ({ close: vi.fn<() => Promise<void>>() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({ WebviewWindow: { getByLabel: vi.fn(async () => detached) } }));
vi.mock("./ipc", async importOriginal => {
  const actual = await importOriginal<typeof import("./ipc")>();
  return { ...actual, on: new Proxy(actual.on, {
    get: (_target, key: string) => (handler: (value: unknown) => void) => {
      handlers.set(key, handler);
      return Promise.resolve(() => handlers.delete(key));
    },
  }) };
});

beforeEach(() => {
  handlers.clear();
  detached.close.mockReset().mockResolvedValue();
  vi.spyOn(bridge, "hasBackend").mockReturnValue(true);
  vi.spyOn(bridge.ipc, "terminalClose").mockResolvedValue();
  vi.spyOn(bridge.ipc, "getTree").mockResolvedValue([]);
  vi.spyOn(bridge.ipc, "getSettings").mockResolvedValue(MOCK);
  vi.spyOn(bridge.ipc, "getDiskUsage").mockResolvedValue({});
  useStore.setState({ tree: [], sessions: {}, activeTerm: {}, workspaceViews: {}, detachedTerms: new Set(), showToast: vi.fn() });
});

function open(wtKey = "/repo/a") {
  const id = nextTermId(wtKey, "shell");
  useStore.getState().openSession({ id, wtKey, kind: "shell", title: "Shell" });
  return id;
}
function session(id: string) {
  return Object.values(useStore.getState().sessions).flat().find(s => s.id === id)!;
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

it("keeps session IDs idempotent and selection scoped to the owning worktree", () => {
  const a = open(), b = open("/repo/b");
  useStore.getState().openSession({ id: a, wtKey: "/repo/a", kind: "shell", title: "Duplicate" });
  expect(useStore.getState().sessions["/repo/a"]).toHaveLength(1);
  useStore.getState().setActiveTerm("/repo/a", b);
  expect(useStore.getState().activeTerm["/repo/a"]).toBe(a);
  expect(session(a).title).toBe("Shell");
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});

it("ignores obsolete execution events and callbacks after an explicit restart", async () => {
  const dispose = initSync(), id = open();
  useStore.getState().updateTerminalSession(id, 0, { generation: 10, running: true });
  await useStore.getState().restartSession(id);
  handlers.get("terminalExit")!({ id, generation: 10 });
  useStore.getState().updateTerminalSession(id, 0, { generation: 10, running: false });
  useStore.getState().failTerminalSession(id, 0, "late error");
  expect(session(id)).toMatchObject({ gen: 1, running: true, backendGeneration: undefined });
  useStore.getState().updateTerminalSession(id, 1, { generation: 11, running: true });
  handlers.get("terminalState")!({ id, generation: 10, state: "waiting" });
  handlers.get("terminalExit")!({ id, generation: 10 });
  expect(session(id)).toMatchObject({ running: true, backendGeneration: 11, activity: undefined });
  handlers.get("terminalState")!({ id, generation: 11, state: "waiting" });
  expect(session(id).activity).toBe("waiting");
  handlers.get("terminalExit")!({ id, generation: 11 });
  expect(session(id)).toMatchObject({ running: false, activity: undefined });
  expect(bridge.ipc.terminalClose).toHaveBeenCalledTimes(1);
  dispose();
});

it("does not let a late hydration result revive a deliberately stopped session", () => {
  const id = open();
  useStore.getState().stopSession(id);
  useStore.getState().updateTerminalSession(id, 0, { generation: 12, running: true });
  expect(session(id)).toMatchObject({ running: false, backendGeneration: 12 });
});

it("preserves an early waiting transition only after its execution is confirmed", async () => {
  const dispose = initSync(), id = open();
  handlers.get("terminalState")!({ id, generation: 10, state: "waiting" });
  handlers.get("terminalState")!({ id, generation: 9, state: "busy" });
  expect(session(id).activity).toBeUndefined();
  useStore.getState().updateTerminalSession(id, 0, { generation: 10, running: true });
  expect(session(id).activity).toBe("waiting");
  await useStore.getState().restartSession(id);
  handlers.get("terminalState")!({ id, generation: 10, state: "waiting" });
  useStore.getState().updateTerminalSession(id, 1, { generation: 11, running: true });
  expect(session(id).activity).toBeUndefined();
  dispose();
});

it("preserves the immediate-exit notification when an agent ends before hydration", () => {
  const id = nextTermId("/repo/a", "agent");
  useStore.getState().openSession({ id, wtKey: "/repo/a", kind: "agent", title: "Claude" });
  useStore.getState().updateTerminalSession(id, 0, { generation: 12, running: false });
  useStore.getState().updateTerminalSession(id, 0, { generation: 12, running: false });
  expect(useStore.getState().showToast).toHaveBeenCalledExactlyOnceWith("Claude exited immediately — check the agent command");
});

it("waits for detached ownership and old PTY closure before advancing the restart generation", async () => {
  const id = open(), windowClosed = deferred(), processClosed = deferred();
  useStore.getState().setTermDetached(id, true);
  detached.close.mockReturnValue(windowClosed.promise);
  vi.mocked(bridge.ipc.terminalClose).mockReturnValue(processClosed.promise);
  const restarting = useStore.getState().restartSession(id);
  await vi.waitFor(() => expect(detached.close).toHaveBeenCalledOnce());
  expect(session(id)).toMatchObject({ gen: 0, restarting: true });
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  await useStore.getState().restartSession(id); // duplicate click
  windowClosed.resolve();
  await vi.waitFor(() => expect(bridge.ipc.terminalClose).toHaveBeenCalledOnce());
  expect(session(id).gen).toBe(0);
  processClosed.resolve();
  await restarting;
  expect(session(id)).toMatchObject({ gen: 1, running: true, restarting: false });
  expect(useStore.getState().detachedTerms.has(id)).toBe(false);
});

it("retains the original generation and ownership when detached close fails", async () => {
  const id = open();
  useStore.getState().setTermDetached(id, true);
  detached.close.mockRejectedValue(new Error("Window busy"));
  await useStore.getState().restartSession(id);
  expect(session(id)).toMatchObject({ gen: 0, running: true, restarting: false });
  expect(useStore.getState().detachedTerms.has(id)).toBe(true);
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  expect(useStore.getState().showToast).toHaveBeenCalledWith(expect.stringContaining("Could not restart"));
});

it("cannot resurrect a session closed while restart was awaiting backend cleanup", async () => {
  const id = open(), closed = deferred();
  vi.mocked(bridge.ipc.terminalClose).mockReturnValueOnce(closed.promise);
  const restarting = useStore.getState().restartSession(id);
  useStore.getState().closeSession(id);
  closed.resolve();
  await restarting;
  expect(session(id)).toBeUndefined();
});

it("presentation changes preserve independent layouts without touching any process state", () => {
  const a = open(), b = open("/repo/b");
  const before = useStore.getState().sessions;
  useStore.getState().setWorkspaceLayout("/repo/a", "split");
  useStore.getState().setWorkspaceTerminalRatio("/repo/a", .7);
  useStore.getState().setWorkspaceLayout("/repo/a", "runtime");
  useStore.getState().setWorkspaceLayout("/repo/b", "agent");
  expect(useStore.getState().workspaceViews["/repo/a"].layout).toEqual({ preset: "logs", terminalRatio: .7, logsAlongside: true });
  expect(useStore.getState().workspaceViews["/repo/b"].layout.preset).toBe("terminal");
  expect(useStore.getState().sessions).toBe(before);
  expect(session(a).running && session(b).running).toBe(true);
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});

it("retires sessions of confirmed removed worktrees without touching another or an unknown startup session", async () => {
  const a = { wtKey: "/repo/a", path: "/repo/a", services: [] } as unknown as WorktreeNode;
  const b = { ...a, wtKey: "/repo/b", path: "/repo/b" };
  const repo = { repoId: "repo", name: "Repo", path: "/repo", worktrees: [a,b] } as RepoNode;
  const first = open(), second = open(b.wtKey), unknown = open("/not-in-first-snapshot");
  useStore.setState({ tree: [repo] });
  useStore.getState().setWorkspaceLayout(a.wtKey, "terminal");
  useStore.getState().setTermDetached(first, true);
  vi.mocked(bridge.ipc.getTree).mockResolvedValue([repo]);
  const dispose = initSync();
  await Promise.resolve();
  handlers.get("treeChanged")!([{ ...repo, worktrees: [b] }]);
  expect(session(first)).toBeUndefined();
  expect(useStore.getState().workspaceViews[a.wtKey]).toBeUndefined();
  expect(useStore.getState().activeTerm[a.wtKey]).toBeUndefined();
  expect(useStore.getState().detachedTerms.has(first)).toBe(false);
  expect(session(second).running).toBe(true);
  expect(session(unknown).running).toBe(true);
  expect(bridge.ipc.terminalClose).toHaveBeenCalledExactlyOnceWith(first);
  dispose();
});

it("ignores an old initial snapshot after a newer tree event", async () => {
  const a = { wtKey: "/repo/a", path: "/repo/a", services: [] } as unknown as WorktreeNode;
  const repo = { repoId: "repo", name: "Repo", path: "/repo", worktrees: [a] } as RepoNode;
  let finish!: (value: RepoNode[]) => void;
  vi.mocked(bridge.ipc.getTree).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const dispose = initSync();
  handlers.get("treeChanged")!([repo]);
  const id = open();
  finish([]);
  await Promise.resolve();
  expect(useStore.getState().tree).toEqual([repo]);
  expect(session(id).running).toBe(true);
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  dispose();
});
