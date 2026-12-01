import { create } from "zustand";
import { useStore, type LaneSession } from "./store";
import type { RepoNode, WorktreeNode } from "./types";
import type { WtContext } from "./app/WorktreeContext";

/** Local navigation metadata only. Restoring this store never opens a PTY. */
export const AGENT_TASKS_STORAGE_KEY = "canopod.agent-tasks.v1";
export const AGENT_TASKS_LIMITS = { tasks: 200, sessions: 100, snapshots: 100, serialized: 2_000_000, contextText: 65_536 } as const;
export type AgentTaskPanel = "context" | "services" | "changes" | "explorer" | "chat" | "workflow" | null;
export type AgentTaskStatus = "completed" | "needs-input" | "running" | "idle" | "unavailable";
export type TaskResult<T> = { ok: true; value: T } | { ok: false; error: string };
export interface TaskSessionIdentity { sessionId: string; generation: number }
export interface TaskContextSnapshot {
  readonly id: string;
  readonly createdAt: number;
  /** A captured revision, not a claim that a running CLI has consumed it. */
  readonly context: Readonly<Omit<WtContext, "links" | "files">> & {
    readonly links: readonly Readonly<WtContext["links"][number]>[];
    readonly files: readonly string[];
  };
  readonly session: Readonly<TaskSessionIdentity> | null;
}
export type AgentTaskContext = TaskContextSnapshot["context"];
export interface TaskSessionReference extends Readonly<TaskSessionIdentity> {
  readonly backendGeneration?: number;
  readonly title: string;
  readonly kind: LaneSession["kind"];
  readonly agentId?: string;
  readonly contextSnapshotId: string;
  readonly attachedAt: number;
}
export interface AgentTask {
  readonly id: string;
  readonly requestId: string;
  readonly title: string;
  readonly repoId: string;
  readonly repoName: string;
  readonly repoPath: string;
  readonly wtKey: string;
  readonly worktreePath: string;
  readonly branch: string;
  readonly pinned: boolean;
  readonly completedAt: number | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly lastSessionId: string | null;
  readonly lastSessionGeneration: number | null;
  readonly panel: AgentTaskPanel;
  readonly contextSnapshotId: string;
  readonly contextSnapshots: readonly TaskContextSnapshot[];
  readonly sessionRefs: readonly TaskSessionReference[];
}
export interface TaskInventory { tree: RepoNode[]; sessions: Record<string, LaneSession[]> }
export interface ResolvedTaskAttachment {
  reference: TaskSessionReference;
  session: LaneSession | null;
  reason: "worktree-unavailable" | "session-missing" | "session-restarted" | null;
}
export interface ResolvedTask {
  task: AgentTask;
  repo: RepoNode | null;
  worktree: WorktreeNode | null;
  attachments: ResolvedTaskAttachment[];
  selectedSession: LaneSession | null;
  status: AgentTaskStatus;
}
export interface CreateTaskInput {
  /** One token per create intent; reuse it for repeated clicks, not another task. */
  requestId: string;
  title: string;
  repoId: string;
  wtKey: string;
  context: AgentTaskContext;
  session?: TaskSessionIdentity;
}
export interface AttachTaskSessionInput extends TaskSessionIdentity { taskId: string; context: AgentTaskContext }
export interface AgentTasksState {
  tasks: readonly AgentTask[];
  activeTaskId: string | null;
  storageError: string | null;
  storageBlocked: boolean;
  createTask: (input: CreateTaskInput) => TaskResult<AgentTask>;
  attachSession: (input: AttachTaskSessionInput) => TaskResult<AgentTask>;
  openTask: (taskId: string) => TaskResult<ResolvedTask>;
  rememberSession: (taskId: string, sessionId: string, generation: number) => TaskResult<AgentTask>;
  clearActiveTask: () => TaskResult<null>;
  setPanel: (taskId: string, panel: AgentTaskPanel) => TaskResult<AgentTask>;
  togglePin: (taskId: string) => TaskResult<AgentTask>;
  setCompleted: (taskId: string, completed: boolean) => TaskResult<AgentTask>;
  addContextSnapshot: (taskId: string, context: AgentTaskContext, session?: TaskSessionIdentity) => TaskResult<AgentTask>;
  reloadFromStorage: () => TaskResult<null>;
}

