import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStore, type LaneSession } from "../store";
import TerminalPane from "./TerminalPane";

interface Dock {
  element: HTMLDivElement;
  hidden: boolean;
}
interface TerminalDocks {
  attach: (id: string, dock: Dock) => () => void;
}
const Docks = createContext<TerminalDocks | null>(null);

/** The application owns renderers; routes only provide places to display them.
 * A portal's target stays identical for the lifetime of a session. Moving that
 * target DOM node between a slot and the hidden parking area does NOT replace
 * the React portal (changing the portal target would recreate xterm).
 * Only explicit close/restart or ownership transfer to a detached window
 * disposes a renderer. This is in-memory view continuity, not crash recovery.
 */
export function TerminalWorkspaceProvider({ children }: { children: ReactNode }) {
  const sessions = useStore(s => s.sessions);
  const tree = useStore(s => s.tree);
  const detached = useStore(s => s.detachedTerms);
  const [docks, setDocks] = useState<Record<string, Dock>>({});
  const parking = useRef<HTMLDivElement>(null);
  const attach = useCallback((id: string, dock: Dock) => {
    setDocks(previous => ({ ...previous, [id]: dock }));
    return () => setDocks(previous => {
      // A departing route cannot unregister a newer slot for the same session.
      if (previous[id] !== dock) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }, []);
  const [registry] = useState(() => ({ attach }));
  return <Docks.Provider value={registry}>
    {children}
    <div ref={parking} hidden aria-hidden="true" data-terminal-parking />
    {Object.values(sessions).flat().map(session => {
      const worktree = tree.flatMap(repo => repo.worktrees).find(wt => wt.wtKey === session.wtKey);
      return <PersistentTerminal key={session.id} session={session}
        cwd={worktree?.path ?? session.wtKey} dock={docks[session.id]}
        parking={parking} detached={detached.has(session.id)} />;
    })}
  </Docks.Provider>;
}

function PersistentTerminal({ session, cwd, dock, parking, detached }: {
  session: LaneSession;
  cwd: string;
  dock?: Dock;
  parking: React.RefObject<HTMLDivElement | null>;
  detached: boolean;
}) {
  const [container] = useState(() => {
    const element = document.createElement("div");
    element.className = "terminal-session-renderer";
    element.dataset.terminalSession = session.id;
    return element;
  });
  useLayoutEffect(() => {
    const destination = !detached && dock ? dock.element : parking.current;
    destination?.appendChild(container);
    return () => { container.remove(); };
  }, [container, dock?.element, detached, parking]);

  if (detached || session.restarting) return null;
  return createPortal(<TerminalPane key={session.gen} termId={session.id} cwd={cwd}
    command={session.command} readOnly={!session.running} hidden={!dock || dock.hidden}
    onSessionState={state => useStore.getState().updateTerminalSession(session.id, session.gen, state)}
    onSessionError={message => useStore.getState().failTerminalSession(session.id, session.gen, message)}
  />, container);
}

/** A view slot never creates or stops a process. Outside the shared app host,
 * retain the existing standalone WorkSurface behavior (component previews).
 */
export function TerminalSlot({ session, cwd, hidden }: { session: LaneSession; cwd: string; hidden: boolean }) {
  const registry = useContext(Docks);
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!registry || !slot.current) return;
    return registry.attach(session.id, { element: slot.current, hidden });
  }, [registry, session.id, hidden]);
  if (!registry) return <TerminalPane key={session.gen} termId={session.id} cwd={cwd}
    command={session.command} hidden={hidden} readOnly={!session.running}
    onSessionState={state => useStore.getState().updateTerminalSession(session.id, session.gen, state)}
    onSessionError={message => useStore.getState().failTerminalSession(session.id, session.gen, message)} />;
  return <div ref={slot} className="terminal-session-slot" />;
}
