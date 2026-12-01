import { useEffect, useRef, useState } from "react";
import { useAgentTasks, resolveTask, type AgentTask } from "../../agentTasks";
import { Doc, X } from "../../icons";
import { hasBackend, ipc } from "../../ipc";
import { useStore, type LaneSession } from "../../store";
import type { RepoNode } from "../../types";
import { composeContextMd, mdRender, readWtContext, type WtContext } from "../WorktreeContext";
import Modal from "./Modal";
import "../../styles/agent-task-details.css";

export type AgentPeekTarget = { taskId: string } | { wtKey: string; sessionId: string };
const status = (s: LaneSession) => !s.running ? "Ended" : s.restarting ? "Restarting" : s.kind === "shell" ? "Shell" : s.activity === "waiting" ? "Needs you" : "Running";
const editable = (context: AgentTask["contextSnapshots"][number]["context"]): WtContext => ({ ...context, links: context.links.map(link => ({ ...link })), files: [...context.files] });
function savedBrief(context: AgentTask["contextSnapshots"][number]["context"]) {
  const body = composeContextMd(editable(context)).replace(/^# [^\n]*\n/, "").trim();
  return body ? mdRender(body) : <p className="ag-muted">No brief captured for this task.</p>;
}
const contextFor = (task: AgentTask) => task.contextSnapshots.find(s => s.id === task.contextSnapshotId)!;

export function CreateAgentTask({ tree, selectedKey, onClose, onCreated, onNewWorktree }: {
  tree: RepoNode[]; selectedKey?: string; onClose: () => void; onCreated: (id: string) => void; onNewWorktree: () => void;
}) {
  const sessions = useStore(s => s.sessions);
  const [requestId] = useState(() => crypto.randomUUID());
  const [wtKey, setWtKey] = useState(selectedKey ?? tree[0]?.worktrees[0]?.wtKey ?? "");
  const [title, setTitle] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);
  const repo = tree.find(r => r.worktrees.some(w => w.wtKey === wtKey));
  const create = () => {
    if (submitted.current || !repo) return;
    const session = sessions[wtKey]?.find(s => s.id === sessionId);
    if (sessionId && !session) { setError("That session is no longer available. Choose another session."); return; }
    const source = readWtContext(wtKey);
    const context = { ...source, title: typeof source.title === "string" && source.title.trim() ? source.title : title.trim() };
    const result = useAgentTasks.getState().createTask({ requestId, title, repoId: repo.repoId, wtKey,
      context, ...(session ? { session: { sessionId: session.id, generation: session.gen } } : {}) });
    if (!result.ok) { setError(result.error); return; }
    submitted.current = true;
    onCreated(result.value.id);
  };
  return <Modal title="Create task" icon={Doc} sub="Organize work without starting a new process" onClose={onClose} foot={<><button className="cx-btn" onClick={onClose}>Cancel</button><button className="cx-btn cx-btn--primary" disabled={!repo || !title.trim()} onClick={create}>Create task</button></>}>
    <div className="ag-task-form">
      <label>Task title<input className="cx-input" autoFocus value={title} onChange={e => setTitle(e.target.value)} maxLength={200} placeholder="Add CSV export" /></label>
      <label>Worktree<select aria-label="Worktree" className="cx-input" value={wtKey} onChange={e => { setWtKey(e.target.value); setSessionId(""); }}>
        {tree.map(r => <optgroup key={r.repoId} label={r.name}>{r.worktrees.map(w => <option value={w.wtKey} key={w.wtKey}>{r.name} / {w.branch} — {w.path}</option>)}</optgroup>)}
      </select></label>
      <label>Attach session (optional)<select aria-label="Attach session (optional)" className="cx-input" value={sessionId} onChange={e => setSessionId(e.target.value)}><option value="">Choose later</option>{(sessions[wtKey] ?? []).map(s => <option key={s.id} value={s.id}>{s.title} · {status(s)}</option>)}</select></label>
      <p className="ag-muted">The worktree brief is copied into this task. Attaching a session records a link; it does not send context to the agent.</p>
      <button className="cx-btn" onClick={() => { onClose(); onNewWorktree(); }}>Create a new worktree…</button>
      {error && <p role="alert" className="ag-task-error">{error}</p>}
    </div>
  </Modal>;
}

