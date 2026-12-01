// A live terminal pane: one xterm.js renderer bound to a backend PTY session.
//
// The PTY lives in Rust (keyed by `termId`); this component is the disposable
// view. On mount it opens/attaches the session, rehydrates scrollback, and
// streams bytes both ways. On unmount it disposes the widget but LEAVES the PTY
// running — switching worktrees or toggling the Agent/Shell tab keeps the shell
// (and any agent in it) alive; we rehydrate from the backend buffer on return.
import { useEffect, useRef, useState } from "react";
import { Terminal, type IBufferLine, type ILink } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { terminalRenderer } from "./terminalRenderer";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { SearchAddon } from "@xterm/addon-search";
import { errText, hasBackend, ipc, on, type TermCfg, type TerminalDataEvent, type TerminalSnapshot } from "../ipc";
import { useStore } from "../store";
import { bindTerminalImages } from "./terminalImages";

/** Open a URL in the user's browser (never in the app's own webview). */
async function openExternal(url: string) {
  if (!hasBackend()) {
    window.open(url, "_blank", "noopener");
    return;
  }
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}

// File paths as build tools and agents print them: `src/app/Foo.tsx:12:3`,
// `./x/y.ts`, `/abs/path.rs`. Requires a slash and an extension so ordinary
// prose ("2:30", "v1.2") isn't turned into a link. The optional :line:col tail
// is captured so it can be stripped before the path is resolved.
const FILE_RE = /(?:^|[\s"'`([<])((?:\.{0,2}\/)?(?:[\w.@~+-]+\/)+[\w.@+-]+\.\w{1,8})((?::\d+){0,2})/g;

/** base64 (raw PTY bytes) → Uint8Array for xterm.write */
function decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const FONT_FALLBACK = 'ui-monospace, "SF Mono", Menlo, monospace';
const FONT_DEFAULT = `"JetBrains Mono Variable", ${FONT_FALLBACK}`;
const FONT_SIZE_DEFAULT = 12;
const SCROLLBACK_DEFAULT = 2500;
const THEME = {
  background: "#15171b",
  foreground: "#d5d8df",
  cursor: "#76d6d1",
  cursorAccent: "#15171b",
  selectionBackground: "#3d6266",
  selectionInactiveBackground: "#303d46",
  // Keep the terminal's ANSI colors explicit. Supplying only black/brightBlack
  // lets renderer/platform defaults vary, which made colored CLI output appear
  // monochrome after the lane theme was introduced.
  black: "#1b1c22",
  red: "#ef8c7e",
  green: "#92cda4",
  yellow: "#e8c486",
  blue: "#94b5ef",
  magenta: "#c2a0df",
  cyan: "#79cdd0",
  white: "#dfe1e6",
  brightBlack: "#78808e",
  brightRed: "#ff8f91",
  brightGreen: "#a6e3a1",
  brightYellow: "#ffd580",
  brightBlue: "#9cc3ff",
  brightMagenta: "#e0b7ff",
  brightCyan: "#8ae7eb",
  brightWhite: "#ffffff",
};

/* Embedded-shell settings, fetched once per webview and shared by every pane.

   Applied to a LIVE terminal rather than being a constructor argument: making
   the pane wait for an async settings read would either delay every terminal
   behind an IPC round-trip, or remount (and so tear down) live sessions
   whenever settings changed. xterm takes all of these at runtime. */
let termCfgPromise: Promise<TermCfg | null> | null = null;
let lastTermCfg: TermCfg | null = null;
let termCfgRevision = 0;
const termCfgListeners = new Set<() => void>();
const APPEARANCE_EVENT = "canopod:terminal-appearance";
const appearanceOrigin = Math.random().toString(36).slice(2);
let appearanceListener: Promise<unknown> | null = null;
function refreshTermCfg() {
  termCfgRevision++;
  termCfgPromise = null;
  for (const refresh of termCfgListeners) refresh();
}
function listenForAppearanceChanges() {
  if (appearanceListener) return;
  // One subscription per webview, so a Settings save also refreshes detached
  // terminals. Ignore our own broadcast; its local refresh already happened.
  appearanceListener = import("@tauri-apps/api/event").then(({ listen }) =>
    listen<{ origin: string }>(APPEARANCE_EVENT, event => {
      if (event.payload?.origin !== appearanceOrigin) refreshTermCfg();
    }),
  ).catch(() => { appearanceListener = null; });
}
function loadTermCfg(): Promise<TermCfg | null> {
  if (!termCfgPromise) {
    const revision = termCfgRevision;
    termCfgPromise = ipc
      .getSettings()
      .then((s) => {
        const config = s.embeddedTerminal ?? null;
        if (revision === termCfgRevision) lastTermCfg = config;
        return config;
      })
      .catch(() => lastTermCfg);
  }
  return termCfgPromise;
}
/** Refresh visual options on mounted panes after save; the PTYs stay attached. */
export function invalidateTermCfg() {
  refreshTermCfg();
  if (hasBackend()) void import("@tauri-apps/api/event")
    .then(({ emit }) => emit(APPEARANCE_EVENT, { origin: appearanceOrigin })).catch(() => {});
}

/** Explicit settings win; clearing a field restores its built-in default. */
function applyTermCfg(term: Terminal, cfg: TermCfg | null) {
  term.options.fontFamily = cfg?.fontFamily.trim() || FONT_DEFAULT;
  term.options.fontSize = cfg && cfg.fontSize > 0 ? cfg.fontSize : FONT_SIZE_DEFAULT;
  term.options.scrollback = cfg && cfg.scrollback > 0 ? cfg.scrollback : SCROLLBACK_DEFAULT;
  term.options.cursorStyle = cfg && ["block", "underline", "bar"].includes(cfg.cursor) ? cfg.cursor as "block" | "underline" | "bar" : "bar";
  term.options.cursorBlink = cfg?.cursorBlink ?? true;
}

export interface TerminalSessionState {
  generation: number;
  running: boolean;
}

const SEARCH_EVENT = "canopod:find-terminal";
/** Scoped to this webview's visible owner; it never activates another session. */
export function requestTerminalSearch(id: string) {
  window.dispatchEvent(new CustomEvent(SEARCH_EVENT, { detail: { id } }));
}
const SEARCH_OPTIONS = {
  regex: false,
  caseSensitive: false,
  decorations: {
    matchBackground: "#354349", activeMatchBackground: "#5c7259",
    matchOverviewRuler: "#76d6d1", activeMatchColorOverviewRuler: "#e8c486",
  },
};

export default function TerminalPane({
  termId,
  cwd,
  hidden,
  command,
  readOnly,
  attachOnly,
  expectedGeneration,
  onSessionState,
  onSessionError,
}: {
  termId: string;
  cwd: string;
  hidden?: boolean;
  /** run this command instead of an interactive shell; the session ends (fires
      terminal:exit) when it exits — used to track agent lifecycle */
  command?: string;
  /** Show a finished session's retained output without opening a PTY. Opening
      one here would re-run `command`, which is exactly what the user didn't
      ask for; input is swallowed since there's nothing to write to. */
  readOnly?: boolean;
  /** A secondary view must never launch a process if the session has ended. */
  attachOnly?: boolean;
  /** A delayed detached view must not acquire a replacement process. */
  expectedGeneration?: number;
  onSessionState?: (state: TerminalSessionState) => void;
  onSessionError?: (message: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const rendererRef = useRef<ReturnType<typeof terminalRenderer> | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<{ resultIndex: number; resultCount: number } | null>(null);
  const visibleRef = useRef(!hidden);
  const readOnlyRef = useRef(!!readOnly);
  const sessionStateRef = useRef(onSessionState);
  const sessionErrorRef = useRef(onSessionError);
  const sessionRunningRef = useRef(false);
  const fitVisibleRef = useRef<(() => void) | null>(null);
  visibleRef.current = !hidden;
  readOnlyRef.current = !!readOnly;
  sessionStateRef.current = onSessionState;
  sessionErrorRef.current = onSessionError;
  const imageInputActive = useRef(false);
  imageInputActive.current = !hidden && !readOnly && sessionRunningRef.current;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !hasBackend() || readOnly) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const input = bindTerminalImages(host, {
      active: () => imageInputActive.current,
      save: (data) => ipc.terminalStoreImage(termId, data),
      paste: (text) => { termRef.current?.paste(text); termRef.current?.focus(); },
      error: (message) => useStore.getState().showToast(message),
    });
    // Tauri's native file-drop intercepts OS drags before DOM drop events.
    void Promise.all([import("@tauri-apps/api/webview"), import("@tauri-apps/api/window")]).then(async ([webview, windowApi]) => {
      if (disposed) return;
      const stop = await webview.getCurrentWebview().onDragDropEvent(async ({ payload }) => {
        if (payload.type !== "drop" || disposed || !imageInputActive.current) return;
        try {
          const scale = await windowApi.getCurrentWindow().scaleFactor();
          if (disposed || !imageInputActive.current) return;
          const rect = host.getBoundingClientRect();
          const x = payload.position.x / scale, y = payload.position.y / scale;
          if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) input.dropPaths(payload.paths);
        } catch (error) { if (!disposed) useStore.getState().showToast(`Image drop failed: ${errText(error)}`); }
      });
      if (disposed) stop(); else unlisten = stop;
    }).catch((error) => { if (!disposed) useStore.getState().showToast(`Image drop unavailable: ${errText(error)}`); });
    return () => { disposed = true; input.dispose(); unlisten?.(); };
  }, [termId, readOnly]);


  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    if (!hasBackend()) {
      host.innerHTML =
        '<div style="padding:14px;font:12.5px var(--mono);color:var(--faint)">Terminal runs in the Canopod desktop app.</div>';
      return;
    }
    listenForAppearanceChanges();

    const term = new Terminal({
      // Select the bundled/custom family only once it is ready. That public
      // option change also refreshes xterm's initially cached fallback metrics.
      fontFamily: FONT_FALLBACK,
      fontSize: FONT_SIZE_DEFAULT,
      lineHeight: 1.45,
      cursorBlink: true,
      cursorStyle: "bar",
      cursorInactiveStyle: "outline",
      theme: THEME,
      allowProposedApi: true,
      scrollback: SCROLLBACK_DEFAULT,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    termRef.current = term;
    fitRef.current = fit;

    let alive = true;
    const search = new SearchAddon();
    term.loadAddon(search);
    searchRef.current = search;
    const searchListener = search.onDidChangeResults(result => { if (alive) setSearchResults(result); });
    let appearanceReady = false;
    let appearanceRevision = 0;
    let bellEnabled = false;
    let bellTimer: number | undefined;
    const refreshAppearance = async () => {
      const revision = ++appearanceRevision;
      const cfg = await loadTermCfg();
      if (!alive || revision !== appearanceRevision) return;
      appearanceReady = false;
      const family = cfg?.fontFamily.trim() || FONT_DEFAULT;
      const size = cfg && cfg.fontSize > 0 ? cfg.fontSize : FONT_SIZE_DEFAULT;
      try {
        // Local bundled fonts load offline; unavailable custom fonts naturally
        // fall back to their CSS stack. No PTY startup waits for this request.
        await document.fonts?.load(`${size}px ${family}`);
      } catch { /* The CSS fallback remains usable if loading fails. */ }
      if (!alive || revision !== appearanceRevision) return;
      applyTermCfg(term, cfg);
      bellEnabled = cfg?.bell ?? false;
      if (!bellEnabled) {
        window.clearTimeout(bellTimer);
        host.classList.remove("is-bell");
      }
      appearanceReady = true;
      fitVisibleRef.current?.();
    };
    termCfgListeners.add(refreshAppearance);
    void refreshAppearance();
    // Install once so a live settings save can enable AND disable the flash.
    const bellListener = term.onBell(() => {
      if (!bellEnabled) return;
      host.classList.add("is-bell");
      window.clearTimeout(bellTimer);
      bellTimer = window.setTimeout(() => host.classList.remove("is-bell"), 160);
    });

    // http(s) links → the user's browser, never this webview.
    term.loadAddon(
      // failures surface as a toast, not by writing into the buffer — that
      // would read as output from the process and pollute copied scrollback
      new WebLinksAddon((event, uri) => {
        event?.preventDefault();
        openExternal(uri).catch((e) => useStore.getState().showToast(`Couldn't open link — ${errText(e)}`));
      }),
    );

    // File paths → the configured editor. The backend resolves them against the
    // worktree root and refuses anything that escapes it, so a path printed by
    // some arbitrary process can't be used to open a file elsewhere on disk.
    const fileLinks = term.registerLinkProvider({
      provideLinks(y, cb) {
        const line: IBufferLine | undefined = term.buffer.active.getLine(y - 1);
        if (!line) return cb(undefined);
        const text = line.translateToString(true);
        const links: ILink[] = [];
        for (const m of text.matchAll(FILE_RE)) {
          const path = m[1];
          // m.index points at the leading delimiter (if any), not the path
          const start = (m.index ?? 0) + m[0].length - path.length - m[2].length;
          links.push({
            // xterm columns are 1-based and ranges are inclusive
            range: { start: { x: start + 1, y }, end: { x: start + path.length + m[2].length, y } },
            text: path + m[2],
            activate: (event) => {
              event?.preventDefault();
              // the :line:col tail is dropped — the editor command takes a path
              ipc.openFileInEditor(cwd, path).catch((e) => {
                useStore.getState().showToast(`Couldn't open ${path} — ${errText(e)}`);
              });
            },
          });
        }
        cb(links.length ? links : undefined);
      },
    });

    rendererRef.current = terminalRenderer(term);

    let disposed = false;
    let unlistenData: (() => void) | undefined;
    let unlistenExit: (() => void) | undefined;
    let hydrated = false;
    let generation: number | undefined;
    let running = false;
    let exitReported = false;
    const pendingExits = new Set<number>();
    // xterm re-answers query escape sequences (Device Attributes, cursor-position
    // reports) it finds while replaying scrollback; those replies must NOT reach
    // the PTY or the shell prompt echoes them as junk ("1;2c22;3R…"). Suppressed
    // only while the snapshot write is parsing.
    let suppressOut = false;
    const pending: TerminalDataEvent[] = [];
    const writeChunk = (b64: string) => term.write(decode(b64));
    // cumulative byte cursor of the last chunk we applied. The backend stops
    // emitting while every window is hidden (the PTY keeps running and its
    // scrollback keeps advancing) — a seq gap on the next event, or a stale
    // cursor on window focus, means "resync from the snapshot".
    let lastSeq = 0;
    /** decoded byte length of a base64 chunk, without decoding it */
    const b64len = (s: string) => (s.length / 4) * 3 - (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0);
    const publishState = (nextRunning: boolean) => {
      if (generation === undefined) return;
      running = nextRunning;
      sessionRunningRef.current = running;
      imageInputActive.current = visibleRef.current && !readOnlyRef.current && running;
      sessionStateRef.current?.({ generation, running });
    };
    const reportExit = () => {
      publishState(false);
      if (!exitReported) {
        exitReported = true;
        term.write("\r\n\x1b[38;5;244m[process exited]\x1b[0m\r\n");
      }
    };
    const replay = (snap: TerminalSnapshot, reset: boolean) => {
      if (reset) term.reset();
      if (snap.buffer) {
        suppressOut = true;
        term.write(decode(snap.buffer), () => { suppressOut = false; });
      }
      lastSeq = snap.seq;
    };
    let resyncing: Promise<void> | undefined;
    const resync = (): Promise<void> | undefined => {
      if (!hydrated || disposed) return;
      if (resyncing) return resyncing;
      resyncing = (async () => {
        try {
          const snap = await ipc.terminalGetBuffer(termId);
          if (disposed || !snap || snap.generation !== generation) return;
          // A snapshot older than an already applied chunk must never rewind.
          if (snap.seq > lastSeq) replay(snap, true);
          for (const event of pending.splice(0)) {
            if (event.generation !== generation || event.seq <= lastSeq) continue;
            if (event.seq - b64len(event.data) !== lastSeq) continue;
            writeChunk(event.data);
            lastSeq = event.seq;
          }
          if (!snap.running || pendingExits.has(snap.generation)) reportExit();
        } catch {
          /* the next chunk's gap check retries */
        } finally {
          resyncing = undefined;
        }
      })();
      return resyncing;
    };

    // fit only when the host is actually laid out — fitting a zero-size or
    // display:none element leaves xterm's renderer without dimensions and throws
    // asynchronously on the next write.
    const safeFit = () => {
      if (disposed || !appearanceReady || !visibleRef.current || !host.clientWidth || !host.clientHeight) return;
      try {
        fit.fit();
        if (running && !readOnlyRef.current) ipc.terminalResize(termId, term.cols, term.rows).catch(() => {});
      } catch {
        /* ignore */
      }
    };
    fitVisibleRef.current = safeFit;
    const initialFit = requestAnimationFrame(safeFit);

    // keystrokes (and terminal reports) → PTY. The PTY echoes; no local echo.
    const onDataDisp = term.onData((data) => {
      if (disposed || suppressOut || readOnlyRef.current || !running) return;
      ipc.terminalWrite(termId, data).catch(() => {});
    });

    // Register listeners BEFORE opening so no output is missed, then rehydrate
    // against the snapshot cursor: replay the snapshot, then apply only queued
    // live events past its seq — no double-render, no gap.
    (async () => {
      // if the effect is torn down before a listen() resolves (StrictMode),
      // cleanup can't see the unlisten yet — unregister it right here instead,
      // or the handler leaks and keeps appending after unmount.
      const u1 = await on.terminalData((e) => {
        if (disposed || e.id !== termId) return;
        if (!hydrated || resyncing) {
          pending.push(e);
        } else if (e.generation !== generation || e.seq <= lastSeq) {
          return;
        } else if (e.seq - b64len(e.data) !== lastSeq) {
          // missed chunks (emits were skipped while hidden) — full resync
          pending.push(e);
          void resync();
        } else {
          writeChunk(e.data);
          lastSeq = e.seq;
        }
      });
      if (disposed) return u1();
      unlistenData = u1;
      const u2 = await on.terminalExit((e) => {
        if (disposed || e.id !== termId) return;
        if (!hydrated) pendingExits.add(e.generation);
        else if (e.generation === generation) reportExit();
      });
      if (disposed) return u2();
      unlistenExit = u2;

      try {
        // read-only replays a finished session's retained buffer; opening would
        // spawn a process the user didn't ask to restart
        if (!attachOnly && !readOnlyRef.current) await ipc.terminalOpen(termId, cwd, term.cols, term.rows, command);
        if (disposed) return;
        const snap = await ipc.terminalGetBuffer(termId);
        if (disposed) return;
        if (!snap) {
          hydrated = true;
          term.write("\r\n\x1b[38;5;244m[session no longer available]\x1b[0m\r\n");
          sessionErrorRef.current?.("Session no longer available");
          return;
        }
        if (expectedGeneration !== undefined && snap.generation !== expectedGeneration) {
          hydrated = true;
          term.write("\r\n\x1b[38;5;244m[this execution is no longer available]\x1b[0m\r\n");
          sessionErrorRef.current?.("This execution is no longer available");
          return;
        }
        generation = snap.generation;
        replay(snap, false);
        for (const p of pending)
          if (p.generation === generation && p.seq > lastSeq) {
            writeChunk(p.data);
            lastSeq = p.seq;
          }
        pending.length = 0;
        hydrated = true;
        if (!snap.running || pendingExits.has(generation)) reportExit();
        else publishState(true);
        safeFit();
      } catch (err) {
        if (!disposed) {
          const message = errText(err);
          term.write(`\r\n\x1b[31mterminal error: ${message}\x1b[0m\r\n`);
          sessionErrorRef.current?.(message);
        }
      }
    })();

    // window back on screen → catch up on output emitted-nothing while hidden
    const onVisible = () => {
      if (!document.hidden) void resync();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    // keep the PTY sized to the widget
    const ro = new ResizeObserver(safeFit);
    ro.observe(host);

    return () => {
      disposed = true;
      alive = false;
      termCfgListeners.delete(refreshAppearance);
      bellListener.dispose();
      searchListener.dispose();
      searchRef.current = null;
      sessionRunningRef.current = false;
      imageInputActive.current = false;
      cancelAnimationFrame(initialFit);
      fitVisibleRef.current = null;
      window.clearTimeout(bellTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      unlistenData?.();
      unlistenExit?.();
      fileLinks.dispose();
      onDataDisp.dispose();
      ro.disconnect();
      rendererRef.current?.hide();
      rendererRef.current = null;
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termId, cwd, command, attachOnly, expectedGeneration]);

  // re-fit when the pane becomes visible (tab toggle) or the lane resizes
  useEffect(() => {
    const renderer = rendererRef.current;
    if (hidden) { renderer?.hide(); return; }
    renderer?.show();
    const id = requestAnimationFrame(() => fitVisibleRef.current?.());
    return () => { cancelAnimationFrame(id); renderer?.hide(); };
  }, [hidden, termId, cwd, command, attachOnly, expectedGeneration]);

  useEffect(() => {
    const requested = (event: Event) => {
      if ((event as CustomEvent<{ id: string }>).detail?.id !== termId || !visibleRef.current || !searchRef.current) return;
      setSearchOpen(true);
      requestAnimationFrame(() => {
        if (visibleRef.current) { searchInputRef.current?.focus(); searchInputRef.current?.select(); }
      });
    };
    window.addEventListener(SEARCH_EVENT, requested);
    return () => window.removeEventListener(SEARCH_EVENT, requested);
  }, [termId]);

  const find = (previous = false, incremental = false) => {
    const search = searchRef.current;
    if (!search || !visibleRef.current) return;
    if (!searchTerm) { search.clearDecorations(); setSearchResults(null); return; }
    const found = previous ? search.findPrevious(searchTerm, SEARCH_OPTIONS)
      : search.findNext(searchTerm, { ...SEARCH_OPTIONS, incremental });
    if (!found) setSearchResults({ resultIndex: -1, resultCount: 0 });
  };
  useEffect(() => { if (searchOpen) find(false, true); }, [searchTerm, searchOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeSearch = () => {
    setSearchOpen(false);
    searchRef.current?.clearDecorations();
    if (visibleRef.current) termRef.current?.focus();
  };
  const resultLabel = !searchTerm ? "" : !searchResults ? "Searching…" : !searchResults.resultCount ? "No matches"
    : searchResults.resultIndex < 0 ? `${searchResults.resultCount}+ matches` : `${searchResults.resultIndex + 1} of ${searchResults.resultCount}`;
  return <div className="terminal-pane" style={{ position: "relative", width: "100%", height: "100%", minHeight: 0 }}>
    <div ref={hostRef} className="xterm-host" />
    {searchOpen && <form role="search" aria-label="Search terminal output" className="terminal-search"
      style={{ position: "absolute", top: 8, right: 8, zIndex: 5, display: "flex", alignItems: "center", gap: 4, maxWidth: "calc(100% - 16px)", padding: 5, background: "#23262d", color: "#d5d8df", border: "1px solid #3d434e", borderRadius: 6, boxShadow: "0 4px 16px #0006", fontSize: 12 }}
      onSubmit={event => { event.preventDefault(); find(); }} onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeSearch(); }
        if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); find(event.shiftKey); }
      }}>
      <input ref={searchInputRef} className="terminal-search-input" aria-label="Find in terminal" placeholder="Find in terminal" value={searchTerm}
        style={{ minWidth: 0, width: 150, padding: "4px 6px", color: "inherit", background: "#15171b", border: "1px solid #3d434e", borderRadius: 3 }}
        onChange={event => { setSearchResults(null); setSearchTerm(event.target.value); }} />
      <span role="status" className="terminal-search-status" style={{ fontSize: 10, whiteSpace: "nowrap" }}>{resultLabel}</span>
      <button type="button" className="terminal-search-button ib" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={!searchTerm} onClick={() => find(true)}>↑</button>
      <button type="button" className="terminal-search-button ib" aria-label="Next match" title="Next match (Enter)" disabled={!searchTerm} onClick={() => find()}>↓</button>
      <button type="button" className="terminal-search-button ib" aria-label="Close terminal search" title="Close search (Esc)" onClick={closeSearch}>×</button>
    </form>}
  </div>;
}