const PANELS: AgentTaskPanel[] = [null, "context", "services", "changes", "explorer", "chat", "workflow"];
const ok = <T,>(value: T): TaskResult<T> => ({ ok: true, value });
const fail = (error: string): TaskResult<never> => ({ ok: false, error });
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const sameSession = (a: TaskSessionIdentity, b: TaskSessionIdentity) => a.sessionId === b.sessionId && a.generation === b.generation;

/** Resolve only exact saved ownership. Never fall back to a branch, path, or the
 * first session when the saved worktree/session identity has disappeared. */
export function resolveTask(task: AgentTask, tree: RepoNode[], sessions: Record<string, LaneSession[]>): ResolvedTask {
  const candidates = tree.filter(repo => repo.repoId === task.repoId && repo.path === task.repoPath);
  const candidate = candidates.length === 1 ? candidates[0] : null;
  const worktrees = candidate?.worktrees.filter(wt => wt.wtKey === task.wtKey && wt.path === task.worktreePath) ?? [];
  // wtKey is also the terminal-store key: ambiguous ownership is unsafe.
  const owners = tree.flatMap(repo => repo.worktrees.filter(wt => wt.wtKey === task.wtKey));
  const worktree = worktrees.length === 1 && owners.length === 1 ? worktrees[0] : null;
  const repo = worktree ? candidate : null;
  const attachments = task.sessionRefs.map((reference): ResolvedTaskAttachment => {
    if (!worktree) return { reference, session: null, reason: "worktree-unavailable" };
    const matches = (sessions[task.wtKey] ?? []).filter(s => s.id === reference.sessionId && s.wtKey === task.wtKey);
    if (matches.length !== 1) return { reference, session: null, reason: "session-missing" };
    const session = matches[0];
    if (session.gen !== reference.generation || session.restarting ||
      (reference.backendGeneration !== undefined && reference.backendGeneration !== session.backendGeneration)) {
      return { reference, session: null, reason: "session-restarted" };
    }
    return { reference, session, reason: null };
  });
  const selectedSession = attachments.find(a => a.reference.sessionId === task.lastSessionId && a.reference.generation === task.lastSessionGeneration)?.session ?? null;
  const live = attachments.flatMap(a => a.session ? [a.session] : []);
  const status: AgentTaskStatus = task.completedAt !== null ? "completed"
    : !worktree || (task.sessionRefs.length > 0 && live.length === 0) ? "unavailable"
    : live.some(s => s.running && s.kind === "agent" && s.activity === "waiting") ? "needs-input"
    : live.some(s => s.running) ? "running" : "idle";
  return { task, repo, worktree, attachments, selectedSession, status };
}

