/** Pure workspace presentation state. Restoring this document never starts,
 * resumes, closes, or asserts the existence of a backend process. */
declare const identityBrand: unique symbol;
export type WorkspaceIdentityKind = "worktree" | "terminal" | "task" | "run" | "provider" | "provider-session" | "subagent" | "tab" | "pane";
export type WorkspaceIdentity<K extends WorkspaceIdentityKind> = string & { readonly [identityBrand]: K };
export type WorktreeId = WorkspaceIdentity<"worktree">;
export type TerminalId = WorkspaceIdentity<"terminal">;
export type TaskId = WorkspaceIdentity<"task">;
export type RunId = WorkspaceIdentity<"run">;
export type ProviderId = WorkspaceIdentity<"provider">;
export type ProviderSessionId = WorkspaceIdentity<"provider-session">;
export type SubagentId = WorkspaceIdentity<"subagent">;
export type WorkspaceTabId = WorkspaceIdentity<"tab">;
export type WorkspacePaneId = WorkspaceIdentity<"pane">;

/** Brand an existing stable ID; never derive a task/run from a PTY's ID. */
export function workspaceIdentity<K extends WorkspaceIdentityKind>(_kind: K, value: string): WorkspaceIdentity<K> {
  if (!value.trim()) throw new TypeError("Workspace identities must not be empty.");
  return value as WorkspaceIdentity<K>;
}

export interface RunReference {
  readonly taskId: TaskId;
  readonly runId: RunId;
  readonly providerId: ProviderId;
  readonly providerSessionId?: ProviderSessionId;
  readonly subagentId?: SubagentId;
}
export interface TerminalReference {
  readonly id: TerminalId;
  /** Identifies this execution, independently of its task/run/provider IDs. */
  readonly generation: number;
}
interface TabBase { readonly id: WorkspaceTabId; readonly title: string }
export type WorkspaceTab =
  | (TabBase & { readonly kind: "terminal"; readonly terminal: TerminalReference; readonly run?: RunReference })
  | (TabBase & { readonly kind: "file"; readonly path: string })
  | (TabBase & { readonly kind: "preview"; readonly url: string })
  | (TabBase & { readonly kind: "context"; readonly section: "chat" | "workflow" | "changes" | "context"; readonly taskId?: TaskId });
export type WorkspacePane = {
  [K in WorkspaceTab["kind"]]: { readonly id: WorkspacePaneId; readonly kind: K; readonly tabId: WorkspaceTabId }
}[WorkspaceTab["kind"]];
export type LegacyLayoutId = "runtime" | "split" | "agent" | "shell" | "terminal";
export type LegacyPaneKind = "logs" | "shell" | "agent";
export type WorkspaceLayoutPreset = "logs" | "terminal" | "terminal-logs";
export interface WorkspaceLayout {
  readonly preset: WorkspaceLayoutPreset;
  readonly terminalRatio: number;
  /** Remember the terminal arrangement while the Logs view is selected. */
  readonly logsAlongside: boolean;
}
export interface WorkspaceSelection {
  readonly tabId: WorkspaceTabId | null;
  readonly paneId: WorkspacePaneId | null;
}
export interface WorkspaceDraft { readonly tabId: WorkspaceTabId; readonly text: string }
export interface WorkspacePresentation {
  readonly schemaVersion: 1;
  readonly scope: "presentation";
  readonly worktreeId: WorktreeId;
  readonly layout: WorkspaceLayout;
  readonly tabs: readonly WorkspaceTab[];
  readonly panes: readonly WorkspacePane[];
  readonly selection: WorkspaceSelection;
  /** Editor/chat drafts only. PTY input and scrollback belong to the terminal. */
  readonly drafts: readonly WorkspaceDraft[];
}
/** Structural subset of LaneSession; lifecycle fields are deliberately absent. */
export interface WorkspaceTerminalInventory {
  readonly id: string;
  readonly wtKey: string;
  readonly gen: number;
}

const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const generation = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const ratio = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.min(.75, Math.max(.35, value)) : .6;

