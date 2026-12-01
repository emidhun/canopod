import { useState, type MouseEvent, type PointerEvent } from "react";
import { resolveTask, useAgentTasks } from "../../agentTasks";
import { Chevron, Fork, Pin, Plus, Search, Terminal, X } from "../../icons";
import { useStore, type LaneSession } from "../../store";
import type { RepoNode } from "../../types";
import "../../styles/agent-task-navigator.css";

export interface AgentTaskNavigatorProps {
  tree: RepoNode[];
  sessions: Record<string, LaneSession[]>;
  activeTaskId: string | null;
  activeSessionId?: string;
  activeWtKey?: string;
  onOpenTask: (taskId: string, sessionId?: string) => void;
  onOpenSession: (wtKey: string, id?: string) => void;
  onPeek: (target: { taskId: string } | { wtKey: string; sessionId: string }) => void;
  onNewTask: () => void;
  onNewWorktree: () => void;
  onAllWorktrees: () => void;
  onHide: () => void;
}

type ResolvedTask = ReturnType<typeof resolveTask>;
type TaskStatus = ResolvedTask["status"];
const statusLabels: Record<TaskStatus, string> = {
  "needs-input": "Needs you", running: "Running", idle: "Idle", completed: "Completed", unavailable: "Unavailable",
};
const priorities: TaskStatus[] = ["needs-input", "running", "idle", "unavailable", "completed"];
const sessionStatus = (session: LaneSession) => !session.running ? "Ended" : session.kind === "shell" ? "Shell" : session.activity === "waiting" ? "Needs you" : "Running";
const sessionDot = (session?: LaneSession | null) => !session?.running ? "ended" : session.activity === "waiting" ? "waiting" : "running";
// Mouse previews should not move the caret away from the active terminal.
// Keyboard users can still tab to Peek and activate it with Enter or Space.
const keepPointerFocus = (event: MouseEvent<HTMLButtonElement> | PointerEvent<HTMLButtonElement>) => {
  if (event.button === 0) event.preventDefault();
};

/** Navigation metadata only: this component never attaches a terminal renderer
 * or starts, stops, or writes to a session. */
