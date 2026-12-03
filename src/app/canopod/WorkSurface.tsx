/* Agent and shell sessions share a persistent Terminal workspace. Logs can
   appear alongside it without remounting sessions or resetting filters. */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Play, PopIn, PopOut, Sparkle, Spinner, Terminal as TerminalIcon, Logs as LogsIcon, Plus, X } from "../../icons";
import { hasBackend, type AgentCfg } from "../../ipc";
import { laneLabel, useStore, type LaneSession } from "../../store";
import type { ServiceNode, WorktreeNode } from "../../types";
import { TerminalSlot } from "../TerminalWorkspace";
import LogsPane from "./LogsPane";
import AnchoredMenu from "./AnchoredMenu";
import { agentState, type NextAction } from "../nextAction";
import { useWtContext } from "../WorktreeContext";
import { Chevron } from "../../icons";
import type { LaneLaunch } from "./laneLaunch";
import "../../styles/compact-terminal.css";
import QaWorkspace from "./QaWorkspace";

export interface CompactTerminalArrangement {
  readonly sessionIds: readonly string[];
  readonly direction: "row" | "column";
  readonly ratio: number;
  readonly zoomed: boolean;
}
export interface CompactWorkSurface {
  /** Presentation scope may be a task; it never changes PTY ownership. */
  readonly scope?: string;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  readonly arrangement?: CompactTerminalArrangement;
  readonly onArrangementChange?: (arrangement: CompactTerminalArrangement) => void;
  readonly focus?: boolean;
  readonly controlsRef?: RefObject<CompactTerminalControls | null>;
  readonly onFind?: (sessionId: string) => void;
}
export interface CompactTerminalControls { runAction: (action: string) => boolean }
const compactArrangements = new Map<string, CompactTerminalArrangement>();
// Agent presentation is independent from the existing Worktrees preferences.
const compactLogsLayouts = new Map<string, { terminalRatio: number; logsAlongside: boolean }>();
const EMPTY_ARRANGEMENT: CompactTerminalArrangement = { sessionIds: [], direction: "row", ratio: .5, zoomed: false };

export type PaneKind = "logs" | "shell" | "agent";
export type LayoutId = "runtime" | "split" | "agent" | "shell" | "terminal";

// Legacy layout IDs remain valid for commands and saved preferences.
export const LAYOUTS: Record<LayoutId, { panes: PaneKind[]; label: string }> = {
  runtime: { panes: ["logs"], label: "Logs" },
  terminal: { panes: ["shell"], label: "Terminal" },
  shell: { panes: ["shell", "logs"], label: "Terminal + Logs" },
  agent: { panes: ["shell"], label: "Terminal" },
  split: { panes: ["shell", "logs"], label: "Terminal + Logs" },
};
export const LAYOUT_ORDER: LayoutId[] = ["runtime", "terminal", "shell"];
export function layoutLabel(panes: PaneKind[]): string {
  return panes.every(p => p === "logs") ? "Logs" : panes.includes("logs") ? "Terminal + Logs" : "Terminal";
}
export const panesOf = (l: LayoutId): PaneKind[] => [...LAYOUTS[l].panes];

const EMPTY: LaneSession[] = [];
// Ownership transfers outlive the view that initiated them. Prevent two clicks
// (or two routes) from racing to create the same native terminal window.
const popoutTransfers = new Map<string, symbol>();
const popoutReturns = new Set<string>();

/* Settings lets a repo configure several agent CLIs, but every launch here
   silently took the first one — so the second and third were configurable and
   unreachable. With more than one configured, launching asks which; with one,
   it stays a single click. `render` receives the click handler so the caller
   keeps its own button styling (a tab chip, or the empty state's primary). */
function StartAgent({
  agents,
  onPick,
  render,
}: {
  agents: AgentCfg[];
  onPick: (profile?: AgentCfg) => void;
  render: (open: () => void, ref: React.RefObject<HTMLButtonElement | null>) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const many = agents.length > 1;
  return (
    <>
      {render(() => (many ? setOpen((o) => !o) : onPick()), ref)}
      {open && many && (
        <AnchoredMenu anchor={ref} onClose={() => setOpen(false)} align="left" width={214}>
          <div className="cx-pop__head">
            <Sparkle size={11} />
            Start an agent
          </div>
          {agents.map((a, i) => (
            <button
              key={a.id}
              className="cx-pop__item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(a);
              }}
            >
              <span className="cx-pop__ic">
                <Sparkle size={13} />
              </span>
              {a.name || a.command}
              {i === 0 && <span className="cx-k">default</span>}
            </button>
          ))}
        </AnchoredMenu>
      )}
    </>
  );
}