export function workspaceLayoutFromLegacy(value: unknown): WorkspaceLayout {
  const saved = object(value);
  let preset: WorkspaceLayoutPreset = "logs";
  if (saved && ["logs", "terminal", "terminal-logs"].includes(String(saved.preset))) preset = saved.preset as WorkspaceLayoutPreset;
  else if (value === "terminal" || value === "agent") preset = "terminal";
  else if (value === "shell" || value === "split") preset = "terminal-logs";
  else if (Array.isArray(value)) {
    const hasTerminal = value.includes("shell") || value.includes("agent");
    preset = hasTerminal ? value.includes("logs") ? "terminal-logs" : "terminal" : "logs";
  }
  return { preset, terminalRatio: ratio(saved?.terminalRatio), logsAlongside: preset === "terminal-logs" || preset === "logs" && saved?.logsAlongside === true };
}
export function workspaceLegacyPanes(layout: WorkspaceLayout): LegacyPaneKind[] {
  return layout.preset === "logs" ? ["logs"] : layout.preset === "terminal-logs" ? ["shell", "logs"] : ["shell"];
}
export function createWorkspacePresentation(worktreeId: string, legacyLayout: unknown = "runtime"): WorkspacePresentation {
  return {
    schemaVersion: 1, scope: "presentation", worktreeId: workspaceIdentity("worktree", worktreeId),
    layout: workspaceLayoutFromLegacy(legacyLayout), tabs: [], panes: [], selection: { tabId: null, paneId: null }, drafts: []
  };
}
export function setWorkspaceLayout(state: WorkspacePresentation, value: unknown): WorkspacePresentation {
  const layout = workspaceLayoutFromLegacy(value);
  // A preset switch preserves the user's divider position.
  return { ...state, layout: {
    ...layout,
    terminalRatio: object(value)?.terminalRatio === undefined ? state.layout.terminalRatio : layout.terminalRatio,
    logsAlongside: layout.preset === "logs" && object(value)?.logsAlongside === undefined ? state.layout.logsAlongside : layout.logsAlongside
  } };
}
export function setWorkspaceTerminalRatio(state: WorkspacePresentation, value: number): WorkspacePresentation {
  return { ...state, layout: { ...state.layout, terminalRatio: ratio(value) } };
}

function selectionFor(tabs: readonly WorkspaceTab[], panes: readonly WorkspacePane[], wanted: WorkspaceSelection): WorkspaceSelection {
  const tab = tabs.find(t => t.id === wanted.tabId) || tabs.find(t => t.id === panes.find(p => p.id === wanted.paneId)?.tabId) || tabs[0];
  const pane = panes.find(p => p.id === wanted.paneId && p.tabId === tab?.id) || panes.find(p => p.tabId === tab?.id);
  return { tabId: tab?.id ?? null, paneId: pane?.id ?? null };
}
export function selectWorkspaceTab(state: WorkspacePresentation, tabId: string): WorkspacePresentation {
  if (!state.tabs.some(t => t.id === tabId)) return state;
  return { ...state, selection: selectionFor(state.tabs, state.panes, { tabId: tabId as WorkspaceTabId, paneId: state.selection.paneId }) };
}
export function selectWorkspacePane(state: WorkspacePresentation, paneId: string): WorkspacePresentation {
  const pane = state.panes.find(p => p.id === paneId);
  return pane ? { ...state, selection: { tabId: pane.tabId, paneId: pane.id } } : state;
}
function sameDraftScope(a: WorkspaceTab, b: WorkspaceTab): boolean {
  return a.kind === "file" && b.kind === "file" && a.path === b.path
    || a.kind === "context" && b.kind === "context" && a.taskId === b.taskId && a.section === b.section;
}
export function putWorkspaceTab(state: WorkspacePresentation, tab: WorkspaceTab, paneId = workspaceIdentity("pane", `pane:${tab.id}`)): WorkspacePresentation {
  const previous = state.tabs.find(t => t.id === tab.id);
  const tabs = previous ? state.tabs.map(t => t.id === tab.id ? tab : t) : [...state.tabs, tab];
  const panes = state.panes.map(p => p.tabId === tab.id ? { ...p, kind: tab.kind } as WorkspacePane : p);
  if (!panes.some(p => p.tabId === tab.id)) {
    // A caller-owned pane ID must not take over a different tab's pane.
    if (panes.some(p => p.id === paneId)) return state;
    panes.push({ id: paneId, kind: tab.kind, tabId: tab.id });
  }
  return {
    ...state, tabs, panes,
    selection: selectionFor(tabs, panes, { tabId: tab.id, paneId: state.selection.paneId }),
    drafts: previous && !sameDraftScope(previous, tab) ? state.drafts.filter(d => d.tabId !== tab.id) : state.drafts
  };
}
/** Hides a presentation tab only. Closing its process is a separate host action. */
export function removeWorkspaceTab(state: WorkspacePresentation, tabId: string): WorkspacePresentation {
  const index = state.tabs.findIndex(t => t.id === tabId);
  if (index < 0) return state;
  const tabs = state.tabs.filter(t => t.id !== tabId), panes = state.panes.filter(p => p.tabId !== tabId);
  const nextId = state.selection.tabId === tabId ? (tabs[index] || tabs[index - 1])?.id ?? null : state.selection.tabId;
  return { ...state, tabs, panes, drafts: state.drafts.filter(d => d.tabId !== tabId), selection: selectionFor(tabs, panes, { tabId: nextId, paneId: state.selection.paneId }) };
}
export function setWorkspaceDraft(state: WorkspacePresentation, tabId: string, value: string): WorkspacePresentation {
  const tab = state.tabs.find(t => t.id === tabId);
  if (!tab || (tab.kind !== "file" && tab.kind !== "context")) return state;
  return { ...state, drafts: [...state.drafts.filter(d => d.tabId !== tabId), { tabId: tab.id, text: value }] };
}