export function AttachAgentSession({ task, onClose }: { task: AgentTask; onClose: () => void }) {
  const tree = useStore(s => s.tree), sessions = useStore(s => s.sessions);
  const resolved = resolveTask(task, tree, sessions);
  const [sessionId, setSessionId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const available = resolved.worktree ? (sessions[task.wtKey] ?? []).filter(s => !task.sessionRefs.some(ref => ref.sessionId === s.id && ref.generation === s.gen)) : [];
  const attach = () => {
    const s = available.find(candidate => candidate.id === sessionId);
    if (!s) { setError("Choose an available session."); return; }
    const result = useAgentTasks.getState().attachSession({ taskId: task.id, sessionId: s.id, generation: s.gen, context: editable(contextFor(task).context) });
    if (!result.ok) { setError(result.error); return; }
    onClose();
  };
  return <Modal title="Attach session" icon={Doc} sub={`${task.title} · ${task.repoName} / ${task.branch}`} onClose={onClose} foot={<><button className="cx-btn" onClick={onClose}>Cancel</button><button className="cx-btn cx-btn--primary" disabled={!available.some(s => s.id === sessionId)} onClick={attach}>Attach session</button></>}>
    <div className="ag-task-form"><label>Session<select aria-label="Session" className="cx-input" value={sessionId} onChange={e => setSessionId(e.target.value)}><option value="">Select a session</option>{available.map(s => <option key={s.id} value={s.id}>{s.title} · {status(s)}</option>)}</select></label>
      <p className="ag-muted">Attach a terminal already opened in this worktree. Your current terminal and input stay unchanged. Open the attached session when you are ready to switch.</p>
      {!available.length && <p>No unattached sessions are available. Open a shell or agent through the existing worktree controls first.</p>}
      {error && <p role="alert" className="ag-task-error">{error}</p>}
    </div>
  </Modal>;
}

// Drafts are view state only. They survive panel/Settings navigation, never
// become a launch command, and are not written over the shared worktree brief.
const drafts = new Map<string, WtContext>();
export function AgentTaskContext({ task, session, onAttach }: { task: AgentTask; session?: LaneSession; onAttach: () => void }) {
  const [editing, setEditing] = useState(() => drafts.has(task.id));
  const [draft, setDraft] = useState(() => drafts.get(task.id) ?? editable(contextFor(task).context));
  const [revisionId, setRevisionId] = useState(task.contextSnapshotId);
  const [error, setError] = useState<string | null>(null);
  const showToast = useStore(s => s.showToast);
  const attachment = task.sessionRefs.find(ref => ref.sessionId === session?.id && ref.generation === session.gen);
  const snapshot = task.contextSnapshots.find(s => s.id === revisionId) ?? contextFor(task);
  const update = (value: WtContext) => { setDraft(value); drafts.set(task.id, value); };
  const save = () => {
    const result = useAgentTasks.getState().addContextSnapshot(task.id, draft);
    if (!result.ok) { setError(result.error); return; }
    drafts.delete(task.id); setEditing(false); setRevisionId(useAgentTasks.getState().tasks.find(t => t.id === task.id)!.contextSnapshotId); setError(null);
  };
  return <div className="ag-task-context">
    <div className="ag-context-title"><Doc size={16} /><h2>{task.title}</h2></div>
    <dl><dt>Repository</dt><dd>{task.repoName}</dd><dt>Branch</dt><dd>{task.branch}</dd><dt>Path</dt><dd className="ag-path">{task.worktreePath}</dd><dt>Task</dt><dd>{task.completedAt ? "Completed by you" : "Active"}</dd>{session && <><dt>Session</dt><dd>{session.title} · {status(session)}</dd><dt>Agent profile</dt><dd>{session.agentId ?? (session.kind === "shell" ? "Direct shell" : "Unspecified")}</dd></>}</dl>
    <p className="ag-muted">Saved for this task. Revisions are not sent to running agents and do not change the shared worktree brief.</p>
    {attachment && <button className="cx-btn" onClick={() => setRevisionId(attachment.contextSnapshotId)}>View context captured for this session</button>}
    <label className="ag-task-revision">Saved revision<select aria-label="Context revision" value={snapshot.id} onChange={e => setRevisionId(e.target.value)}>{task.contextSnapshots.map((s, i) => <option key={s.id} value={s.id}>Revision {i + 1} · {new Date(s.createdAt).toLocaleString()}</option>)}</select></label>
    {editing ? <div className="ag-task-form"><label>Context title<input className="cx-input" value={draft.title} onChange={e => update({ ...draft, title: e.target.value })} /></label><label>Task context<textarea className="cx-input" rows={7} value={draft.body} onChange={e => update({ ...draft, body: e.target.value })} /></label><p className="ag-muted">References and file links are retained in the new revision.</p><button className="cx-btn cx-btn--primary" onClick={save}>Save new revision</button><button className="cx-btn" onClick={() => { drafts.delete(task.id); setEditing(false); }}>Discard draft</button></div>
      : <><div className="ag-context-body">{snapshot.context.title && <h3>{snapshot.context.title}</h3>}{savedBrief(snapshot.context)}</div><div className="ag-panel-actions"><button onClick={() => { update(editable(snapshot.context)); setEditing(true); }}>Write a new revision</button><button onClick={() => { void navigator.clipboard.writeText(composeContextMd(editable(snapshot.context))).then(() => showToast("Task context copied"), () => showToast("Could not copy task context")); }}>Copy saved context</button></div></>}
    <div className="ag-panel-actions"><button onClick={onAttach}>Attach existing session…</button><button onClick={() => { const result = useAgentTasks.getState().setCompleted(task.id, !task.completedAt); if (!result.ok) setError(result.error); }}>{task.completedAt ? "Reopen task" : "Mark task complete"}</button></div>
    <p className="ag-muted">Completing a task keeps its sessions, services, worktree, and saved revisions.</p>
    {error && <p role="alert" className="ag-task-error">{error}</p>}
  </div>;
}

/** Plain text only: peek never mounts a terminal or registers an input sink. */
function TerminalExcerpt({ session }: { session: LaneSession }) {
  const key = `${session.id}:${session.gen}:${session.backendGeneration ?? "unknown"}`;
  const [excerpt, setExcerpt] = useState<{ key: string; text: string }>({ key: "", text: "" });
  useEffect(() => {
    let cancelled = false;
    if (!hasBackend()) return;
    void ipc.terminalGetBuffer(session.id).then(snapshot => {
      const live = useStore.getState().sessions[session.wtKey]?.find(s => s.id === session.id);
      if (cancelled || !live || live.gen !== session.gen || live.backendGeneration !== session.backendGeneration || !snapshot || snapshot.generation !== live.backendGeneration) return;
      const bytes = Uint8Array.from(atob(snapshot.buffer), c => c.charCodeAt(0));
      const text = new TextDecoder().decode(bytes).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(-12000);
      setExcerpt({ key, text });
    }).catch(() => { if (!cancelled) setExcerpt({ key, text: "" }); });
    return () => { cancelled = true; };
  }, [key, session.id, session.wtKey, session.gen, session.backendGeneration]);
  return <div className="ag-peek-output"><b>Output when peek opened</b>{excerpt.key === key && excerpt.text ? <pre tabIndex={0}>{excerpt.text}</pre> : <p className="ag-muted">No output snapshot available. Open the terminal to inspect its current output.</p>}</div>;
}

export function AgentTaskPeek({ target, onClose, onOpenTask, onOpenSession }: {
  target: AgentPeekTarget; onClose: () => void; onOpenTask: (id: string) => void; onOpenSession: (wtKey: string, id: string) => void;
}) {
  const tasks = useAgentTasks(s => s.tasks), tree = useStore(s => s.tree), sessions = useStore(s => s.sessions);
  const task = "taskId" in target ? tasks.find(t => t.id === target.taskId) : undefined;
  const resolved = task ? resolveTask(task, tree, sessions) : null;
  const directRepo = "wtKey" in target ? tree.find(r => r.worktrees.some(w => w.wtKey === target.wtKey)) : undefined;
  const session = resolved?.selectedSession ?? ("sessionId" in target && directRepo ? sessions[target.wtKey]?.find(s => s.id === target.sessionId) : undefined);
  const wt = resolved?.worktree ?? ("wtKey" in target ? directRepo?.worktrees.find(w => w.wtKey === target.wtKey) : undefined);
  // Clicking Peek with a mouse leaves the terminal focused. Escape closes the
  // peek only when focus is within it; the terminal still owns its own Escape.
  return <aside className="ag-peek" aria-label="Read-only peek" onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
    <div className="ag-panel-heading"><b>Peek · read only</b><button className="ag-icon" aria-label="Close peek" onMouseDown={e => e.preventDefault()} onClick={onClose}><X size={13} /></button></div>
    <div className="ag-context-scroll"><h2>{task?.title ?? session?.title ?? "Unavailable session"}</h2><p className="ag-muted">Your active terminal stays in place until you choose Open.</p>
      <dl><dt>Repository</dt><dd>{task?.repoName ?? directRepo?.name ?? "Unavailable"}</dd><dt>Branch</dt><dd>{task?.branch ?? wt?.branch ?? "Unavailable"}</dd><dt>Path</dt><dd className="ag-path">{task?.worktreePath ?? wt?.path ?? "Unavailable"}</dd>{session && <><dt>Session</dt><dd>{session.title} · {status(session)}</dd><dt>Profile</dt><dd>{session.agentId ?? (session.kind === "shell" ? "Direct shell" : "Unspecified")}</dd></>}</dl>
      {!wt && <p role="status">This worktree is unavailable. Saved task details remain accessible.</p>}
      {task && <><div className="ag-context-body">{savedBrief(contextFor(task).context)}</div><p className="ag-muted">Saved context; delivery to an agent is not recorded.</p><ul className="ag-peek-sessions">{resolved?.attachments.map(a => <li key={`${a.reference.sessionId}:${a.reference.generation}`}>{a.reference.title} · {a.session ? status(a.session) : "Unavailable execution"}</li>)}</ul></>}
      {session && <TerminalExcerpt key={`${session.id}:${session.gen}`} session={session} />}
      <div className="ag-panel-actions">{task ? <button onClick={() => onOpenTask(task.id)}>Open task</button> : <button disabled={!session || !wt} onClick={() => { if (session && wt) onOpenSession(wt.wtKey, session.id); }}>Open terminal</button>}</div>
    </div>
  </aside>;
}
