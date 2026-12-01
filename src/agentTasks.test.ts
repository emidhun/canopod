import { describe, expect, it, vi } from "vitest";
import { AGENT_TASKS_LIMITS, AGENT_TASKS_STORAGE_KEY, createAgentTasksStore, filterTasks, resolveTask, type AgentTasksStorage, type TaskInventory, type TaskResult } from "./agentTasks";
import { useStore, type LaneSession } from "./store";
import * as bridge from "./ipc";
import type { RepoNode } from "./types";
import type { WtContext } from "./app/WorktreeContext";

const context = (): WtContext => ({ title: "Export CSV", body: "Keep column order", links: [{ label: "https://example.test/spec", kind: "spec" }], files: ["src/export.ts"], pr: "17", prDescription: "Export", issue: "9", issueDescription: "Requested" });
const tree = (): RepoNode[] => [{ repoId: "repo-a", name: "Canopod", path: "/repos/canopod", worktrees: [
  { wtKey: "wt-a", branch: "feature/csv", path: "/repos/canopod/csv", isMain: false, git: null, dbName: null, setup: null, setupConfigured: false, pinned: false, services: [] },
  { wtKey: "wt-b", branch: "feature/csv", path: "/repos/canopod/other", isMain: false, git: null, dbName: null, setup: null, setupConfigured: false, pinned: false, services: [] },
] }];
const session = (id = "terminal-a", gen = 0): LaneSession => ({ id, wtKey: "wt-a", title: "Codex", kind: "agent", agentId: "codex", gen, backendGeneration: gen + 20, running: true });
function value<T>(result: TaskResult<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
function fixture(raw: string | null = null) {
  let saved = raw;
  const storage: AgentTasksStorage = { getItem: vi.fn(() => saved), setItem: vi.fn((_key, next) => { saved = next; }) };
  const inventory: TaskInventory = { tree: tree(), sessions: { "wt-a": [session()] } };
  let seq = 0, time = 1000;
  const options = { storage, getInventory: () => inventory, now: () => time++, newId: (kind: "task" | "context") => `${kind}-${++seq}` };
  const store = createAgentTasksStore(options);
  const create = (requestId = "intent-1", includeSession = true) => value(store.getState().createTask({ requestId, title: "Export CSV", repoId: "repo-a", wtKey: "wt-a", context: context(), ...(includeSession ? { session: { sessionId: "terminal-a", generation: 0 } } : {}) }));
  return { store, inventory, storage, options, create, raw: () => saved, replaceRaw: (next: string | null) => { saved = next; } };
}

describe("agent task metadata", () => {
  it("restores navigation metadata and context without restoring or opening terminals", () => {
    const open = vi.spyOn(useStore.getState(), "openSession");
    const select = vi.spyOn(useStore.getState(), "setActiveTerm");
    const writeContext = vi.spyOn(bridge.ipc, "writeWorktreeContext");
    const f = fixture(), task = f.create();
    value(f.store.getState().setPanel(task.id, "services"));
    value(f.store.getState().togglePin(task.id));
    const before = useStore.getState().sessions;
    const reloaded = createAgentTasksStore(f.options);
    expect(reloaded.getState()).toMatchObject({ activeTaskId: task.id, storageError: null, storageBlocked: false });
    expect(reloaded.getState().tasks[0]).toMatchObject({ title: "Export CSV", repoId: "repo-a", repoPath: "/repos/canopod", wtKey: "wt-a", worktreePath: "/repos/canopod/csv", branch: "feature/csv", pinned: true, panel: "services", lastSessionId: "terminal-a", lastSessionGeneration: 0 });
    expect(reloaded.getState().tasks[0].sessionRefs[0]).toMatchObject({ generation: 0, backendGeneration: 20, agentId: "codex" });
    expect(useStore.getState().sessions).toBe(before);
    expect(open).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(writeContext).not.toHaveBeenCalled();
  });

  it("creates independent tasks in one worktree and deduplicates the same create intent", () => {
    const f = fixture(), a = f.create(), again = f.create(), b = f.create("intent-2");
    expect(again.id).toBe(a.id);
    expect(b.id).not.toBe(a.id);
    expect(f.store.getState().tasks).toHaveLength(2);
    expect(f.store.getState().tasks[0].contextSnapshots).toHaveLength(2);
    expect(f.store.getState().createTask({ requestId: "intent-1", title: "Another task", repoId: "repo-a", wtKey: "wt-a", context: context() }).ok).toBe(false);
    expect(f.store.getState().tasks).toHaveLength(2);
  });

  it("validates current repository/worktree ownership and session generation before creating", () => {
    const f = fixture();
    const input = { requestId: "intent", title: "Export", repoId: "repo-a", wtKey: "wt-a", context: context() };
    expect(f.store.getState().createTask({ ...input, repoId: "missing" }).ok).toBe(false);
    expect(f.store.getState().createTask({ ...input, wtKey: "missing" }).ok).toBe(false);
    expect(f.store.getState().createTask({ ...input, session: { sessionId: "terminal-a", generation: 99 } }).ok).toBe(false);
    expect(f.store.getState().createTask({ ...input, session: { sessionId: "other", generation: 0 } }).ok).toBe(false);
    f.inventory.tree.push({ repoId: "other", name: "Other", path: "/other", worktrees: [{ ...f.inventory.tree[0].worktrees[0] }] });
    expect(f.store.getState().createTask(input).ok).toBe(false);
    expect(f.storage.setItem).not.toHaveBeenCalled();
  });

  it("captures detached immutable snapshots and retains each session revision", () => {
    const f = fixture(), supplied = context();
    const task = value(f.store.getState().createTask({ requestId: "intent", title: "Export", repoId: "repo-a", wtKey: "wt-a", context: supplied, session: { sessionId: "terminal-a", generation: 0 } }));
    supplied.body = "Changed externally";
    supplied.links[0].label = "Changed link";
    supplied.files.push("secret.txt");
    const original = task.contextSnapshots[0];
    expect(original.context).toMatchObject({ body: "Keep column order", links: [{ label: "https://example.test/spec", kind: "spec" }], files: ["src/export.ts"] });
    expect(Object.isFrozen(original.context.links[0])).toBe(true);
    expect(Object.isFrozen(original.context.files)).toBe(true);
    const previousReference = task.sessionRefs[0];
    const updated = value(f.store.getState().addContextSnapshot(task.id, supplied, { sessionId: "terminal-a", generation: 0 }));
    expect(updated.contextSnapshots).toHaveLength(3);
    expect(updated.contextSnapshots[0]).toEqual(original);
    expect(updated.contextSnapshots.find(s => s.id === previousReference.contextSnapshotId)?.context.body).toBe("Keep column order");
    expect(updated.contextSnapshots[updated.contextSnapshots.length - 1]).toMatchObject({ context: { body: "Changed externally" }, session: { sessionId: "terminal-a", generation: 0 } });
    expect(updated.sessionRefs[0].contextSnapshotId).not.toBe(previousReference.contextSnapshotId);
    expect(task.sessionRefs[0]).toBe(previousReference);
  });

  it("attaches existing sessions idempotently without creating a PTY", () => {
    const f = fixture(), task = f.create("intent", false);
    const args = { taskId: task.id, sessionId: "terminal-a", generation: 0, context: context() };
    const first = value(f.store.getState().attachSession(args));
    const writes = vi.mocked(f.storage.setItem).mock.calls.length;
    const second = value(f.store.getState().attachSession(args));
    expect(second).toBe(first);
    expect(second.sessionRefs).toHaveLength(1);
    expect(second.contextSnapshots).toHaveLength(2);
    expect(second.lastSessionId).toBeNull();
    expect(second.lastSessionGeneration).toBeNull();
    expect(f.storage.setItem).toHaveBeenCalledTimes(writes);
    f.inventory.sessions["wt-a"].push({ ...session("foreign"), wtKey: "wt-b" });
    expect(f.store.getState().attachSession({ ...args, sessionId: "foreign" }).ok).toBe(false);
  });

  it("keeps restarted executions historical and requires explicit attachment of the new generation", () => {
    const f = fixture(), task = f.create();
    f.inventory.sessions["wt-a"] = [session("terminal-a", 1)];
    const stale = value(f.store.getState().openTask(task.id));
    expect(stale.selectedSession).toBeNull();
    expect(stale.status).toBe("unavailable");
    expect(stale.attachments[0].reason).toBe("session-restarted");
    expect(f.store.getState().rememberSession(task.id, "terminal-a", 0).ok).toBe(false);
    expect(f.store.getState().rememberSession(task.id, "terminal-a", 1).ok).toBe(false);
    expect(f.store.getState().addContextSnapshot(task.id, context(), { sessionId: "terminal-a", generation: 0 }).ok).toBe(false);
    const attached = value(f.store.getState().attachSession({ taskId: task.id, sessionId: "terminal-a", generation: 1, context: context() }));
    expect(attached.sessionRefs.map(ref => ref.generation)).toEqual([0, 1]);
    expect(value(f.store.getState().openTask(task.id)).selectedSession).toBeNull();
    value(f.store.getState().rememberSession(task.id, "terminal-a", 1));
    const opened = value(f.store.getState().openTask(task.id));
    expect(opened.selectedSession?.gen).toBe(1);
    expect(opened.attachments[0].reason).toBe("session-restarted");
    expect(opened.attachments[1].reason).toBeNull();
  });

  it("rejects a backend execution mismatch and does not replace its attachment", () => {
    const f = fixture(), task = f.create();
    f.inventory.sessions["wt-a"][0].backendGeneration = 21;
    expect(resolveTask(task, f.inventory.tree, f.inventory.sessions).selectedSession).toBeNull();
    expect(f.store.getState().attachSession({ taskId: task.id, sessionId: "terminal-a", generation: 0, context: context() }).ok).toBe(false);
    expect(f.store.getState().tasks[0].sessionRefs[0].backendGeneration).toBe(20);
  });

  it("does not select an unrelated session when the saved selection exits or disappears", () => {
    const f = fixture(), task = f.create();
    f.inventory.sessions["wt-a"].push(session("terminal-b"));
    f.inventory.sessions["wt-a"][0].running = false;
    expect(resolveTask(task, f.inventory.tree, f.inventory.sessions)).toMatchObject({ status: "idle", selectedSession: { id: "terminal-a", running: false } });
    f.inventory.sessions["wt-a"].shift();
    const opened = value(f.store.getState().openTask(task.id));
    expect(opened.selectedSession).toBeNull();
    expect(opened.attachments[0].reason).toBe("session-missing");
    expect(opened.task.sessionRefs[0].sessionId).toBe("terminal-a");
    expect(opened.worktree?.wtKey).toBe("wt-a");
  });

  it.each(["worktree-removed", "worktree-path-changed", "repo-path-changed", "repo-replaced", "ambiguous-key"])("preserves inspectable task metadata when %s", reason => {
    const f = fixture(), task = f.create();
    const repo = f.inventory.tree[0];
    if (reason === "worktree-removed") repo.worktrees.shift();
    if (reason === "worktree-path-changed") repo.worktrees[0].path = "/repos/replacement";
    if (reason === "repo-path-changed") repo.path = "/repos/replacement";
    if (reason === "repo-replaced") repo.repoId = "replacement";
    if (reason === "ambiguous-key") repo.worktrees.push({ ...repo.worktrees[0] });
    const opened = value(f.store.getState().openTask(task.id));
    expect(opened.worktree).toBeNull();
    expect(opened.repo).toBeNull();
    expect(opened.selectedSession).toBeNull();
    expect(opened.task.worktreePath).toBe("/repos/canopod/csv");
    expect(opened.task.contextSnapshots[0].context.body).toBe("Keep column order");
    expect(f.store.getState().attachSession({ taskId: task.id, sessionId: "terminal-a", generation: 0, context: context() }).ok).toBe(false);
    value(f.store.getState().setCompleted(task.id, true));
    expect(f.store.getState().tasks[0].completedAt).not.toBeNull();
  });

  it("keeps explicit task selection separate from plain session navigation", () => {
    const f = fixture(), first = f.create(), second = f.create("second");
    expect(f.store.getState().activeTaskId).toBe(second.id);
    value(f.store.getState().openTask(first.id));
    expect(f.store.getState().activeTaskId).toBe(first.id);
    value(f.store.getState().clearActiveTask());
    expect(f.store.getState().activeTaskId).toBeNull();
    expect(f.store.getState().tasks).toHaveLength(2);
  });

  it("preserves the selected session when another existing session is attached", () => {
    const f = fixture(), task = f.create();
    f.inventory.sessions["wt-a"].push(session("terminal-b"));
    const attached = value(f.store.getState().attachSession({ taskId: task.id, sessionId: "terminal-b", generation: 0, context: context() }));
    expect(attached.lastSessionId).toBe("terminal-a");
    expect(value(f.store.getState().openTask(task.id)).selectedSession?.id).toBe("terminal-a");
    value(f.store.getState().rememberSession(task.id, "terminal-b", 0));
    expect(value(f.store.getState().openTask(task.id)).selectedSession?.id).toBe("terminal-b");
  });

  it("derives live status from current attachments and changes history only explicitly", () => {
    const f = fixture(), task = f.create();
    const resolve = () => resolveTask(f.store.getState().tasks[0], f.inventory.tree, f.inventory.sessions);
    expect(resolve().status).toBe("running");
    f.inventory.sessions["wt-a"][0].activity = "waiting";
    expect(resolve().status).toBe("needs-input");
    f.inventory.sessions["wt-a"][0].running = false;
    expect(resolve().status).toBe("idle");
    expect(filterTasks(f.store.getState().tasks, { history: true })).toHaveLength(0);
    const done = value(f.store.getState().setCompleted(task.id, true));
    expect(resolve().status).toBe("completed");
    expect(value(f.store.getState().setCompleted(task.id, true)).completedAt).toBe(done.completedAt);
    expect(filterTasks(f.store.getState().tasks, { history: true })).toHaveLength(1);
    value(f.store.getState().setCompleted(task.id, false));
    expect(resolve().status).toBe("idle");
  });

  it("filters exact owners and sorts pins without changing task order in state", () => {
    const f = fixture(), first = f.create(), second = f.create("second");
    value(f.store.getState().togglePin(first.id));
    const state = f.store.getState().tasks;
    expect(filterTasks(state, { query: "CSV", repoId: "repo-a", wtKey: "wt-a", history: false }).map(task => task.id)).toEqual([first.id, second.id]);
    expect(filterTasks(state, { repoId: "other" })).toEqual([]);
    expect(filterTasks(state, { wtKey: "wt-b" })).toEqual([]);
    expect(filterTasks(state, { pinned: false }).map(task => task.id)).toEqual([second.id]);
    expect(f.store.getState().tasks).toBe(state);
  });
});

describe("bounded, fail-closed task storage", () => {
  it.each(["{bad json", JSON.stringify({ version: 999, tasks: [], activeTaskId: null }), JSON.stringify({ version: 1, tasks: "bad", activeTaskId: null }), JSON.stringify({ version: 1, tasks: [], activeTaskId: null, futureData: "preserve" })])("does not overwrite malformed or unsupported saved data: %s", raw => {
    const f = fixture(raw);
    expect(f.store.getState()).toMatchObject({ storageBlocked: true, tasks: [] });
    expect(f.store.getState().storageError).toBeTruthy();
    expect(f.store.getState().createTask({ requestId: "intent", title: "Export", repoId: "repo-a", wtKey: "wt-a", context: context() }).ok).toBe(false);
    expect(f.store.getState().clearActiveTask().ok).toBe(false);
    expect(f.storage.setItem).not.toHaveBeenCalled();
    expect(f.raw()).toBe(raw);
  });

  it("rejects invalid persisted cross references, duplicate identities, or incomplete contexts", () => {
    const seed = fixture(); seed.create();
    const original = JSON.parse(seed.raw()!);
    const variants = [
      (data: typeof original) => { data.tasks[0].sessionRefs[0].contextSnapshotId = "missing"; },
      (data: typeof original) => { data.tasks.push(data.tasks[0]); },
      (data: typeof original) => { data.tasks[0].lastSessionGeneration = 999; },
      (data: typeof original) => { delete data.tasks[0].contextSnapshots[0].context.body; },
      (data: typeof original) => { data.tasks[0].sessionRefs[0].generation = -1; },
    ];
    for (const mutate of variants) {
      const data = structuredClone(original); mutate(data);
      const raw = JSON.stringify(data), f = fixture(raw);
      expect(f.store.getState().storageBlocked).toBe(true);
      expect(f.raw()).toBe(raw);
      expect(f.storage.setItem).not.toHaveBeenCalled();
    }
  });

  it("rejects oversized contexts before writing and preserves the previous state", () => {
    const f = fixture(), task = f.create(), saved = f.raw();
    const result = f.store.getState().addContextSnapshot(task.id, { ...context(), body: "x".repeat(AGENT_TASKS_LIMITS.contextText + 1) });
    expect(result.ok).toBe(false);
    expect(f.raw()).toBe(saved);
    expect(f.store.getState().tasks[0]).toBe(task);
    const oversized = fixture("x".repeat(AGENT_TASKS_LIMITS.serialized + 1));
    expect(oversized.store.getState().storageError).toMatch(/size limit/);
  });

  it("bounds accumulated metadata without truncating stored context revisions", () => {
    const f = fixture(), task = f.create("intent", false);
    for (let i = 1; i < AGENT_TASKS_LIMITS.snapshots; i++) value(f.store.getState().addContextSnapshot(task.id, { ...context(), body: `revision ${i}` }));
    const saved = f.raw();
    expect(f.store.getState().addContextSnapshot(task.id, context()).ok).toBe(false);
    expect(f.raw()).toBe(saved);
    expect(f.store.getState().tasks[0].contextSnapshots).toHaveLength(AGENT_TASKS_LIMITS.snapshots);
    expect(f.store.getState().tasks[0].contextSnapshots[0].context.body).toBe("Keep column order");
  });

  it("surfaces storage failures atomically and permits a later successful retry", () => {
    const f = fixture(), task = f.create(), raw = f.raw();
    vi.mocked(f.storage.setItem).mockImplementationOnce(() => { throw new Error("Quota exceeded"); });
    expect(f.store.getState().togglePin(task.id)).toEqual({ ok: false, error: "Could not save tasks: Quota exceeded" });
    expect(f.store.getState().storageError).toMatch(/Quota exceeded/);
    expect(f.store.getState().tasks[0]).toBe(task);
    expect(f.raw()).toBe(raw);
    value(f.store.getState().togglePin(task.id));
    expect(f.store.getState().tasks[0].pinned).toBe(true);
    expect(f.store.getState().storageError).toBeNull();
  });

  it("fails closed when another window changes storage, then reloads explicitly", () => {
    const f = fixture(), task = f.create();
    const otherWindow = createAgentTasksStore(f.options);
    value(otherWindow.getState().setPanel(task.id, "context"));
    const externalRaw = f.raw();
    expect(f.store.getState().togglePin(task.id).ok).toBe(false);
    expect(f.store.getState().storageBlocked).toBe(true);
    expect(f.raw()).toBe(externalRaw);
    value(f.store.getState().reloadFromStorage());
    expect(f.store.getState().tasks[0].panel).toBe("context");
    value(f.store.getState().togglePin(task.id));
    expect(f.store.getState().tasks[0].pinned).toBe(true);
  });

  it("retains inspectable in-memory tasks if explicit reload encounters broken data", () => {
    const f = fixture(), task = f.create();
    f.replaceRaw("broken");
    expect(f.store.getState().reloadFromStorage().ok).toBe(false);
    expect(f.store.getState().tasks[0]).toBe(task);
    expect(f.store.getState().storageBlocked).toBe(true);
    expect(f.store.getState().setCompleted(task.id, true).ok).toBe(false);
    expect(f.raw()).toBe("broken");
  });

  it("allows plain-session navigation when saving selection is blocked", () => {
    const f = fixture(); f.create();
    f.replaceRaw("broken");
    expect(f.store.getState().reloadFromStorage().ok).toBe(false);
    expect(f.store.getState().activeTaskId).not.toBeNull();
    expect(f.store.getState().clearActiveTask().ok).toBe(false);
    expect(f.store.getState().activeTaskId).toBeNull();
    expect(f.store.getState().storageBlocked).toBe(true);
    expect(f.store.getState().storageError).toBeTruthy();
    expect(f.raw()).toBe("broken");
  });

  it("recovers only after saved data is explicitly repaired and reloaded", () => {
    const f = fixture("broken");
    f.replaceRaw(null);
    value(f.store.getState().reloadFromStorage());
    expect(f.store.getState()).toMatchObject({ tasks: [], storageBlocked: false, storageError: null });
    expect(f.create().title).toBe("Export CSV");
    expect(f.storage.setItem).toHaveBeenCalledWith(AGENT_TASKS_STORAGE_KEY, expect.any(String));
  });
});