export function filterTasks(tasks: readonly AgentTask[], filters: { history?: boolean; query?: string; repoId?: string; wtKey?: string; pinned?: boolean } = {}): AgentTask[] {
  const query = filters.query?.trim().toLocaleLowerCase();
  return tasks.filter(task => (filters.history === undefined || (task.completedAt !== null) === filters.history)
    && (filters.repoId === undefined || task.repoId === filters.repoId)
    && (filters.wtKey === undefined || task.wtKey === filters.wtKey)
    && (filters.pinned === undefined || task.pinned === filters.pinned)
    && (!query || [task.title, task.repoName, task.branch, task.worktreePath].some(s => s.toLocaleLowerCase().includes(query))))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

// Parse into fresh, frozen values rather than trusting or merging JSON objects.
// Bounds apply both on read and before every write, including caller input.
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid task metadata object.");
  if (Object.keys(value).some(key => !keys.includes(key))) throw new Error("Task metadata contains unsupported fields; it was preserved.");
  return value as Record<string, unknown>;
}
function string(value: unknown, max = 4096, empty = false): string {
  if (typeof value !== "string" || value.length > max || (!empty && !value.trim())) throw new Error("Invalid or oversized task metadata text.");
  return value;
}
function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Invalid task metadata number.");
  return value;
}
function array(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new Error("Task metadata exceeds its item limit or is invalid.");
  return value;
}
function unique(values: readonly string[]) {
  if (new Set(values).size !== values.length) throw new Error("Task metadata contains duplicate identities.");
}
function identity(value: unknown): Readonly<TaskSessionIdentity> {
  const data = object(value, ["sessionId", "generation"]);
  return Object.freeze({ sessionId: string(data.sessionId), generation: integer(data.generation) });
}
function contextCopy(value: unknown): TaskContextSnapshot["context"] {
  const data = object(value, ["title", "body", "links", "files", "pr", "prDescription", "issue", "issueDescription"]);
  return Object.freeze({
    title: string(data.title, 4096, true), body: string(data.body, AGENT_TASKS_LIMITS.contextText, true),
    links: Object.freeze(array(data.links, 64).map(link => {
      const item = object(link, ["label", "kind"]);
      return Object.freeze({ label: string(item.label, 4096, true), kind: string(item.kind, 4096, true) });
    })),
    files: Object.freeze(array(data.files, 128).map(file => string(file, 4096, true))),
    pr: string(data.pr, 4096, true), prDescription: string(data.prDescription, AGENT_TASKS_LIMITS.contextText, true),
    issue: string(data.issue, 4096, true), issueDescription: string(data.issueDescription, AGENT_TASKS_LIMITS.contextText, true),
  });
}
function parseTask(value: unknown): AgentTask {
  const data = object(value, ["id", "requestId", "title", "repoId", "repoName", "repoPath", "wtKey", "worktreePath", "branch", "pinned", "completedAt", "createdAt", "updatedAt", "lastSessionId", "lastSessionGeneration", "panel", "contextSnapshotId", "contextSnapshots", "sessionRefs"]);
  const contextSnapshots = Object.freeze(array(data.contextSnapshots, AGENT_TASKS_LIMITS.snapshots).map(value => {
    const snapshot = object(value, ["id", "createdAt", "context", "session"]);
    return Object.freeze({ id: string(snapshot.id, 256), createdAt: integer(snapshot.createdAt), context: contextCopy(snapshot.context), session: snapshot.session === null ? null : identity(snapshot.session) });
  }));
  unique(contextSnapshots.map(snapshot => snapshot.id));
  const contextSnapshotId = string(data.contextSnapshotId, 256);
  if (!contextSnapshots.some(snapshot => snapshot.id === contextSnapshotId)) throw new Error("Task context revision is missing.");
  const sessionRefs = Object.freeze(array(data.sessionRefs, AGENT_TASKS_LIMITS.sessions).map(value => {
    const ref = object(value, ["sessionId", "generation", "backendGeneration", "title", "kind", "agentId", "contextSnapshotId", "attachedAt"]);
    if (ref.kind !== "agent" && ref.kind !== "shell") throw new Error("Invalid task session kind.");
    const reference: TaskSessionReference = Object.freeze({
      sessionId: string(ref.sessionId), generation: integer(ref.generation),
      ...(ref.backendGeneration === undefined ? {} : { backendGeneration: integer(ref.backendGeneration) }),
      title: string(ref.title), kind: ref.kind,
      ...(ref.agentId === undefined ? {} : { agentId: string(ref.agentId) }),
      contextSnapshotId: string(ref.contextSnapshotId, 256), attachedAt: integer(ref.attachedAt),
    });
    const snapshot = contextSnapshots.find(snapshot => snapshot.id === reference.contextSnapshotId);
    if (!snapshot?.session || !sameSession(snapshot.session, reference)) throw new Error("Task session context revision does not match its session.");
    return reference;
  }));
  unique(sessionRefs.map(ref => JSON.stringify([ref.sessionId, ref.generation])));
  const lastSessionId = data.lastSessionId === null ? null : string(data.lastSessionId);
  const lastSessionGeneration = data.lastSessionGeneration === null ? null : integer(data.lastSessionGeneration);
  if ((lastSessionId === null) !== (lastSessionGeneration === null) || (lastSessionId !== null && !sessionRefs.some(ref => ref.sessionId === lastSessionId && ref.generation === lastSessionGeneration))) throw new Error("Task selected session is not attached.");
  if (typeof data.pinned !== "boolean" || !PANELS.includes(data.panel as AgentTaskPanel)) throw new Error("Invalid task presentation metadata.");
  return Object.freeze({
    id: string(data.id, 256), requestId: string(data.requestId, 256), title: string(data.title, 200),
    repoId: string(data.repoId), repoName: string(data.repoName), repoPath: string(data.repoPath),
    wtKey: string(data.wtKey), worktreePath: string(data.worktreePath), branch: string(data.branch, 4096, true),
    pinned: data.pinned, completedAt: data.completedAt === null ? null : integer(data.completedAt),
    createdAt: integer(data.createdAt), updatedAt: integer(data.updatedAt), lastSessionId, lastSessionGeneration,
    panel: data.panel as AgentTaskPanel, contextSnapshotId, contextSnapshots, sessionRefs,
  });
}
interface StoredTasks { version: 1; tasks: readonly AgentTask[]; activeTaskId: string | null }
function parseStorage(raw: string | null): StoredTasks {
  if (raw === null) return { version: 1, tasks: Object.freeze([]), activeTaskId: null };
  if (raw.length > AGENT_TASKS_LIMITS.serialized) throw new Error("Saved tasks exceed the storage size limit; they were preserved.");
  const data = object(JSON.parse(raw), ["version", "tasks", "activeTaskId"]);
  if (data.version !== 1) throw new Error("Unsupported saved task version; existing data was preserved.");
  const tasks = Object.freeze(array(data.tasks, AGENT_TASKS_LIMITS.tasks).map(parseTask));
  unique(tasks.map(task => task.id));
  unique(tasks.map(task => task.requestId));
  const activeTaskId = data.activeTaskId === null ? null : string(data.activeTaskId, 256);
  if (activeTaskId !== null && !tasks.some(task => task.id === activeTaskId)) throw new Error("Saved selected task is missing.");
  return { version: 1, tasks, activeTaskId };
}

