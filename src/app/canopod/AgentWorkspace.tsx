import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from "react";
import { Bell, Chevron, Doc, ExpandH, Fork, Search, Server, SidebarIcon, Sparkle, Terminal, X } from "../../icons";
import { resolveTask, useAgentTasks, type AgentTaskPanel } from "../../agentTasks";
import AgentTaskNavigator from "./AgentTaskNavigator";
import { AgentTaskContext, AgentTaskPeek, AttachAgentSession, CreateAgentTask, type AgentPeekTarget } from "./AgentTaskDetails";
import { setAppearance } from "../../appearance";
import { useStore, type LaneSession } from "../../store";
import type { RepoNode, ServiceNode, WorktreeNode } from "../../types";
import { readWtContext, mdRender } from "../WorktreeContext";
import { requestTerminalSearch } from "../TerminalPane";
import type { NextAction } from "../nextAction";
import AnchoredMenu from "./AnchoredMenu";
import ServiceRail from "./ServiceRail";
import WorkSurface, { type CompactTerminalControls, type PaneKind } from "./WorkSurface";
import type { LaneLaunch } from "./laneLaunch";
import "../../styles/agent-workspace.css";

export interface AgentPresentation {
  focus: boolean;
  navigator: boolean;
  panel: AgentTaskPanel;
  focusPanel: AgentTaskPanel;
  panes: Record<string, PaneKind[]>;
  filters: Record<string, string>;
}
export const INITIAL_AGENT_PRESENTATION: AgentPresentation = { focus: false, navigator: true, panel: null, focusPanel: null, panes: {}, filters: {} };
export interface AgentWorkspaceControls { runAction: (action: string) => boolean }
const sessionStatus = (session: LaneSession) => !session.running ? "Ended" : session.kind === "shell" ? "Shell" : session.activity === "waiting" ? "Needs you" : "Running";

interface Props {
  repo: RepoNode | null;
  wt: WorktreeNode | null;
  tree: RepoNode[];
  na: NextAction | null;
  launch: LaneLaunch;
  presentation: AgentPresentation;
  onPresentation: (next: AgentPresentation) => void;
  controlsRef: Ref<AgentWorkspaceControls>;
  attnRef: RefObject<HTMLButtonElement | null>;
  attentionCount: number;
  onSelect: (wtKey: string) => void;
  onWorktrees: (overview?: boolean) => void;
  onNew: () => void;
  onAddRepo: () => void;
  onPalette: () => void;
  onActivity: () => void;
  onSync: () => void;
  onSettings: () => void;
  onNext: () => void;
  onEditContext: () => void;
  onOpenService: (service: ServiceNode) => void;
  onDatabase: () => void;
  onSetup: () => void;
  onDirty: () => void;
  onSwitchBranch?: () => void;
  onRemove: () => void;
}

/** A compact view over the existing sessions. Mode and panel changes never
 * create a PTY; TerminalWorkspace owns every live renderer above this view. */