interface WorkSurfaceProps {
  wt: WorktreeNode;
  panes: PaneKind[];
  setPanes: (p: PaneKind[]) => void;
  filter: string;
  onFilter: (svcKey: string) => void;
  na: NextAction | null;
  onNext: () => void;
  onRestart: (s: ServiceNode) => void;
  launch: LaneLaunch;
  onEditContext: () => void;
  compact?: CompactWorkSurface;
}

export default function WorkSurface(props: WorkSurfaceProps) {
  return (
    <QaWorkspace wt={props.wt} enabled={hasBackend()} compact={props.compact}>
      {(visible) => <TerminalWorkSurface {...props} workspaceVisible={visible} />}
    </QaWorkspace>
  );
}

function TerminalWorkSurface({
  wt,
  panes,
  setPanes,
  filter,
  onFilter,
  na,
  onNext,
  onRestart,
  launch,
  onEditContext,
  compact,
  workspaceVisible,
}: WorkSurfaceProps & { workspaceVisible: boolean }) {
  const view = useStore(s => s.workspaceViews[wt.wtKey]);
  const setWorkspaceLayout = useStore(s => s.setWorkspaceLayout);
  const setWorkspaceTerminalRatio = useStore(s => s.setWorkspaceTerminalRatio);
  const isCompact = !!compact;
  const [, updateCompactLayout] = useState(0);
  const compactScope = compact?.scope ?? wt.wtKey;
  const compactLayout = compactLogsLayouts.get(compactScope);
  const split = isCompact ? compactLayout?.terminalRatio ?? .6 : view?.layout.terminalRatio ?? .6;
  const setSplit = (ratio: number) => {
    if (!isCompact) { setWorkspaceTerminalRatio(wt.wtKey, ratio); return; }
    compactLogsLayouts.set(compactScope, { logsAlongside: compactLogsLayouts.get(compactScope)?.logsAlongside ?? panes.includes("logs"), terminalRatio: Math.max(.35, Math.min(.75, ratio)) });
    updateCompactLayout(value => value + 1);
  };
  const [drag, setDrag] = useState(false);
  const workRef = useRef<HTMLDivElement>(null);
  const terminalVisible = panes.some(p => p !== "logs");
  const showLogs = !terminalVisible || panes.includes("logs");
  const alongside = isCompact ? (terminalVisible ? showLogs : compactLayout?.logsAlongside ?? false) : view?.layout.logsAlongside ?? panes.length > 1;
  const layout = terminalVisible ? showLogs ? "shell" : "terminal" : "runtime";
  useEffect(() => {
    if (!isCompact) { setWorkspaceLayout(wt.wtKey, layout); return; }
    if (terminalVisible) compactLogsLayouts.set(compactScope, { terminalRatio: compactLogsLayouts.get(compactScope)?.terminalRatio ?? .6, logsAlongside: showLogs });
  }, [wt.wtKey, compactScope, layout, isCompact, terminalVisible, showLogs, setWorkspaceLayout]);
  useEffect(() => {
    if (!drag) return;
    const move = (e: MouseEvent) => {
      const rect = workRef.current?.getBoundingClientRect();
      if (rect?.width) setSplit(Math.min(0.75, Math.max(0.35, (e.clientX - rect.left) / rect.width)));
    };
    const up = () => setDrag(false);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    const cursor = document.body.style.cursor, selection = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.cursor = cursor;
      document.body.style.userSelect = selection;
    };
  }, [drag, wt.wtKey, isCompact, setWorkspaceTerminalRatio]);
  const workspaceBody = (body: ReactNode) => <div className={"cxs-workbody" + (terminalVisible && showLogs ? " is-split" : "")} ref={workRef}>
    <div className="cxs-workslot" hidden={!terminalVisible} style={{ flex: showLogs ? split : 1 }}>{body}</div>
    {terminalVisible && showLogs && <div className={"cxs-vdiv" + (drag ? " is-on" : "")} role="separator" aria-label="Resize terminal pane" aria-orientation="vertical" aria-valuemin={35} aria-valuemax={75} aria-valuenow={Math.round(split * 100)} tabIndex={0}
      onMouseDown={e => { e.preventDefault(); setDrag(true); }}
      onKeyDown={e => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setSplit(split + (e.key === "ArrowRight" ? .02 : -.02)); } }} />}
    <div className="cxs-workslot cxs-workslot--logs" hidden={!showLogs} style={{ flex: terminalVisible ? 1 - split : 1 }}>
      <div className="cxs-pane"><LogsPane visible={workspaceVisible && showLogs} wt={wt} filter={filter} onFilter={onFilter} na={na} onNext={onNext} onRestart={onRestart} /></div>
    </div>
  </div>;
  if (compact) return <div className={"cxs-work cxs-work--unified cxs-work--compact" + (compact.focus ? " is-focus" : "")}>
    <Pane wt={wt} hidden={!workspaceVisible || !terminalVisible} launch={launch} onEditContext={onEditContext} compact={compact} renderBody={workspaceBody}
      onLogs={() => setPanes(["logs"])} onTerminal={() => setPanes(alongside ? ["shell", "logs"] : ["shell"])}
      onToggleLogs={() => setPanes(terminalVisible && showLogs ? ["shell"] : ["shell", "logs"])} logsAlongside={terminalVisible && showLogs} />
  </div>;
  return <div className="cxs-work cxs-work--unified">
    <div className="cx-tabs cxs-worknav" aria-label="Workspace view">
      <button className={"cx-tab" + (!terminalVisible ? " is-on" : "")} aria-pressed={!terminalVisible} onClick={() => setPanes(["logs"])}><LogsIcon size={12} />Logs</button>
      <button className={"cx-tab" + (terminalVisible ? " is-on" : "")} aria-pressed={terminalVisible} onClick={() => setPanes(alongside ? ["shell", "logs"] : ["shell"])}><TerminalIcon size={12} />Terminal</button>
      {terminalVisible && <button className="cx-btn cx-btn--sm cxs-alongside" aria-pressed={showLogs} onClick={() => setPanes(showLogs ? ["shell"] : ["shell", "logs"])}>Logs alongside</button>}
    </div>
    <div className={"cxs-workbody" + (terminalVisible && showLogs ? " is-split" : "")} ref={workRef}>
      <div className="cxs-workslot" hidden={!terminalVisible} style={{ flex: showLogs ? split : 1 }}>
        <Pane wt={wt} hidden={!workspaceVisible || !terminalVisible} launch={launch} onEditContext={onEditContext} />
      </div>
      {terminalVisible && showLogs && <div className={"cxs-vdiv" + (drag ? " is-on" : "")} role="separator" aria-label="Resize terminal pane" aria-orientation="vertical" aria-valuemin={35} aria-valuemax={75} aria-valuenow={Math.round(split * 100)} tabIndex={0}
        onMouseDown={e => { e.preventDefault(); setDrag(true); }}
        onKeyDown={e => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setSplit(split + (e.key === "ArrowRight" ? 0.02 : -0.02)); } }} />}
      <div className="cxs-workslot cxs-workslot--logs" hidden={!showLogs} style={{ flex: terminalVisible ? 1 - split : 1 }}>
        <div className="cxs-pane"><LogsPane visible={workspaceVisible && showLogs} wt={wt} filter={filter} onFilter={onFilter} na={na} onNext={onNext} onRestart={onRestart} /></div>
      </div>
    </div>
  </div>;
}