export interface AgentTasksStorage { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void }
export interface AgentTasksOptions {
  getInventory: () => TaskInventory;
  storage?: AgentTasksStorage;
  now?: () => number;
  newId?: (kind: "task" | "context") => string;
}

export function createAgentTasksStore(options: AgentTasksOptions) {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (kind => `${kind}-${crypto.randomUUID()}`);
  const storage = () => options.storage ?? localStorage;
  let previousRaw: string | null = null;
  let initial: StoredTasks = { version: 1, tasks: Object.freeze([]), activeTaskId: null };
  let initialError: string | null = null;
  try {
    previousRaw = storage().getItem(AGENT_TASKS_STORAGE_KEY);
    initial = parseStorage(previousRaw);
  } catch (error) { initialError = `Could not load saved tasks: ${message(error)}`; }

  return create<AgentTasksState>((set, get) => {
    const commit = (tasks: readonly AgentTask[], activeTaskId = get().activeTaskId): TaskResult<null> => {
      if (get().storageBlocked) return fail(get().storageError ?? "Saved tasks must be reloaded before editing.");
      let raw: string;
      let validated: StoredTasks;
      try {
        raw = JSON.stringify({ version: 1, tasks, activeTaskId });
        validated = parseStorage(raw);
      } catch (error) { return fail(message(error)); }
      try {
        if (storage().getItem(AGENT_TASKS_STORAGE_KEY) !== previousRaw) {
          const error = "Saved tasks changed in another window. Reload saved tasks before editing; no data was overwritten.";
          set({ storageError: error, storageBlocked: true });
          return fail(error);
        }
        storage().setItem(AGENT_TASKS_STORAGE_KEY, raw);
        previousRaw = raw;
        set({ tasks: validated.tasks, activeTaskId: validated.activeTaskId, storageError: null });
        return ok(null);
      } catch (error) {
        const detail = `Could not save tasks: ${message(error)}`;
        set({ storageError: detail });
        return fail(detail);
      }
    };
    const run = <T,>(fn: () => TaskResult<T>): TaskResult<T> => {
      try { return fn(); } catch (error) { return fail(message(error)); }
    };
    const taskById = (id: string) => {
      const task = get().tasks.find(task => task.id === id);
      if (!task) throw new Error("Task no longer exists.");
      return task;
    };
    const resolved = (task: AgentTask) => {
      const inventory = options.getInventory();
      return resolveTask(task, inventory.tree, inventory.sessions);
    };
    const existingSession = (task: AgentTask, target: TaskSessionIdentity) => {
      const inventory = options.getInventory();
      if (!resolveTask(task, inventory.tree, inventory.sessions).worktree) throw new Error("The task's original worktree is unavailable or has changed. Its saved metadata was preserved.");
      const sessions = (inventory.sessions[task.wtKey] ?? []).filter(s => s.id === target.sessionId && s.wtKey === task.wtKey);
      if (sessions.length !== 1 || sessions[0].gen !== target.generation || sessions[0].restarting) throw new Error("That exact terminal session is no longer available. Select its current session explicitly.");
      return sessions[0];
    };
    const snapshot = (context: AgentTaskContext, session: TaskSessionIdentity | null = null): TaskContextSnapshot => Object.freeze({
      id: newId("context"), createdAt: now(), context: contextCopy(context), session: session === null ? null : identity(session),
    });
    const reference = (session: LaneSession, contextSnapshotId: string): TaskSessionReference => ({
      sessionId: session.id, generation: session.gen, ...(session.backendGeneration === undefined ? {} : { backendGeneration: session.backendGeneration }),
      title: session.title, kind: session.kind, ...(session.agentId === undefined ? {} : { agentId: session.agentId }), contextSnapshotId, attachedAt: now(),
    });
    const update = (task: AgentTask, patch: Partial<AgentTask>, activeTaskId = get().activeTaskId): TaskResult<AgentTask> => {
      const next = { ...task, ...patch, updatedAt: now() };
      const saved = commit(get().tasks.map(item => item.id === task.id ? next : item), activeTaskId);
      return saved.ok ? ok(taskById(task.id)) : saved;
    };
    return {
      tasks: initial.tasks, activeTaskId: initial.activeTaskId, storageError: initialError, storageBlocked: initialError !== null,
      createTask: input => run(() => {
        string(input.requestId, 256);
        const title = string(input.title.trim(), 200);
        const previous = get().tasks.find(task => task.requestId === input.requestId);
        if (previous) {
          if (previous.repoId !== input.repoId || previous.wtKey !== input.wtKey || previous.title !== title) return fail("This create request already belongs to a different task.");
          if (!resolved(previous).worktree) return fail("The original task worktree is no longer available.");
          const selected = commit(get().tasks, previous.id);
          return selected.ok ? ok(taskById(previous.id)) : selected;
        }
        const inventory = options.getInventory();
        const repos = inventory.tree.filter(repo => repo.repoId === input.repoId);
        const repo = repos.length === 1 ? repos[0] : null;
        const worktrees = repo?.worktrees.filter(wt => wt.wtKey === input.wtKey) ?? [];
        if (!repo || worktrees.length !== 1 || inventory.tree.flatMap(r => r.worktrees.filter(wt => wt.wtKey === input.wtKey)).length !== 1) return fail("Choose an existing worktree with unambiguous repository ownership.");
        const wt = worktrees[0];
        const initialSnapshot = snapshot(input.context);
        const task: AgentTask = {
          id: newId("task"), requestId: input.requestId, title, repoId: repo.repoId, repoName: repo.name, repoPath: repo.path,
          wtKey: wt.wtKey, worktreePath: wt.path, branch: wt.branch, pinned: false, completedAt: null,
          createdAt: now(), updatedAt: now(), lastSessionId: null, lastSessionGeneration: null, panel: null,
          contextSnapshotId: initialSnapshot.id, contextSnapshots: [initialSnapshot], sessionRefs: [],
        };
        let next = task;
        if (input.session) {
          const session = existingSession(task, input.session);
          const sessionSnapshot = snapshot(input.context, input.session);
          next = { ...task, lastSessionId: session.id, lastSessionGeneration: session.gen, contextSnapshots: [...task.contextSnapshots, sessionSnapshot], sessionRefs: [reference(session, sessionSnapshot.id)] };
        }
        const saved = commit([...get().tasks, next], next.id);
        return saved.ok ? ok(taskById(next.id)) : saved;
      }),
      attachSession: input => run(() => {
        const task = taskById(input.taskId);
        const session = existingSession(task, input);
        const previous = task.sessionRefs.find(ref => sameSession(ref, input));
        if (previous) {
          if (!resolved(task).attachments.find(a => a.reference === previous)?.session) return fail("This attachment refers to an older execution and cannot be replaced.");
          return ok(task);
        }
        const revision = snapshot(input.context, { sessionId: input.sessionId, generation: input.generation });
        return update(task, { sessionRefs: [...task.sessionRefs, reference(session, revision.id)], contextSnapshots: [...task.contextSnapshots, revision] });
      }),
      openTask: taskId => run(() => {
        const task = taskById(taskId);
        const saved = commit(get().tasks, task.id);
        return saved.ok ? ok(resolved(taskById(task.id))) : saved;
      }),
      rememberSession: (taskId, sessionId, generation) => run(() => {
        const task = taskById(taskId);
        if (!resolved(task).attachments.some(a => a.reference.sessionId === sessionId && a.reference.generation === generation && a.session)) return fail("Only an attached, current session can be selected for this task.");
        return update(task, { lastSessionId: sessionId, lastSessionGeneration: generation }, task.id);
      }),
      clearActiveTask: () => {
        const saved = commit(get().tasks, null);
        // A storage problem must not trap navigation in a task. This transient
        // deselection does not overwrite the saved data or hide its error.
        if (!saved.ok) set({ activeTaskId: null });
        return saved;
      },
      setPanel: (taskId, panel) => run(() => update(taskById(taskId), { panel })),
      togglePin: taskId => run(() => { const task = taskById(taskId); return update(task, { pinned: !task.pinned }); }),
      setCompleted: (taskId, completed) => run(() => {
        const task = taskById(taskId);
        return update(task, { completedAt: completed ? task.completedAt ?? now() : null });
      }),
      addContextSnapshot: (taskId, context, session) => run(() => {
        const task = taskById(taskId);
        if (session && !resolved(task).attachments.some(a => sameSession(a.reference, session) && a.session)) return fail("A session context revision requires an attached, current session.");
        const revision = snapshot(context, session ?? null);
        return update(task, {
          contextSnapshotId: revision.id, contextSnapshots: [...task.contextSnapshots, revision],
          sessionRefs: session ? task.sessionRefs.map(ref => sameSession(ref, session) ? { ...ref, contextSnapshotId: revision.id } : ref) : task.sessionRefs,
        });
      }),
      reloadFromStorage: () => {
        try {
          const raw = storage().getItem(AGENT_TASKS_STORAGE_KEY);
          const next = parseStorage(raw);
          previousRaw = raw;
          set({ tasks: next.tasks, activeTaskId: next.activeTaskId, storageError: null, storageBlocked: false });
          return ok(null);
        } catch (error) {
          const detail = `Could not load saved tasks: ${message(error)}`;
          set({ storageError: detail, storageBlocked: true });
          return fail(detail);
        }
      },
    };
  });
}

/** The inventory is read at each action; it is never copied into persisted state. */
export const useAgentTasks = createAgentTasksStore({ getInventory: () => useStore.getState() });