export default function AgentWorkspace(p: Props) {
  const { wt, repo, presentation: view } = p;
  const sessions = useStore(s => s.sessions);
  const activeTerm = useStore(s => s.activeTerm);
  const setActiveTerm = useStore(s => s.setActiveTerm);
  const restartService = useStore(s => s.restartService);
  const openWorktree = useStore(s => s.openWorktree);
  const gitPull = useStore(s => s.gitPull);
  const syncSubmodules = useStore(s => s.syncSubmodules);
  const showToast = useStore(s => s.showToast);
  const [menu, setMenu] = useState<"app" | "worktree" | null>(null);
  const tasks = useAgentTasks(s => s.tasks);
  const activeTaskId = useAgentTasks(s => s.activeTaskId);
  const task = tasks.find(t => t.id === activeTaskId);
  const resolvedTask = task ? resolveTask(task, p.tree, sessions) : null;
  const [peek, setPeek] = useState<AgentPeekTarget | null>(null);
  const [creatingTask, setCreatingTask] = useState(false);
  const [attachingTask, setAttachingTask] = useState(false);
  const selectionRef = useRef<{ taskId: string | null; wtKey?: string; id?: string }>({ taskId: null });
  const scope = task ? `task:${task.id}` : wt?.wtKey ?? "";
  const appAnchor = useRef<HTMLButtonElement>(null);
  const wtAnchor = useRef<HTMLButtonElement>(null);
  const surface = useRef<CompactTerminalControls>(null);
  const patch = (next: Partial<AgentPresentation>) => p.onPresentation({ ...view, ...next });
  const panel = view.focus ? view.focusPanel : task ? task.panel : view.panel;
  const focusTerminal = () => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".compact-terminal-pane.is-active:not(.hidden) .xterm-helper-textarea")?.focus({ preventScroll: true }));
  const toggleFocus = () => { patch({ focus: !view.focus, focusPanel: null }); focusTerminal(); };
  const toggleNavigator = () => {
    if (window.innerWidth <= 760 && task && task.panel) useAgentTasks.getState().setPanel(task.id, null);
    setPeek(null);
    const opening = view.focus || !view.navigator || (window.innerWidth <= 760 && !!panel);
    patch({ navigator: opening, focus: false, ...(window.innerWidth <= 760 && opening ? { panel: null } : {}) });
    if (!opening) focusTerminal();
  };
  const setPanel = (next: AgentTaskPanel) => {
    if (task && !view.focus) {
      const result = useAgentTasks.getState().setPanel(task.id, next);
      if (!result.ok) { showToast(result.error); return; }
    }
    patch(view.focus ? { focusPanel: next } : task ? {} : { panel: next });
  };
  const closePanel = () => { setPanel(null); focusTerminal(); };
  const togglePanel = (next: Exclude<AgentTaskPanel, null> = "context") => { if (panel === next) closePanel(); else setPanel(next); };
  useImperativeHandle(p.controlsRef, () => ({ runAction(action) {
    if (action === "agent-focus") toggleFocus();
    else if (action === "agent-navigator" || action === "toggle-sidebar") toggleNavigator();
    else if (action === "agent-panel") togglePanel();
    else if (action === "agent-palette") p.onPalette();
    else return surface.current?.runAction(action) ?? false;
    return true;
  } }));

  const currentSessions = wt ? sessions[wt.wtKey] ?? [] : [];
  const active = currentSessions.find(s => s.id === (wt ? activeTerm[wt.wtKey] : undefined)) ?? currentSessions[0];
  const context = wt ? readWtContext(wt.wtKey) : null;
  useEffect(() => {
    const previous = selectionRef.current;
    selectionRef.current = { taskId: task?.id ?? null, wtKey: wt?.wtKey, id: active?.id };
    if (!task) return;
    const remember = () => {
      if (!active) return;
      const result = useAgentTasks.getState().rememberSession(task.id, active.id, active.gen);
      if (!result.ok) { showToast(result.error); useAgentTasks.getState().clearActiveTask(); }
    };
    if (previous.taskId !== task.id && resolvedTask?.selectedSession && active?.id !== resolvedTask.selectedSession.id) {
      const linked = resolvedTask.attachments.some(a => a.session?.id === active?.id && a.session?.gen === active?.gen);
      if (linked && active) remember();
      else useAgentTasks.getState().clearActiveTask();
      return;
    }
    if (wt?.wtKey !== task.wtKey && resolvedTask?.worktree) { useAgentTasks.getState().clearActiveTask(); return; }
    if (active?.id && previous.id !== active.id && wt?.wtKey === task.wtKey) {
      const linked = resolvedTask?.attachments.some(a => a.session?.id === active.id);
      if (linked) remember();
      else {
        useAgentTasks.getState().clearActiveTask();
        if (wt && view.panes[wt.wtKey]?.every(pane => pane === "logs")) patch({ panes: { ...view.panes, [wt.wtKey]: ["shell"] } });
      }
    }
  }, [task?.id, wt?.wtKey, active?.id, active?.gen, resolvedTask?.worktree]);
  const choose = (key: string, id?: string) => {
    const live = useStore.getState();
    if (live.tree.flatMap(r => r.worktrees).filter(w => w.wtKey === key).length !== 1 || id && !live.sessions[key]?.some(s => s.id === id && s.wtKey === key)) { showToast("That worktree or session is no longer available."); return; }
    useAgentTasks.getState().clearActiveTask();
    setPeek(null);
    p.onSelect(key);
    if (id) {
      setActiveTerm(key, id);
      if (view.panes[key]?.every(pane => pane === "logs")) patch({ panes: { ...view.panes, [key]: ["shell"] } });
      focusTerminal();
    }
    setMenu(null);
  };
  const openTask = (id: string, sessionId?: string) => {
    const state = useAgentTasks.getState();
    const found = state.tasks.find(t => t.id === id);
    if (!found) return;
    if (sessionId) {
      const linked = resolveTask(found, useStore.getState().tree, useStore.getState().sessions).attachments.find(a => a.session?.id === sessionId)?.session;
      if (!linked) { showToast("That saved execution is unavailable. Attach the current session explicitly."); return; }
      const remembered = state.rememberSession(id, sessionId, linked.gen);
      if (!remembered.ok) { showToast(remembered.error); return; }
    }
    const result = useAgentTasks.getState().openTask(id);
    if (!result.ok) { showToast(result.error); return; }
    const target = result.value;
    selectionRef.current = { taskId: id, wtKey: target.worktree?.wtKey ?? wt?.wtKey, id: target.selectedSession?.id ?? active?.id };
    if (target.worktree) p.onSelect(target.worktree.wtKey);
    if (target.selectedSession && target.worktree) { setActiveTerm(target.worktree.wtKey, target.selectedSession.id); focusTerminal(); }
    patch({ focusPanel: view.focus ? target.task.panel : null, ...(sessionId ? { panes: { ...view.panes, [`task:${id}`]: ["shell"] } } : {}) });
    setPeek(null); setCreatingTask(false); setMenu(null);
  };
  const taskTargetReady = !!resolvedTask?.worktree && resolvedTask.worktree.wtKey === wt?.wtKey;
  const taskTerminalReady = !task || taskTargetReady && !!resolvedTask?.selectedSession && resolvedTask.attachments.some(a => a.session?.id === active?.id && a.session?.gen === active?.gen);
  const item = (label: string, action: () => void, disabled = false) => <button role="menuitem" className="cx-pop__item" disabled={disabled} onClick={() => { setMenu(null); action(); }}>{label}</button>;
  const appButton = <button className="ag-app-button" ref={appAnchor} aria-label="Canopod menu" aria-haspopup="menu" aria-expanded={menu === "app"} onClick={() => setMenu(menu === "app" ? null : "app")}><Fork size={15} /><span>canopod<span className="ag-brand-dot">.</span></span><Chevron size={10} /></button>;
  const worktreeButton = <button className="ag-location" ref={wtAnchor} aria-label="Worktree and session menu" aria-haspopup="menu" aria-expanded={menu === "worktree"} onClick={() => setMenu(menu === "worktree" ? null : "worktree")} disabled={!wt || !!task && !taskTargetReady}><span className="ag-repo">{task?.repoName ?? repo?.name}</span><span className="ag-slash">/</span><span>{task?.title ?? wt?.branch ?? "Choose a worktree"}</span><Chevron size={10} /></button>;
  const activityButton = <button ref={p.attnRef} className={"ag-icon" + (p.attentionCount ? " ag-attention" : "")} aria-label={`Activity${p.attentionCount ? ` — ${p.attentionCount} need you` : ""}`} title="Activity across all worktrees" onClick={p.onActivity}><Bell size={13} />{p.attentionCount > 0 && <span>{p.attentionCount}</span>}</button>;
  const panelButton = <button className="ag-icon" title="Toggle side panel" aria-label="Toggle side panel" aria-expanded={!!panel} onClick={() => togglePanel()}><SidebarIcon size={14} /></button>;
  const focusLeading = <div className="ag-focus-leading">{appButton}{worktreeButton}</div>;
  const focusTrailing = <div className="ag-focus-actions">{activityButton}<button className="ag-focus-exit" aria-label="Exit focus" title="Exit focus" onClick={toggleFocus}><ExpandH size={12} /><span>Exit focus</span></button>{panelButton}</div>;

  return <section className={`ag-workspace${view.focus ? " ag-workspace--focus" : ""}`} aria-label="Agent workspace">
    {!view.focus && <header className="ag-workspace-bar" data-tauri-drag-region>
      {appButton}<span className="ag-mode"><Sparkle size={12} /> Agent mode</span>
      <button className="ag-icon" title="Toggle session navigator" aria-label="Toggle session navigator" aria-expanded={view.navigator} onClick={toggleNavigator}><SidebarIcon size={14} /></button>
      {worktreeButton}<div className="ag-spacer" />
      <button className="ag-icon" title="Find a worktree or command" aria-label="Command palette" onClick={p.onPalette}><Search size={13} /></button>
      {activityButton}<button className="ag-icon" title="Focus terminal" aria-label="Focus terminal" onClick={toggleFocus}><ExpandH size={14} /></button>{panelButton}
    </header>}
    <div className="ag-workspace-body">
      {view.navigator && !view.focus && <AgentTaskNavigator tree={p.tree} sessions={sessions} activeTaskId={activeTaskId} activeSessionId={active?.id} activeWtKey={wt?.wtKey}
        onOpenTask={openTask} onOpenSession={choose} onPeek={setPeek} onNewTask={() => setCreatingTask(true)} onNewWorktree={p.onNew} onAllWorktrees={() => p.onWorktrees(true)} onHide={toggleNavigator} />}
      <main className="ag-main">
        {wt && taskTerminalReady ? <WorkSurface wt={wt} panes={view.panes[scope] ?? ["shell"]} setPanes={panes => patch({ panes: { ...view.panes, [scope]: panes } })} filter={view.filters[scope] ?? "all"} onFilter={filter => patch({ filters: { ...view.filters, [scope]: filter } })} na={p.na} onNext={p.onNext} onRestart={s => restartService(s.svcKey)} launch={p.launch} onEditContext={task ? () => setPanel("context") : p.onEditContext}
          compact={{ scope, focus: view.focus, leading: view.focus ? focusLeading : undefined, trailing: view.focus ? focusTrailing : undefined, controlsRef: surface, onFind: requestTerminalSearch }} />
          : task ? <div className="ag-no-worktree">{view.focus && <div className="ag-empty-focus">{focusLeading}{focusTrailing}</div>}<div className="ag-task-placeholder"><h2>{task.title}</h2><p>{taskTargetReady ? "Choose an attached session or attach an existing terminal. Creating a task does not start a process." : "This task's original worktree is unavailable. Its saved context and session history are preserved."}</p><div className="ag-panel-actions"><button onClick={() => setPanel("context")}>View saved context</button><button disabled={!taskTargetReady} onClick={() => setAttachingTask(true)}>Attach existing session…</button>{resolvedTask?.attachments.map(a => <button key={`${a.reference.sessionId}:${a.reference.generation}`} disabled={!a.session} onClick={() => openTask(task.id, a.reference.sessionId)}>Open {a.reference.title}{!a.session ? " · unavailable execution" : ""}</button>)}<button onClick={() => { useAgentTasks.getState().clearActiveTask(); }}>Return to worktree terminals</button></div></div></div>
          : <div className="ag-no-worktree">{view.focus && <div className="ag-empty-focus">{focusLeading}{focusTrailing}</div>}<div><Terminal size={25} /><h1>Your workspace, ready for agents.</h1><p>Add a repository to open shells and coding agents in its worktrees.</p><button className="cx-btn cx-btn--primary" onClick={p.onAddRepo}>Add repository</button></div></div>}
      </main>
      {panel && task ? <aside className="ag-context-panel ag-task-details" aria-label="Task details">
        <div className="ag-panel-heading"><b>{task.title}</b><button className="ag-icon" aria-label="Close side panel" onClick={closePanel}><X size={13} /></button></div>
        <nav className="ag-task-panel-tabs" aria-label="Task panels">{(["context", "services", "changes", "explorer", "chat", "workflow"] as const).map(name => <button key={name} aria-pressed={panel === name} onClick={() => setPanel(name)}>{name[0].toUpperCase() + name.slice(1)}</button>)}</nav>
        <div className="ag-task-panel-content">{panel === "context" ? <><AgentTaskContext key={task.id} task={task} session={taskTerminalReady ? active : undefined} onAttach={() => setAttachingTask(true)} /><div className="ag-context-scroll"><b>Attached sessions</b><div className="ag-panel-actions">{resolvedTask?.attachments.map(a => <button key={`${a.reference.sessionId}:${a.reference.generation}`} disabled={!a.session} onClick={() => openTask(task.id, a.reference.sessionId)}>Open {a.reference.title} · {a.session ? sessionStatus(a.session) : "Unavailable execution"}</button>)}</div></div></>
          : panel === "services" ? taskTargetReady && wt ? <><ServiceRail wt={wt} onOpenService={p.onOpenService} onDatabase={p.onDatabase} /><div className="ag-context-scroll"><p>{task.repoName} / {task.branch}</p><div className="ag-panel-actions"><button onClick={p.onSetup}>Run setup…</button><button onClick={p.onDatabase}>Database tools…</button><button onClick={() => p.onWorktrees()}>Manage worktree</button></div></div></> : <p className="ag-context-scroll">This worktree is unavailable.</p>
          : panel === "changes" ? <div className="ag-context-scroll"><p>{task.repoName} / {task.branch}</p><p className="ag-muted">Review the current worktree changes using the existing Git review tools.</p><div className="ag-panel-actions"><button disabled={!taskTargetReady} onClick={p.onDirty}>Review changes…</button></div></div>
          : <div className="ag-context-scroll"><h2>{panel[0].toUpperCase() + panel.slice(1)}</h2><p className="ag-muted">{panel === "explorer" ? "In-app file browsing is planned next. You can open this worktree in your editor today." : panel === "chat" ? "This terminal session is separate from worktree Claude chat. Use Claude chat in the worktree tools, or continue in this terminal." : "Structured run events are not connected yet. Session status reflects terminal lifecycle only; no subagent relationships are inferred."}</p>{panel === "explorer" && <div className="ag-panel-actions"><button disabled={!taskTargetReady} onClick={() => openWorktree(task.wtKey, "editor")}>Open worktree in editor</button></div>}</div>}
        </div>
      </aside> : panel && <aside className="ag-context-panel" aria-label={panel === "context" ? "Worktree context" : "Worktree services"}>
        <div className="ag-panel-heading"><b>{panel === "context" ? "Context" : "Services"}</b><button className="ag-icon" aria-label="Close side panel" onClick={closePanel}><X size={13} /></button></div>
        {wt && repo ? panel === "services" ? <><ServiceRail wt={wt} onOpenService={p.onOpenService} onDatabase={p.onDatabase} /><div className="ag-panel-actions"><button onClick={p.onSetup}>Run setup…</button><button onClick={p.onDatabase}>Database tools…</button><button onClick={() => p.onWorktrees()}>Manage worktree</button></div></> : <div className="ag-context-scroll">
          <div className="ag-context-title"><Fork size={16} /><h2>{context?.title || wt.branch}</h2></div>
          <dl><dt>Repository</dt><dd>{repo.name}</dd><dt>Branch</dt><dd>{wt.branch}</dd><dt>Path</dt><dd className="ag-path">{wt.path}</dd>{active && <><dt>Session</dt><dd>{active.title} · {sessionStatus(active)}</dd>{active.agentId && <><dt>Agent profile</dt><dd>{active.agentId}</dd></>}</>}</dl>
          {context?.body ? <div className="ag-context-body">{mdRender(context.body)}</div> : <p className="ag-muted">Add a brief and references to carry into your agent sessions.</p>}
          {(context?.pr || context?.issue) && <div className="ag-references"><b>References</b>{context.pr && <p>{context.pr}</p>}{context.issue && <p>{context.issue}</p>}</div>}
          <div className="ag-panel-actions"><button onClick={p.onEditContext}>Edit context…</button><button onClick={p.onDirty}>Review changes…</button><button onClick={() => openWorktree(wt.wtKey, "editor")}>Open worktree in editor</button><button onClick={() => p.onWorktrees()}>Manage worktree</button></div>
        </div> : <p className="ag-muted">Select a worktree to see its details.</p>}
      </aside>}
      {!view.focus && <nav className="ag-panel-rail" aria-label="Workspace panels">
        <button className={panel === "context" ? "selected" : ""} title="Worktree context" aria-label="Worktree context" aria-pressed={panel === "context"} onClick={() => togglePanel("context")}><Doc size={16} /></button>
        <button className={panel === "services" ? "selected" : ""} title="Services" aria-label="Services" aria-pressed={panel === "services"} onClick={() => togglePanel("services")}><Server size={16} /></button>
        <button title="Review changes" aria-label="Review changes" disabled={!wt || !!task && !taskTargetReady} onClick={p.onDirty}><Fork size={16} /></button>
        <div className="ag-spacer" /><button title="Manage worktree" aria-label="Manage worktree" disabled={!!task && !taskTargetReady} onClick={() => p.onWorktrees()}><SidebarIcon size={16} /></button>
      </nav>}
      {peek && <AgentTaskPeek target={peek} onClose={() => setPeek(null)} onOpenTask={openTask} onOpenSession={choose} />}
    </div>
    {creatingTask && <CreateAgentTask tree={p.tree} selectedKey={wt?.wtKey} onClose={() => setCreatingTask(false)} onCreated={openTask} onNewWorktree={p.onNew} />}
    {attachingTask && task && <AttachAgentSession task={task} onClose={() => setAttachingTask(false)} />}
    {menu === "app" && <AnchoredMenu anchor={appAnchor} align="left" width={278} label="Canopod" onClose={() => setMenu(null)}>
      <div className="cx-pop__head"><Fork size={13} /> Canopod <span className="cx-k">Agent mode</span></div>
      {item("New task…", () => setCreatingTask(true))}{item("Worktrees", () => p.onWorktrees())}{item("All worktrees", () => p.onWorktrees(true))}{item(view.focus ? "Exit terminal focus" : "Focus terminal", toggleFocus)}
      {item(view.navigator ? "Hide session navigator" : "Show session navigator", toggleNavigator)}
      <div className="cx-pop__sep" />{item("New worktree…", p.onNew)}{item("Add repository…", p.onAddRepo)}{item("Command palette…", p.onPalette)}{item("Activity…", p.onActivity)}{item("Sync worktrees", p.onSync)}
      <div className="cx-pop__sep" />{item("Settings & keyboard shortcuts…", p.onSettings)}{item("Toggle light / dark theme", () => setAppearance({ theme: document.documentElement.dataset.theme === "light" ? "dark" : "light" }))}
    </AnchoredMenu>}
    {menu === "worktree" && wt && (!task || taskTargetReady) && <AnchoredMenu anchor={wtAnchor} align="left" width={320} label="Worktree and session" onClose={() => setMenu(null)}>
      <div className="ag-menu-summary"><b>{repo?.name} / {wt.branch}</b><small>{wt.path}</small>{active && <span>{active.title} · {sessionStatus(active)}</span>}</div>
      {item("Manage worktree", () => p.onWorktrees())}{item("Context…", task ? () => setPanel("context") : p.onEditContext)}{item("Review changes…", p.onDirty)}{item("Open in editor", () => openWorktree(wt.wtKey, "editor"))}
      <div className="cx-pop__sep" />{item("New shell", () => { surface.current?.runAction("agent-new-shell"); })}{p.launch.agents.map(agent => <span key={agent.id}>{item(`Start ${agent.name || agent.command}`, () => { patch({ panes: { ...view.panes, [wt.wtKey]: ["shell"] } }); p.launch.startAgent({ repo: repo!, wt, profile: agent }); })}</span>)}
      <div className="cx-pop__sep" />{p.onSwitchBranch && item("Switch branch…", p.onSwitchBranch)}{item("Pull", () => gitPull(wt.wtKey))}{item("Sync submodules", () => syncSubmodules(wt.wtKey))}{item("Run setup…", p.onSetup)}{item("Database…", p.onDatabase)}{item("Services", () => setPanel("services"))}
      <div className="cx-pop__sep" />{item("Reveal in Finder", () => openWorktree(wt.wtKey, "finder"))}{item("Open in external terminal", () => openWorktree(wt.wtKey, "terminal"))}{item("Copy path", () => { navigator.clipboard?.writeText(wt.path).then(() => showToast("Path copied"), () => showToast("Could not copy path")); })}{!wt.isMain && item("Remove worktree…", p.onRemove)}
    </AnchoredMenu>}
  </section>;
}
