import { useImperativeHandle, useRef, useState, type Ref, type RefObject } from "react";
import { Bell, Chevron, Doc, ExpandH, Fork, Search, Server, SidebarIcon, Sparkle, Terminal, X } from "../../icons";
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
  panel: "context" | "services" | null;
  focusPanel: "context" | "services" | null;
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
  const [search, setSearch] = useState("");
  const appAnchor = useRef<HTMLButtonElement>(null);
  const wtAnchor = useRef<HTMLButtonElement>(null);
  const surface = useRef<CompactTerminalControls>(null);
  const patch = (next: Partial<AgentPresentation>) => p.onPresentation({ ...view, ...next });
  const panel = view.focus ? view.focusPanel : view.panel;
  const focusTerminal = () => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".compact-terminal-pane.is-active:not(.hidden) .xterm-helper-textarea")?.focus({ preventScroll: true }));
  const toggleFocus = () => { patch({ focus: !view.focus, focusPanel: null }); focusTerminal(); };
  const toggleNavigator = () => {
    const opening = view.focus || !view.navigator || (window.innerWidth <= 760 && !!panel);
    patch({ navigator: opening, focus: false, ...(window.innerWidth <= 760 && opening ? { panel: null } : {}) });
    if (!opening) focusTerminal();
  };
  const setPanel = (next: AgentPresentation["panel"]) => patch(view.focus ? { focusPanel: next } : { panel: next });
  const closePanel = () => { setPanel(null); focusTerminal(); };
  const togglePanel = (next: "context" | "services" = "context") => { if (panel === next) closePanel(); else setPanel(next); };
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
  const choose = (key: string, id?: string) => {
    p.onSelect(key);
    if (id) {
      setActiveTerm(key, id);
      if (view.panes[key]?.every(pane => pane === "logs")) patch({ panes: { ...view.panes, [key]: ["shell"] } });
      focusTerminal();
    }
    setMenu(null);
  };
  const item = (label: string, action: () => void, disabled = false) => <button role="menuitem" className="cx-pop__item" disabled={disabled} onClick={() => { setMenu(null); action(); }}>{label}</button>;
  const appButton = <button className="ag-app-button" ref={appAnchor} aria-label="Canopod menu" aria-haspopup="menu" aria-expanded={menu === "app"} onClick={() => setMenu(menu === "app" ? null : "app")}><Fork size={15} /><span>canopod<span className="ag-brand-dot">.</span></span><Chevron size={10} /></button>;
  const worktreeButton = <button className="ag-location" ref={wtAnchor} aria-label="Worktree and session menu" aria-haspopup="menu" aria-expanded={menu === "worktree"} onClick={() => setMenu(menu === "worktree" ? null : "worktree")} disabled={!wt}><span className="ag-repo">{repo?.name}</span><span className="ag-slash">/</span><span>{wt?.branch ?? "Choose a worktree"}</span><Chevron size={10} /></button>;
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
      {view.navigator && !view.focus && <aside className="ag-navigator" aria-label="Session navigator">
        <div className="ag-panel-heading"><b>Sessions</b><button className="ag-icon" title="Hide session navigator" onClick={toggleNavigator}><X size={12} /></button></div>
        <label className="ag-search"><Search size={12} /><input aria-label="Find sessions or worktrees" placeholder="Find session or worktree…" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <div className="ag-nav-scroll">{p.tree.map(r => {
          const worktrees = r.worktrees.filter(w => `${r.name} ${w.branch} ${(sessions[w.wtKey] ?? []).map(s => s.title).join(" ")}`.toLowerCase().includes(search.toLowerCase()));
          return worktrees.length ? <div className="ag-repo-group" key={r.repoId}><div className="ag-repo-label">{r.name}<span>{worktrees.length}</span></div>{worktrees.map(w => <div className="ag-wt-group" key={w.wtKey}>
            <button className={"ag-wt-choice" + (wt?.wtKey === w.wtKey ? " selected" : "")} onClick={() => choose(w.wtKey)} title={w.path}><Fork size={12} /><span>{w.branch}</span><small>{(sessions[w.wtKey] ?? []).length}</small></button>
            {(sessions[w.wtKey] ?? []).map(s => <button className={"ag-session-choice" + (wt?.wtKey === w.wtKey && active?.id === s.id ? " selected" : "")} key={s.id} onClick={() => choose(w.wtKey, s.id)} title={`${s.title} · ${sessionStatus(s)}`}><span className={`ag-session-dot ${s.running ? s.activity === "waiting" ? "waiting" : "running" : "ended"}`} /><span>{s.title}</span><small>{sessionStatus(s)}</small></button>)}
          </div>)}</div> : null;
        })}</div>
        <button className="ag-nav-manage" onClick={() => p.onWorktrees(true)}><Fork size={12} /> All worktrees</button>
      </aside>}
      <main className="ag-main">
        {wt ? <WorkSurface wt={wt} panes={view.panes[wt.wtKey] ?? ["shell"]} setPanes={panes => patch({ panes: { ...view.panes, [wt.wtKey]: panes } })} filter={view.filters[wt.wtKey] ?? "all"} onFilter={filter => patch({ filters: { ...view.filters, [wt.wtKey]: filter } })} na={p.na} onNext={p.onNext} onRestart={s => restartService(s.svcKey)} launch={p.launch} onEditContext={p.onEditContext}
          compact={{ focus: view.focus, leading: view.focus ? focusLeading : undefined, trailing: view.focus ? focusTrailing : undefined, controlsRef: surface, onFind: requestTerminalSearch }} />
          : <div className="ag-no-worktree">{view.focus && <div className="ag-empty-focus">{focusLeading}{focusTrailing}</div>}<div><Terminal size={25} /><h1>Your workspace, ready for agents.</h1><p>Add a repository to open shells and coding agents in its worktrees.</p><button className="cx-btn cx-btn--primary" onClick={p.onAddRepo}>Add repository</button></div></div>}
      </main>
      {panel && <aside className="ag-context-panel" aria-label={panel === "context" ? "Worktree context" : "Worktree services"}>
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
        <button title="Review changes" aria-label="Review changes" disabled={!wt} onClick={p.onDirty}><Fork size={16} /></button>
        <div className="ag-spacer" /><button title="Manage worktree" aria-label="Manage worktree" onClick={() => p.onWorktrees()}><SidebarIcon size={16} /></button>
      </nav>}
    </div>
    {menu === "app" && <AnchoredMenu anchor={appAnchor} align="left" width={278} label="Canopod" onClose={() => setMenu(null)}>
      <div className="cx-pop__head"><Fork size={13} /> Canopod <span className="cx-k">Agent mode</span></div>
      {item("Worktrees", () => p.onWorktrees())}{item("All worktrees", () => p.onWorktrees(true))}{item(view.focus ? "Exit terminal focus" : "Focus terminal", toggleFocus)}
      {item(view.navigator ? "Hide session navigator" : "Show session navigator", () => patch({ navigator: !view.navigator, focus: false }))}
      <div className="cx-pop__sep" />{item("New worktree…", p.onNew)}{item("Add repository…", p.onAddRepo)}{item("Command palette…", p.onPalette)}{item("Activity…", p.onActivity)}{item("Sync worktrees", p.onSync)}
      <div className="cx-pop__sep" />{item("Settings & keyboard shortcuts…", p.onSettings)}{item("Toggle light / dark theme", () => setAppearance({ theme: document.documentElement.dataset.theme === "light" ? "dark" : "light" }))}
    </AnchoredMenu>}
    {menu === "worktree" && wt && <AnchoredMenu anchor={wtAnchor} align="left" width={320} label="Worktree and session" onClose={() => setMenu(null)}>
      <div className="ag-menu-summary"><b>{repo?.name} / {wt.branch}</b><small>{wt.path}</small>{active && <span>{active.title} · {sessionStatus(active)}</span>}</div>
      {item("Manage worktree", () => p.onWorktrees())}{item("Context…", p.onEditContext)}{item("Review changes…", p.onDirty)}{item("Open in editor", () => openWorktree(wt.wtKey, "editor"))}
      <div className="cx-pop__sep" />{item("New shell", () => { surface.current?.runAction("agent-new-shell"); })}{p.launch.agents.map(agent => <span key={agent.id}>{item(`Start ${agent.name || agent.command}`, () => { patch({ panes: { ...view.panes, [wt.wtKey]: ["shell"] } }); p.launch.startAgent({ repo: repo!, wt, profile: agent }); })}</span>)}
      <div className="cx-pop__sep" />{p.onSwitchBranch && item("Switch branch…", p.onSwitchBranch)}{item("Pull", () => gitPull(wt.wtKey))}{item("Sync submodules", () => syncSubmodules(wt.wtKey))}{item("Run setup…", p.onSetup)}{item("Database…", p.onDatabase)}{item("Services", () => setPanel("services"))}
      <div className="cx-pop__sep" />{item("Reveal in Finder", () => openWorktree(wt.wtKey, "finder"))}{item("Open in external terminal", () => openWorktree(wt.wtKey, "terminal"))}{item("Copy path", () => { navigator.clipboard?.writeText(wt.path).then(() => showToast("Path copied"), () => showToast("Could not copy path")); })}{!wt.isMain && item("Remove worktree…", p.onRemove)}
    </AnchoredMenu>}
  </section>;
}