function Pane({ wt, hidden, launch, onEditContext, compact, renderBody, onLogs, onTerminal, onToggleLogs, logsAlongside }: {
  wt: WorktreeNode;
  hidden: boolean;
  launch: LaneLaunch;
  onEditContext: () => void;
  compact?: CompactWorkSurface;
  renderBody?: (body: ReactNode) => ReactNode;
  onLogs?: () => void;
  onTerminal?: () => void;
  onToggleLogs?: () => void;
  logsAlongside?: boolean;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [pickProfile, setPickProfile] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLButtonElement>(null);
  const paneRoot = useRef<HTMLDivElement>(null);
  const splitRoot = useRef<HTMLDivElement>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [, updateArrangement] = useState(0);
  const [ctx] = useWtContext(wt.wtKey);
  const all = useStore((s) => s.sessions[wt.wtKey] ?? EMPTY);
  const activeTerm = useStore((s) => s.activeTerm[wt.wtKey]);
  const setActiveTerm = useStore((s) => s.setActiveTerm);
  const closeSession = useStore((s) => s.closeSession);
  const restartSession = useStore((s) => s.restartSession);
  const detached = useStore((s) => s.detachedTerms);
  const setTermDetached = useStore((s) => s.setTermDetached);
  const showToast = useStore((s) => s.showToast);

  const mine = all;
  const active = mine.find(s => s.id === activeTerm) ?? mine[mine.length - 1];
  const compactScope = compact?.scope ?? wt.wtKey;
  const arrangement = compact?.arrangement ?? compactArrangements.get(compactScope) ?? EMPTY_ARRANGEMENT;
  const retained = [...new Set(arrangement.sessionIds)].filter(id => mine.some(s => s.id === id)).slice(0, 2);
  const visibleIds = compact && retained.length === 2
    ? retained.includes(active?.id) ? retained : [active?.id, retained.find(id => id !== active?.id)].filter((id): id is string => !!id)
    : active ? [active.id] : [];
  const hasSplit = !!compact && visibleIds.length === 2;
  const zoomed = hasSplit && arrangement.zoomed;
  const terminalRatio = Math.max(.2, Math.min(.8, Number.isFinite(arrangement.ratio) ? arrangement.ratio : .5));
  const saveArrangement = (next: CompactTerminalArrangement) => {
    compactArrangements.set(compactScope, next);
    compact?.onArrangementChange?.(next);
    updateArrangement(value => value + 1);
  };
  const focusSession = (id: string) => {
    setActiveTerm(wt.wtKey, id);
    requestAnimationFrame(() => {
      const host = [...(paneRoot.current?.querySelectorAll<HTMLElement>("[data-compact-session]") ?? [])].find(node => node.dataset.compactSession === id);
      host?.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea")?.focus({ preventScroll: true });
    });
  };
  const chooseSession = (id: string, focusTerminal = true) => {
    if (compact && hasSplit && !visibleIds.includes(id)) {
      saveArrangement({ ...arrangement, sessionIds: visibleIds.map(member => member === active?.id ? id : member) });
    }
    if (focusTerminal) focusSession(id);else setActiveTerm(wt.wtKey, id);
    if (compact && hidden) onTerminal?.();
  };
  const splitTerminal = (direction: "row" | "column") => {
    if (!active) return;
    setActionsOpen(false);onTerminal?.();
    let second = visibleIds.find(id => id !== active.id) ?? mine.find(s => s.id !== active.id && !detached.has(s.id))?.id;
    if (!second) {
      const before = new Set(mine.map(s => s.id));
      launch.startShell();
      second = useStore.getState().sessions[wt.wtKey]?.find(s => !before.has(s.id))?.id;
    }
    if (!second) { showToast("Open another terminal to split this workspace");return; }
    const ids = hasSplit ? visibleIds : [active.id, second];
    saveArrangement({ sessionIds: ids, direction, ratio: terminalRatio, zoomed: false });
    focusSession(second);
  };
  const toggleZoom = () => {
    if (!hasSplit) return;
    saveArrangement({ ...arrangement, sessionIds: visibleIds, zoomed: !zoomed });
    if (active) focusSession(active.id);
  };
  // Portals retain their React parentage. Listen on the actual DOM so focusing
  // either docked xterm updates the active pane without creating another slot.
  useEffect(() => {
    const host = paneRoot.current;
    if (!compact || !host) return;
    const activate = (event: Event) => {
      const node = (event.target as Element)?.closest<HTMLElement>("[data-compact-session]");
      if (node && host.contains(node) && node.dataset.compactSession) setActiveTerm(wt.wtKey, node.dataset.compactSession);
    };
    host.addEventListener("focusin", activate);host.addEventListener("pointerdown", activate);
    return () => { host.removeEventListener("focusin", activate);host.removeEventListener("pointerdown", activate); };
  }, [!!compact, wt.wtKey, setActiveTerm]);
  useEffect(() => {
    if (!compact) return;
    const strip = paneRoot.current?.querySelector(".cxs-sessionlist");
    const selected = strip?.querySelector('[aria-selected="true"]');
    if (!strip || !selected) return;
    const container = strip.getBoundingClientRect(), tab = selected.getBoundingClientRect();
    if (tab.left < container.left) strip.scrollLeft -= container.left - tab.left;
    else if (tab.right > container.right) strip.scrollLeft += tab.right - container.right;
  }, [!!compact, active?.id, mine.length]);
  const startAgent = (profile?: AgentCfg) => {
    setAddOpen(false);
    setPickProfile(false);
    setActionsOpen(false);
    if (compact) onTerminal?.();
    const started = launch.startAgent(profile ? { profile } : undefined);
    if (compact) void Promise.resolve(started).then(() => {
      const id = useStore.getState().activeTerm[wt.wtKey];
      if (compact && id) focusSession(id);
    });
  };

  const popOut = async (id: string) => {
    if (!hasBackend()) {
      showToast("Pop-out is available in the desktop app");
      return;
    }
    const sess = useStore.getState().sessions[wt.wtKey]?.find(s => s.id === id);
    if (!sess || sess.restarting || sess.backendGeneration === undefined) {
      showToast("The terminal is still starting — try again when it is ready");
      return;
    }
    if (popoutTransfers.has(id)) return;
    const transfer = Symbol(id);
    popoutTransfers.set(id, transfer);
    const ownsTransfer = () => popoutTransfers.get(id) === transfer;
    const sameExecution = () => {
      const current = useStore.getState().sessions[wt.wtKey]?.find(s => s.id === id);
      return current && !current.restarting && current.gen === sess.gen && current.backendGeneration === sess.backendGeneration;
    };
    const release = () => {
      if (ownsTransfer()) {
        popoutTransfers.delete(id);
        popoutReturns.delete(id);
        if (sameExecution()) setTermDetached(id, false);
      }
    };
    try {
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
      const label = laneLabel(id);
      const existing = await WebviewWindow.getByLabel(label);
      if (!sameExecution()) { release(); return; }
      if (existing) {
        await existing.setFocus();
        if (sameExecution()) setTermDetached(id, true);
        if (ownsTransfer()) popoutTransfers.delete(id);
        return;
      }
      const title = sess.title;
      // Detached windows attach only to this execution, never a later restart.
      const url = `terminal.html?id=${encodeURIComponent(id)}&cwd=${encodeURIComponent(wt.path)}&branch=${encodeURIComponent(wt.branch)}&title=${encodeURIComponent(title)}&generation=${sess.backendGeneration}`;
      setTermDetached(id, true);
      const win = new WebviewWindow(label, {
        url,
        width: 560,
        height: 360,
        minWidth: 360,
        minHeight: 220,
        title: `${title} — ${wt.branch}`,
        decorations: false,
        resizable: true,
      });
      await win.once("tauri://created", () => {
        if (!sameExecution() || popoutReturns.has(id)) void win.close().catch(() => showToast("Could not close terminal window"));
      });
      await win.once("tauri://error", () => { release(); showToast("Could not open terminal window"); });
      await win.once("tauri://destroyed", release);
    } catch {
      release();
      showToast("Could not open terminal window");
    }
  };

  const bringBack = async (id: string) => {
    if (hasBackend()) {
      popoutReturns.add(id);
      try {
        const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
        const w = await WebviewWindow.getByLabel(laneLabel(id));
        if (!w && popoutTransfers.has(id)) return; // close when creation finishes
        await w?.close();
      } catch {
        popoutReturns.delete(id);
        showToast("Could not close terminal window");
        return;
      }
    }
    popoutReturns.delete(id);
    setTermDetached(id, false);
  };

  const newShell = () => {
    setAddOpen(false);setActionsOpen(false);onTerminal?.();launch.startShell();
    const id = useStore.getState().activeTerm[wt.wtKey];if (id) focusSession(id);
  };
  const closeActive = () => {
    setActionsOpen(false);if (!active) return;closeSession(active.id);
    const id = useStore.getState().activeTerm[wt.wtKey];if (id) focusSession(id);
  };
  useEffect(() => {
    const ref = compact?.controlsRef;if (!ref) return;
    const controls: CompactTerminalControls = { runAction(action) {
      if (action === "agent-new-shell") newShell();
      else if (action === "agent-close-tab") closeActive();
      else if (action === "agent-split-right") splitTerminal("row");
      else if (action === "agent-split-down") splitTerminal("column");
      else if (action === "agent-zoom") toggleZoom();
      else if (action === "agent-find" && active && compact.onFind) compact.onFind(active.id);
      else if (/^agent-tab-[1-9]$/.test(action)) { const session = mine[Number(action.slice(-1)) - 1];if (session) chooseSession(session.id); }
      else return false;
      return true;
    } };
    ref.current = controls;
    return () => { if (ref.current === controls) ref.current = null; };
  });
  const body = mine.length === 0 ? <div className="cxs-empty">
    <span className="eic"><TerminalIcon size={17} /></span>
    <span className="et">Start working in this terminal</span>
    <span className="es">Start an agent with this worktree’s context, or open a shell in its directory.</span>
    <div className="cxs-emptyactions">
      <StartAgent agents={launch.agents} onPick={startAgent} render={(open, ref) => <button ref={ref} className="cx-btn cx-btn--primary cx-btn--sm" onClick={open}><Sparkle size={12} />Start agent{launch.agents.length > 1 && <Chevron size={10} />}</button>} />
      <button className="cx-btn cx-btn--sm" onClick={() => compact ? newShell() : launch.startShell()}><TerminalIcon size={12} />Open terminal</button>
    </div>
  </div> : <div ref={splitRoot} className={"cxs-pbody cxs-pbody--term" + (compact ? " compact-terminal-panes" + (hasSplit ? " has-split" : "") + (zoomed ? " is-zoomed" : "") : "")}
    style={compact ? { flexDirection: arrangement.direction } : undefined}>
    {mine.map(s => {
      const isActive = active?.id === s.id;
      const visible = compact ? visibleIds.includes(s.id) && (!zoomed || isActive) : isActive;
      const index = visibleIds.indexOf(s.id);
      const paneStyle = compact ? { order: index === 1 ? 2 : 0, flex: hasSplit && !zoomed ? `${index === 1 ? 1 - terminalRatio : terminalRatio} 1 0` : "1 1 0" } : undefined;
      if (detached.has(s.id)) return visible ? <div key={s.id} className={compact ? "compact-terminal-pane compact-detached-pane" : "cxs-empty"} data-compact-session={compact ? s.id : undefined} style={paneStyle}>
        <div className="cxs-empty"><span className="eic"><PopOut size={19} /></span><span className="et">Running in a detached window</span>
          <span className="es">The session keeps running — output goes to the floating window. Close it or bring it back any time.</span>
          <button className="cx-btn cx-btn--sm" onClick={() => bringBack(s.id)}><PopIn size={13} />Bring back</button>
        </div>
      </div> : null;
      return <div key={s.id} id={`terminal-panel-${encodeURIComponent(s.id)}`} className={"term-body" + (compact ? " compact-terminal-pane" + (isActive ? " is-active" : "") : "") + (visible ? "" : " hidden")}
        data-compact-session={compact ? s.id : undefined} style={paneStyle} role="tabpanel" aria-label={s.title} aria-hidden={hidden || !visible}>
        {compact && hasSplit && <div className="compact-terminal-pane-header">
          <button className="compact-pane-title" onClick={() => focusSession(s.id)} aria-label={`Focus ${s.title} pane`}><TerminalIcon size={11} /><span>{s.title}</span></button>
          <button className="cx-ib" onClick={() => { setActiveTerm(wt.wtKey, s.id);saveArrangement({ ...arrangement, sessionIds: visibleIds, zoomed: !zoomed }); }} aria-label={zoomed ? "Restore terminal split" : `Maximize ${s.title} pane`} title={zoomed ? "Restore terminal split" : "Maximize pane"}>⤢</button>
        </div>}
        <TerminalSlot session={s} cwd={wt.path} hidden={hidden || !visible} />
        {compact && !s.running && <div className="compact-terminal-ended"><span>{s.title} ended</span><button className="cx-btn cx-btn--sm" disabled={s.restarting} onClick={() => void restartSession(s.id)}><Play size={10} />Restart</button></div>}
      </div>;
    })}
    {compact && hasSplit && !zoomed && <div className={"compact-terminal-divider" + (resizing ? " is-dragging" : "")} role="separator" aria-label="Resize terminal split"
      aria-orientation={arrangement.direction === "row" ? "vertical" : "horizontal"} aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(terminalRatio * 100)} tabIndex={0}
      onPointerDown={event => { event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);setResizing(true); }}
      onPointerMove={event => { if (!resizing || !splitRoot.current) return;const box = splitRoot.current.getBoundingClientRect();const value = arrangement.direction === "row" ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height;if (Number.isFinite(value)) saveArrangement({ ...arrangement, sessionIds: visibleIds, ratio: Math.max(.2, Math.min(.8, value)) }); }}
      onPointerUp={() => setResizing(false)} onPointerCancel={() => setResizing(false)} onLostPointerCapture={() => setResizing(false)}
      onKeyDown={event => { const keys = arrangement.direction === "row" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];if (![...keys, "Home", "End"].includes(event.key)) return;event.preventDefault();saveArrangement({ ...arrangement, sessionIds: visibleIds, ratio: event.key === "Home" ? .2 : event.key === "End" ? .8 : Math.max(.2, Math.min(.8, terminalRatio + (event.key === keys[0] ? -.05 : .05))) }); }} />}
    {!compact && active && !active.running && !detached.has(active.id) && <div className="cxs-fixbar cxs-endedbar">
      <span className="tx"><b>{active.title}</b> ended. Its output is kept above.</span>
      <button className="cx-btn cx-btn--sm cx-btn--fix" disabled={active.restarting} onClick={() => void restartSession(active.id)}><Play size={10} />Restart</button>
      <button className="cx-btn cx-btn--sm" onClick={() => closeSession(active.id)}>Close</button>
    </div>}
  </div>;
  return <div className={"cxs-pane" + (compact ? " compact-terminal-surface" : "")} ref={paneRoot}>
    <div className={"cxs-sessionbar" + (compact ? " compact-terminal-tabbar" : "")}>
      {compact?.leading && <div className="compact-terminal-leading">{compact.leading}</div>}
      <div className="cxs-sessionlist" aria-label="Terminal sessions" role={compact ? "tablist" : undefined}>
        {mine.map((s, index) => {
          const state = !s.running ? "Ended" : s.kind === "agent" && agentState(s) === "waiting" ? "Waiting" : "Running";
          const Icon = s.kind === "agent" ? Sparkle : TerminalIcon;
          return <div key={s.id} className={"cxs-sessionchip" + (active?.id === s.id ? " is-on" : "")}>
            <button className="cxs-sc" role={compact ? "tab" : undefined} aria-selected={compact ? active?.id === s.id : undefined} aria-pressed={compact ? undefined : active?.id === s.id}
              aria-controls={compact ? `terminal-panel-${encodeURIComponent(s.id)}` : undefined} tabIndex={compact && active?.id !== s.id ? -1 : 0}
              onClick={() => compact ? chooseSession(s.id) : setActiveTerm(wt.wtKey, s.id)} title={`${s.title} · ${state}`}
              onKeyDown={event => { if (!compact || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;event.preventDefault();const next = event.key === "Home" ? 0 : event.key === "End" ? mine.length - 1 : (index + (event.key === "ArrowRight" ? 1 : mine.length - 1)) % mine.length;chooseSession(mine[next].id, false);requestAnimationFrame(() => paneRoot.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus()); }}>
              <span className={"d " + (state === "Waiting" ? "wait" : state === "Running" ? "run" : "")} /><Icon size={11} /><span className="compact-terminal-tab-title">{s.title}</span><span className="cxs-sessionstate">{state}</span>
            </button>
            <button className="cx-ib cxs-sessionclose" aria-label={`Close ${s.title}`} title={`Close ${s.title}`} onClick={() => closeSession(s.id)}><X size={9} /></button>
          </div>;
        })}
      </div>
      <button ref={addRef} className="cx-ib cxs-sessionadd" aria-label="Add session" title="Add session" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => { setPickProfile(false);setAddOpen(v => !v);setActionsOpen(false); }}><Plus size={12} /></button>
      {addOpen && <AnchoredMenu anchor={addRef} onClose={() => setAddOpen(false)} width={214} label={pickProfile ? "Choose agent profile" : "Add session"}>
        {pickProfile ? launch.agents.map(profile => <button className="cx-pop__item" role="menuitem" key={profile.id} onClick={() => startAgent(profile)}><Sparkle size={12} />{profile.name || profile.command}</button>) : <>
          <button className="cx-pop__item" role="menuitem" onClick={() => launch.agents.length > 1 ? setPickProfile(true) : startAgent()}><Sparkle size={12} />Start agent{launch.agents.length > 1 && <Chevron size={10} />}</button>
          <button className="cx-pop__item" role="menuitem" onClick={() => compact ? newShell() : (setAddOpen(false), launch.startShell())}><TerminalIcon size={12} />Open terminal</button>
        </>}
      </AnchoredMenu>}
      {compact ? <>
        <button className="cx-ib compact-terminal-action" disabled={!active} onClick={() => splitTerminal("row")} aria-label="Split terminal side by side" title="Split terminal side by side">◫</button>
        <button className="cx-ib compact-terminal-action" onClick={() => hidden ? onTerminal?.() : onLogs?.()} aria-label={hidden ? "Show terminals" : "Show logs"} title={hidden ? "Show terminals" : "Show logs"}>{hidden ? <TerminalIcon size={13} /> : <LogsIcon size={13} />}</button>
        <button ref={actionsRef} className="cx-ib compact-terminal-action" onClick={() => { setActionsOpen(v => !v);setAddOpen(false); }} aria-label="Terminal actions" title="Terminal actions" aria-haspopup="menu" aria-expanded={actionsOpen}>⋯</button>
        {actionsOpen && <AnchoredMenu anchor={actionsRef} onClose={() => setActionsOpen(false)} width={238} label="Terminal actions">
          <button className="cx-pop__item" role="menuitem" disabled={!active} onClick={() => splitTerminal("column")}>Split terminal top and bottom</button>
          <button className="cx-pop__item" role="menuitem" disabled={!hasSplit} onClick={() => { saveArrangement({ ...arrangement, sessionIds: active ? [active.id] : [], zoomed: false });setActionsOpen(false); }}>Single pane</button>
          <button className="cx-pop__item" role="menuitem" disabled={!hasSplit} onClick={() => { toggleZoom();setActionsOpen(false); }}>{zoomed ? "Restore terminal split" : "Maximize active pane"}</button>
          <button className="cx-pop__item" role="menuitem" disabled={!hasSplit} onClick={() => { const other = visibleIds.find(id => id !== active?.id);if (other) focusSession(other);setActionsOpen(false); }}>Focus other pane</button>
          {compact.onFind && <button className="cx-pop__item" role="menuitem" disabled={!active} onClick={() => { if (active) compact.onFind?.(active.id);setActionsOpen(false); }}>Find in terminal</button>}
          <div className="compact-terminal-menu-divider" />
          <button className="cx-pop__item" role="menuitem" onClick={() => { onToggleLogs?.();setActionsOpen(false); }}>{logsAlongside ? "Hide alongside logs" : "Logs alongside"}</button>
          {active?.kind === "agent" && <button className="cx-pop__item" role="menuitem" onClick={() => { onEditContext();setActionsOpen(false); }}>Task context</button>}
          <button className="cx-pop__item" role="menuitem" disabled={!active || active.restarting} onClick={() => { if (active) void (detached.has(active.id) ? bringBack(active.id) : popOut(active.id));setActionsOpen(false); }}>{active && detached.has(active.id) ? "Bring back terminal" : "Pop out terminal"}</button>
          <button className="cx-pop__item" role="menuitem" disabled={!active || active.restarting} onClick={() => { if (active) void restartSession(active.id);setActionsOpen(false); }}>Restart session</button>
          <button className="cx-pop__item" role="menuitem" disabled={!active} onClick={closeActive}>Close session</button>
        </AnchoredMenu>}
      </> : active && !detached.has(active.id) && <button className="cx-btn cx-btn--sm cxs-sessionpop" onClick={() => void popOut(active.id)} title="Open in a separate window"><PopOut size={12} />Pop out</button>}
      {compact?.trailing && <div className="compact-terminal-trailing">{compact.trailing}</div>}
    </div>
    {!compact && active?.kind === "agent" && <button className="cxs-ctxbar" onClick={onEditContext} title="Edit the context this worktree's agents inherit">
      <span className="lb">Task context</span><span className={"ti" + (ctx.title.trim() ? "" : " is-empty")}>{ctx.title.trim() || "No task set — branch, ports and database are included"}</span>
      {ctx.links.length > 0 && <span className="lk">{ctx.links.length} links</span>}<Chevron size={11} />
    </button>}
    {renderBody ? renderBody(body) : body}
  </div>;
}

export { Spinner };