function parseRun(value: unknown): RunReference | undefined {
  const run = object(value);
  if (!run || !text(run.taskId) || !text(run.runId) || !text(run.providerId)) return undefined;
  return {
    taskId: workspaceIdentity("task", run.taskId), runId: workspaceIdentity("run", run.runId), providerId: workspaceIdentity("provider", run.providerId),
    ...(text(run.providerSessionId) ? { providerSessionId: workspaceIdentity("provider-session", run.providerSessionId) } : {}),
    ...(text(run.subagentId) ? { subagentId: workspaceIdentity("subagent", run.subagentId) } : {})
  };
}
function parseTab(value: unknown): WorkspaceTab | null {
  const tab = object(value);
  if (!tab || !text(tab.id) || typeof tab.title !== "string") return null;
  const base = { id: workspaceIdentity("tab", tab.id), title: tab.title };
  if (tab.kind === "terminal") {
    const terminal = object(tab.terminal);
    if (!terminal || !text(terminal.id) || !generation(terminal.generation)) return null;
    const run = parseRun(tab.run);
    return { ...base, kind: "terminal", terminal: { id: workspaceIdentity("terminal", terminal.id), generation: terminal.generation }, ...(run ? { run } : {}) };
  }
  if (tab.kind === "file" && text(tab.path)) return { ...base, kind: "file", path: tab.path };
  if (tab.kind === "preview" && text(tab.url)) {
    try { if (["http:", "https:"].includes(new URL(tab.url).protocol)) return { ...base, kind: "preview", url: tab.url }; } catch { /* Invalid saved address. */ }
  }
  if (tab.kind === "context" && ["chat", "workflow", "changes", "context"].includes(String(tab.section))) {
    return { ...base, kind: "context", section: tab.section as "chat" | "workflow" | "changes" | "context", ...(text(tab.taskId) ? { taskId: workspaceIdentity("task", tab.taskId) } : {}) };
  }
  return null;
}
function normalize(value: unknown, worktreeId: string, inventory: readonly WorkspaceTerminalInventory[] | null): WorkspacePresentation {
  const saved = object(value), fallback = createWorkspacePresentation(worktreeId);
  // Unknown versions and another worktree's data must not leak tabs/drafts.
  if (!saved || saved.schemaVersion !== 1 || saved.scope !== "presentation" || saved.worktreeId !== worktreeId) return fallback;
  const tabs: WorkspaceTab[] = [];
  for (const value of Array.isArray(saved.tabs) ? saved.tabs : []) {
    const tab = parseTab(value);
    if (!tab || tabs.some(t => t.id === tab.id)) continue;
    if (tab.kind === "terminal" && inventory && !inventory.some(t => t.wtKey === worktreeId && t.id === tab.terminal.id && t.gen === tab.terminal.generation)) continue;
    tabs.push(tab);
  }
  const panes: WorkspacePane[] = [];
  for (const value of Array.isArray(saved.panes) ? saved.panes : []) {
    const pane = object(value), tab = tabs.find(t => t.id === pane?.tabId);
    if (!pane || !text(pane.id) || !tab || pane.kind !== tab.kind || panes.some(p => p.id === pane.id)) continue;
    panes.push({ id: workspaceIdentity("pane", pane.id), kind: tab.kind, tabId: tab.id });
  }
  const drafts: WorkspaceDraft[] = [];
  for (const value of Array.isArray(saved.drafts) ? saved.drafts : []) {
    const draft = object(value), tab = tabs.find(t => t.id === draft?.tabId);
    if (!draft || typeof draft.text !== "string" || !tab || !["file", "context"].includes(tab.kind) || drafts.some(d => d.tabId === tab.id)) continue;
    drafts.push({ tabId: tab.id, text: draft.text });
  }
  const selected = object(saved.selection);
  return {
    ...fallback, layout: workspaceLayoutFromLegacy(saved.layout), tabs, panes, drafts,
    selection: selectionFor(tabs, panes, { tabId: text(selected?.tabId) ? selected.tabId as WorkspaceTabId : null, paneId: text(selected?.paneId) ? selected.paneId as WorkspacePaneId : null })
  };
}
/** Explicit whitelist: never persist commands, process flags, PTY bytes or handles. */
export function serializeWorkspacePresentation(state: WorkspacePresentation): string {
  return JSON.stringify(normalize(state, state.worktreeId, null));
}
/** Missing inventory means no terminal attachment can be restored. Existing
 * ended sessions may be supplied too, if their retained buffers remain usable. */
export function restoreWorkspacePresentation(raw: unknown, worktreeId: string, inventory: readonly WorkspaceTerminalInventory[] = []): WorkspacePresentation {
  let value = raw;
  if (typeof raw === "string") {
    try { value = JSON.parse(raw); } catch { value = raw; }
  }
  // Legacy presets/pane arrays restore a view, never fabricated terminal tabs.
  if (typeof value === "string" || Array.isArray(value)) return createWorkspacePresentation(worktreeId, value);
  return normalize(value, worktreeId, inventory);
}