export default function AgentTaskNavigator(p: AgentTaskNavigatorProps) {
  const tasks = useAgentTasks(state => state.tasks);
  const togglePin = useAgentTasks(state => state.togglePin);
  const reloadFromStorage = useAgentTasks(state => state.reloadFromStorage);
  const storageError = useAgentTasks(state => state.storageError);
  const storageBlocked = useAgentTasks(state => state.storageBlocked);
  const showToast = useStore(state => state.showToast);
  const [query, setQuery] = useState("");
  const [repoFilter, setRepoFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");
  const [sessionFilter, setSessionFilter] = useState("all");
  const [grouping, setGrouping] = useState<"priority" | "task">("task");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const needle = query.trim().toLocaleLowerCase();
  const resolved = tasks.map(task => resolveTask(task, p.tree, p.sessions));
  const matches = resolved.filter(({ task, status, attachments }) => {
    const text = [task.title, task.repoName, task.repoPath, task.branch, task.worktreePath,
      ...attachments.map(({ reference }) => reference.title)].join(" ").toLocaleLowerCase();
    const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? status !== "completed" : status === statusFilter);
    return (repoFilter === "all" || task.repoId === repoFilter) && (!needle || text.includes(needle)) && matchesStatus;
  }).sort((a, b) => Number(b.task.pinned) - Number(a.task.pinned) || b.task.updatedAt - a.task.updatedAt || a.task.title.localeCompare(b.task.title));
  const repositoryOptions = new Map(p.tree.map(repo => [repo.repoId, repo.name]));
  tasks.forEach(task => { if (!repositoryOptions.has(task.repoId)) repositoryOptions.set(task.repoId, task.repoName); });
  const attached = new Set(resolved.flatMap(({ attachments }) => attachments.flatMap(({ session, reason }) => session && !reason ? [session.id] : [])));
  const direct = p.tree.filter(repo => repoFilter === "all" || repo.repoId === repoFilter).flatMap(repo => repo.worktrees.flatMap(wt => {
    const all = p.sessions[wt.wtKey] ?? [];
    const worktreeMatches = `${repo.name} ${wt.branch} ${wt.path}`.toLocaleLowerCase().includes(needle);
    const sessions = all.filter(session => {
      const matchesStatus = sessionFilter === "all" || (sessionFilter === "needs-input" ? session.running && session.kind === "agent" && session.activity === "waiting"
        : sessionFilter === "running" ? session.running : sessionFilter === "ended" ? !session.running : session.kind === "shell");
      return !attached.has(session.id) && matchesStatus && (worktreeMatches || session.title.toLocaleLowerCase().includes(needle));
    });
    return (worktreeMatches && sessionFilter === "all") || sessions.length ? [{ repo, wt, sessions, total: all.length }] : [];
  }));
  const filtered = !!needle || repoFilter !== "all" || statusFilter !== "active" || sessionFilter !== "all";
  const clearFilters = () => { setQuery(""); setRepoFilter("all"); setStatusFilter("active"); setSessionFilter("all"); };
  const peek = (label: string, action: () => void) => <button type="button" className="agt-peek" aria-label={label} title={label}
    onPointerDown={keepPointerFocus} onMouseDown={keepPointerFocus} onClick={action}>Peek</button>;

  const taskRow = ({ task, status, attachments }: ResolvedTask) => {
    const current = task.id === p.activeTaskId;
    const showSessions = expanded[task.id] ?? grouping === "task";
    const taskMatchesQuery = !needle || [task.title, task.repoName, task.repoPath, task.branch, task.worktreePath].join(" ").toLocaleLowerCase().includes(needle);
    const visibleAttachments = taskMatchesQuery ? attachments : attachments.filter(({ reference }) => reference.title.toLocaleLowerCase().includes(needle));
    return <div className={`agt-task${current ? " current" : ""}`} key={task.id}>
      <div className="agt-task-row">
        <button type="button" className="agt-task-open" aria-label={`Open task ${task.title}`} aria-current={current ? "page" : undefined}
          title={`${task.title} · ${task.repoName} / ${task.branch}`} onClick={() => p.onOpenTask(task.id)}>
          <span className="agt-task-title">{task.pinned && <Pin size={10} />}<strong>{task.title}</strong></span>
          <span className="agt-task-location">{task.repoName} / {task.branch}</span>
          <span className={`agt-status ${status}`}><span />{statusLabels[status]}{current && <span className="agt-current">Active</span>}</span>
        </button>
        <div className="agt-task-actions">
          <button type="button" className={`agt-pin${task.pinned ? " pinned" : ""}`} aria-label={`${task.pinned ? "Unpin" : "Pin"} task ${task.title}`}
            aria-pressed={task.pinned} title={task.pinned ? "Unpin task" : "Pin task"} disabled={storageBlocked}
            onClick={() => { const result = togglePin(task.id); if (!result.ok) showToast(result.error); }}><Pin size={12} /></button>
          {peek(`Peek task ${task.title}`, () => p.onPeek({ taskId: task.id }))}
        </div>
      </div>
      {attachments.length > 0 && <button type="button" className="agt-session-toggle" aria-label={`${showSessions ? "Hide" : "Show"} sessions for ${task.title}`}
        aria-expanded={showSessions} onClick={() => setExpanded(old => ({ ...old, [task.id]: !showSessions }))}>
        <span className={showSessions ? "expanded" : ""}><Chevron size={10} /></span>{attachments.length} {attachments.length === 1 ? "session" : "sessions"}
      </button>}
      {showSessions && visibleAttachments.map(({ reference, session, reason }) => <div className="agt-attached-row" key={`${reference.sessionId}:${reference.generation}`}>
        <button type="button" className={`ag-session-choice agt-attached-session${current && !reason && session && p.activeSessionId === session.id ? " selected" : ""}`}
          aria-label={`Open ${reference.title} in task ${task.title}`} title={`${reference.title} · ${reason || !session ? "Unavailable" : sessionStatus(session)}`}
          disabled={!!reason || !session} onClick={() => p.onOpenTask(task.id, reference.sessionId)}>
          <span className={`ag-session-dot ${reason ? "ended" : sessionDot(session)}`} /><span>{reference.title}</span><small>{reason || !session ? "Unavailable" : sessionStatus(session)}</small>
        </button>
        {peek(`Peek ${reference.title} in task ${task.title}`, () => p.onPeek(reason || !session ? { taskId: task.id } : { wtKey: task.wtKey, sessionId: reference.sessionId }))}
      </div>)}
      {!attachments.length && <span className="agt-task-empty">No attached sessions</span>}
    </div>;
  };

  return <aside className="ag-navigator agt-navigator" aria-label="Session navigator">
    <div className="ag-panel-heading"><b>Tasks & sessions</b><div className="agt-heading-actions">
      <button type="button" className="ag-icon" aria-label="New task" title="New task" onClick={p.onNewTask}><Plus size={13} /></button>
      <button type="button" className="ag-icon" aria-label="Hide session navigator" title="Hide session navigator" onClick={p.onHide}><X size={12} /></button>
    </div></div>
    <label className="ag-search"><Search size={13} /><input type="text" aria-label="Find sessions or worktrees" placeholder="Find a task, session, or worktree…" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <div className="agt-filters">
      <select aria-label="Filter by repository" value={repoFilter} onChange={event => setRepoFilter(event.target.value)}>
        <option value="all">All repositories</option>{[...repositoryOptions].sort((a, b) => a[1].localeCompare(b[1])).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <select aria-label="Filter tasks by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
        <option value="active">Active tasks</option><option value="all">All tasks</option><option value="needs-input">Needs you</option><option value="running">Running</option>
        <option value="idle">Idle</option><option value="completed">Completed history</option><option value="unavailable">Unavailable</option>
      </select>
    </div>
    <div className="agt-grouping" role="group" aria-label="Group tasks">
      <button type="button" aria-pressed={grouping === "task"} className={grouping === "task" ? "selected" : ""} onClick={() => setGrouping("task")}>By task</button>
      <button type="button" aria-pressed={grouping === "priority"} className={grouping === "priority" ? "selected" : ""} onClick={() => setGrouping("priority")}>Priority</button>
      <span>{matches.length} {matches.length === 1 ? "task" : "tasks"}</span>
    </div>
    {storageError && <div className="agt-storage-note" role="status"><p>{storageBlocked ? "Saved tasks need attention. " : "Task changes could not be saved. "}{storageError}</p>
      <button type="button" onClick={() => { const result = reloadFromStorage(); if (!result.ok) showToast(result.error); }}>Reload saved tasks</button>
    </div>}
    <div className="ag-nav-scroll">
      {matches.length ? grouping === "task" ? matches.map(taskRow) : priorities.map(status => {
        const group = matches.filter(item => item.status === status);
        return group.length > 0 && <section className="agt-priority-group" key={status} aria-label={`${statusLabels[status]} tasks`}>
          <h3 className={`agt-group-label ${status}`}>{statusLabels[status]}<span>{group.length}</span></h3>{group.map(taskRow)}
        </section>;
      }) : <div className="agt-empty"><Terminal size={19} /><strong>{tasks.length ? "No matching tasks" : "Give your work a name"}</strong>
        <p>{tasks.length ? "Try another filter. Your active terminal stays in place." : "Group existing sessions and keep a context snapshot for each task."}</p>
        {filtered ? <button type="button" onClick={clearFilters}>Clear task filters</button> : <button type="button" onClick={p.onNewTask}>Create a task</button>}
      </div>}
      <section className="agt-direct" aria-label="Worktrees and unattached sessions">
        <h3 className="agt-group-label">Worktrees & sessions<span>{direct.length}</span></h3>
        <select className="agt-session-filter" aria-label="Filter existing sessions by status" value={sessionFilter} onChange={event => setSessionFilter(event.target.value)}>
          <option value="all">All existing sessions</option><option value="needs-input">Needs you</option><option value="running">Running sessions</option><option value="ended">Ended sessions</option><option value="shell">Shells</option>
        </select>
        {direct.map(({ repo, wt, sessions, total }) => <div className="ag-wt-group" key={wt.wtKey}>
          <button type="button" className={`ag-wt-choice${p.activeWtKey === wt.wtKey ? " selected" : ""}`} title={wt.path} onClick={() => p.onOpenSession(wt.wtKey)}>
            <Fork size={12} /><span>{wt.branch}</span><small>{total}</small>
          </button>
          <span className="agt-direct-repo">{repo.name}</span>
          {sessions.map(session => <div className="agt-direct-session" key={session.id}>
            <button type="button" className={`ag-session-choice${!p.activeTaskId && p.activeWtKey === wt.wtKey && p.activeSessionId === session.id ? " selected" : ""}`}
              title={`${session.title} · ${sessionStatus(session)}`} onClick={() => p.onOpenSession(wt.wtKey, session.id)}>
              <span className={`ag-session-dot ${sessionDot(session)}`} /><span>{session.title}</span><small>{sessionStatus(session)}</small>
            </button>{peek(`Peek session ${session.title}`, () => p.onPeek({ wtKey: wt.wtKey, sessionId: session.id }))}
          </div>)}
        </div>)}
        {!direct.length && <p className="agt-direct-empty">{needle || repoFilter !== "all" || sessionFilter !== "all" ? "No matching worktrees or sessions." : "Add a repository to see its worktrees here."}</p>}
      </section>
    </div>
    <div className="agt-footer"><p>Peek keeps your terminal in place.</p><div>
      <button type="button" onClick={p.onNewWorktree}><Plus size={11} />New worktree</button>
      <button type="button" onClick={p.onAllWorktrees}><Fork size={11} />All worktrees</button>
    </div></div>
  </aside>;
}
