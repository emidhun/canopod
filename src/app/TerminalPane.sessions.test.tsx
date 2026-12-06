import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TerminalPane, { invalidateTermCfg, requestTerminalSearch } from "./TerminalPane";
import { ipc, on, type TermCfg, type TerminalDataEvent, type TerminalExitEvent, type TerminalSnapshot } from "../ipc";

const fake = vi.hoisted(() => ({
  terminals: [] as { writes: (string | Uint8Array)[]; dispose: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn>; input: (data: string) => void; bell: () => void; options: Record<string, unknown> }[],
  fits: [] as ReturnType<typeof vi.fn>[],
  gpu: [] as { dispose: ReturnType<typeof vi.fn> }[],
  observers: [] as (() => void)[],
  searches: [] as { findNext: ReturnType<typeof vi.fn>; findPrevious: ReturnType<typeof vi.fn>; clearDecorations: ReturnType<typeof vi.fn>; results: (result: { resultIndex: number; resultCount: number }) => void }[],
  emit: vi.fn(),
  appearance: null as null | ((event: { payload: { origin: string } }) => void),
}));
vi.mock("@xterm/xterm", () => ({ Terminal: class {
  writes: (string | Uint8Array)[] = [];
  dispose = vi.fn();
  focus = vi.fn();
  input = (_: string) => {};
  bell = () => {};
  cols = 80; rows = 24;
  buffer = { active: { getLine: () => undefined } };
  constructor(public options: Record<string, unknown>) { fake.terminals.push(this); }
  open() {} loadAddon() {} reset() {} paste() {}
  registerLinkProvider() { return { dispose() {} }; }
  onBell(cb: () => void) { this.bell = cb; return { dispose() {} }; }
  onData(cb: (data: string) => void) { this.input = cb; return { dispose() {} }; }
  write(data: string | Uint8Array, done?: () => void) { this.writes.push(data); done?.(); }
} }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit = vi.fn(); constructor() { fake.fits.push(this.fit); } } }));
vi.mock("@xterm/addon-webgl", () => ({ WebglAddon: class {
  dispose = vi.fn();
  constructor() { fake.gpu.push(this); }
  onContextLoss() {}
} }));
vi.mock("@xterm/addon-web-links", () => ({ WebLinksAddon: class {} }));
vi.mock("@xterm/addon-search", () => ({ SearchAddon: class {
  findNext = vi.fn(() => true);
  findPrevious = vi.fn(() => true);
  clearDecorations = vi.fn();
  results = (_result: { resultIndex: number; resultCount: number }) => {};
  constructor() { fake.searches.push(this); }
  onDidChangeResults(callback: typeof this.results) { this.results = callback; return { dispose() {} }; }
} }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ scaleFactor: async () => 1 }) }));
vi.mock("@tauri-apps/api/event", () => ({
  emit: fake.emit,
  listen: vi.fn(async (_event: string, callback: NonNullable<typeof fake.appearance>) => { fake.appearance = callback; return () => {}; }),
}));
vi.mock("../store", () => ({ useStore: { getState: () => ({ showToast: vi.fn() }) } }));

let dataListeners: Set<(event: TerminalDataEvent) => void>;
let exitListeners: Set<(event: TerminalExitEvent) => void>;
const snap = (patch: Partial<TerminalSnapshot> = {}): TerminalSnapshot => ({ buffer: "", seq: 0, generation: 7, running: true, ...patch });
const emitData = (event: TerminalDataEvent) => act(() => dataListeners.forEach(cb => cb(event)));
const emitExit = (generation: number) => act(() => exitListeners.forEach(cb => cb({ id: "session", generation })));
const termConfig = (patch: Partial<TermCfg> = {}): TermCfg => ({ program: "", args: "", fontFamily: "", fontSize: 0, scrollback: 0, cursor: "", cursorBlink: true, bell: false, cwdWorktree: true, inheritEnv: true, ...patch });
const settings = (embeddedTerminal: TermCfg) => ({ embeddedTerminal }) as Awaited<ReturnType<typeof ipc.getSettings>>;
const fontsDescriptor = Object.getOwnPropertyDescriptor(document, "fonts");
let fontLoad: ReturnType<typeof vi.fn>;
afterEach(() => {
  if (fontsDescriptor) Object.defineProperty(document, "fonts", fontsDescriptor);
  else Reflect.deleteProperty(document, "fonts");
});

beforeEach(async () => {
  fake.terminals.length = 0; fake.gpu.length = 0; fake.fits.length = 0; fake.observers.length = 0; fake.searches.length = 0;
  fake.emit.mockClear();
  dataListeners = new Set(); exitListeners = new Set();
  fontLoad = vi.fn().mockResolvedValue([]);
  Object.defineProperty(document, "fonts", { configurable: true, value: { load: fontLoad } });
  vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { fake.observers.push(cb); } observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(500);
  const bridge = await import("../ipc");
  vi.spyOn(bridge, "hasBackend").mockReturnValue(true);
  vi.spyOn(ipc, "getSettings").mockResolvedValue({} as Awaited<ReturnType<typeof ipc.getSettings>>);
  vi.spyOn(ipc, "terminalOpen").mockResolvedValue();
  vi.spyOn(ipc, "terminalWrite").mockResolvedValue();
  vi.spyOn(ipc, "terminalResize").mockResolvedValue();
  vi.spyOn(ipc, "terminalGetBuffer").mockResolvedValue(snap());
  vi.spyOn(on, "terminalData").mockImplementation(async cb => { dataListeners.add(cb); return () => { dataListeners.delete(cb); }; });
  vi.spyOn(on, "terminalExit").mockImplementation(async cb => { exitListeners.add(cb); return () => { exitListeners.delete(cb); }; });
  invalidateTermCfg();
});

it("loads the bundled font before fitting, without delaying the PTY or changing its scrollback default", async () => {
  let loaded!: () => void;
  fontLoad.mockReturnValue(new Promise<void>(resolve => { loaded = resolve; }));
  const state = vi.fn();
  render(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  await waitFor(() => expect(state).toHaveBeenCalledWith({ generation: 7, running: true }));
  expect(fontLoad).toHaveBeenCalledWith(expect.stringContaining('12px "JetBrains Mono Variable"'));
  act(() => fake.observers.forEach(cb => cb()));
  expect(fake.fits[0]).not.toHaveBeenCalled();
  expect(ipc.terminalResize).not.toHaveBeenCalled();
  await act(async () => loaded());
  await waitFor(() => expect(fake.fits[0]).toHaveBeenCalled());
  expect(fake.terminals[0].options).toMatchObject({ fontSize: 12, lineHeight: 1.45, cursorStyle: "bar", scrollback: 2500, theme: { background: "#15171b" } });
  expect(fake.terminals[0].options.fontFamily).toMatch(/^"JetBrains Mono Variable"/);
  expect(ipc.terminalOpen).toHaveBeenCalledTimes(1);
});

it("preserves explicit settings and applies saved changes to the same hidden renderer, including bell off and cleared defaults", async () => {
  vi.mocked(ipc.getSettings).mockResolvedValue(settings(termConfig({ fontFamily: '"Custom Mono"', fontSize: 17, scrollback: 8000, cursor: "block", cursorBlink: false, bell: true })));
  const state = vi.fn();
  const view = render(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  await waitFor(() => expect(fake.terminals[0].options.fontSize).toBe(17));
  const term = fake.terminals[0];
  expect(term.options).toMatchObject({ fontFamily: '"Custom Mono"', cursorStyle: "block", cursorBlink: false, scrollback: 8000 });
  const host = view.container.querySelector(".xterm-host")!;
  act(() => term.bell());
  expect(host).toHaveClass("is-bell");
  view.rerender(<TerminalPane termId="session" cwd="/repo" hidden onSessionState={state} />);
  vi.mocked(ipc.terminalResize).mockClear();
  fake.fits[0].mockClear();
  vi.mocked(ipc.getSettings).mockResolvedValue(settings(termConfig()));
  act(() => invalidateTermCfg());
  await waitFor(() => expect(term.options.fontSize).toBe(12));
  expect(term.options).toMatchObject({ cursorStyle: "bar", cursorBlink: true, scrollback: 2500 });
  expect(term.options.fontFamily).toMatch(/^"JetBrains Mono Variable"/);
  expect(host).not.toHaveClass("is-bell");
  act(() => term.bell());
  expect(host).not.toHaveClass("is-bell");
  expect(fake.fits[0]).not.toHaveBeenCalled();
  expect(ipc.terminalResize).not.toHaveBeenCalled();
  expect(fake.terminals).toHaveLength(1);
  expect(term.dispose).not.toHaveBeenCalled();
  expect(ipc.terminalOpen).toHaveBeenCalledTimes(1);
  view.rerender(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  act(() => fake.observers.forEach(cb => cb()));
  expect(ipc.terminalResize).toHaveBeenCalled();
});

it("does not let a slow older font request overwrite a newer saved configuration", async () => {
  let loaded!: () => void;
  fontLoad.mockImplementation((font: string) => font.includes("Slow Mono") ? new Promise<void>(resolve => { loaded = resolve; }) : Promise.resolve([]));
  vi.mocked(ipc.getSettings).mockResolvedValue(settings(termConfig({ fontFamily: '"Slow Mono"', fontSize: 18 })));
  render(<TerminalPane termId="session" cwd="/repo" />);
  await waitFor(() => expect(fontLoad).toHaveBeenCalledWith('18px "Slow Mono"'));
  vi.mocked(ipc.getSettings).mockResolvedValue(settings(termConfig({ fontFamily: '"New Mono"', fontSize: 14, cursor: "underline", scrollback: 9000 })));
  act(() => invalidateTermCfg());
  await waitFor(() => expect(fake.terminals[0].options.fontFamily).toBe('"New Mono"'));
  await act(async () => loaded());
  expect(fake.terminals[0].options).toMatchObject({ fontFamily: '"New Mono"', fontSize: 14, cursorStyle: "underline", scrollback: 9000 });
  expect(fake.terminals).toHaveLength(1);
});

it("refreshes appearance from another native window without rebroadcasting or remounting", async () => {
  render(<TerminalPane termId="session" cwd="/repo" />);
  await waitFor(() => expect(fake.terminals[0].options.fontFamily).toMatch(/^"JetBrains Mono Variable"/));
  await waitFor(() => expect(fake.appearance).not.toBeNull());
  fake.emit.mockClear();
  vi.mocked(ipc.getSettings).mockResolvedValue(settings(termConfig({ fontSize: 19, cursor: "underline" })));
  act(() => fake.appearance!({ payload: { origin: "other-window" } }));
  await waitFor(() => expect(fake.terminals[0].options.fontSize).toBe(19));
  expect(fake.terminals[0].options.cursorStyle).toBe("underline");
  expect(fake.emit).not.toHaveBeenCalled();
  expect(fake.terminals).toHaveLength(1);
  expect(ipc.terminalOpen).toHaveBeenCalledTimes(1);
});

it("finds literal output in the requested visible owner, navigates matches and restores focus without sending shell input", async () => {
  render(<><TerminalPane termId="session" cwd="/repo" /><TerminalPane termId="other" cwd="/other" hidden /></>);
  await waitFor(() => expect(ipc.terminalOpen).toHaveBeenCalledTimes(2));
  act(() => requestTerminalSearch("other"));
  expect(screen.queryByRole("search")).not.toBeInTheDocument();
  act(() => requestTerminalSearch("session"));
  const input = screen.getByRole("textbox", { name: "Find in terminal" });
  await waitFor(() => expect(input).toHaveFocus());
  fireEvent.change(input, { target: { value: "needle[" } });
  expect(fake.searches[0].findNext).toHaveBeenLastCalledWith("needle[", expect.objectContaining({ regex: false, incremental: true }));
  expect(fake.searches[1].findNext).not.toHaveBeenCalled();
  act(() => fake.searches[0].results({ resultIndex: 0, resultCount: 2 }));
  expect(screen.getByRole("status")).toHaveTextContent("1 of 2");
  fireEvent.click(screen.getByRole("button", { name: "Next match" }));
  expect(fake.searches[0].findNext).toHaveBeenLastCalledWith("needle[", expect.objectContaining({ incremental: false }));
  fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(fake.searches[0].findPrevious).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("search")).not.toBeInTheDocument();
  expect(fake.terminals[0].focus).toHaveBeenCalledOnce();
  expect(ipc.terminalWrite).not.toHaveBeenCalled();
  expect(ipc.terminalOpen).toHaveBeenCalledTimes(2);
  expect(fake.terminals).toHaveLength(2);
  expect(fake.terminals[0].dispose).not.toHaveBeenCalled();
});

it("reports no matches, clears search highlights and leaves unassigned Ctrl+F untouched", async () => {
  const view = render(<TerminalPane termId="session" cwd="/repo" />);
  await waitFor(() => expect(ipc.terminalOpen).toHaveBeenCalled());
  expect(fireEvent.keyDown(view.container.querySelector(".xterm-host")!, { key: "f", ctrlKey: true })).toBe(true);
  expect(screen.queryByRole("search")).not.toBeInTheDocument();
  act(() => requestTerminalSearch("session"));
  fake.searches[0].findNext.mockReturnValue(false);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "missing" } });
  expect(screen.getByRole("status")).toHaveTextContent("No matches");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(fake.searches[0].clearDecorations).toHaveBeenCalled();
});

it("preserves one renderer and raw input/output when hidden or made read-only", async () => {
  const state = vi.fn();
  const view = render(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  await waitFor(() => expect(state).toHaveBeenCalledWith({ generation: 7, running: true }));
  const term = fake.terminals[0];
  const raw = new Uint8Array([255, 27, 91, 48, 109]);
  emitData({ id: "session", generation: 7, seq: raw.length, data: btoa(String.fromCharCode(...raw)) });
  expect(term.writes).toContainEqual(raw);
  const paste = "\x1b[200~first\nsecond\x1b[201~";
  term.input(paste);
  expect(ipc.terminalWrite).toHaveBeenCalledWith("session", paste);
  view.rerender(<TerminalPane termId="session" cwd="/repo" hidden readOnly onSessionState={state} />);
  term.input("must not write");
  expect(ipc.terminalWrite).toHaveBeenCalledTimes(1);
  view.rerender(<TerminalPane termId="session" cwd="/repo" readOnly onSessionState={state} />);
  expect(fake.terminals).toHaveLength(1);
  expect(term.dispose).not.toHaveBeenCalled();
  expect(term.writes).toContainEqual(raw);
  expect(ipc.terminalOpen).toHaveBeenCalledTimes(1);
  // Simulator options must not change real PTY byte/paste behavior.
  expect(term.options.convertEol).toBeUndefined();
  expect(term.options.ignoreBracketedPasteMode).toBeUndefined();
});

it("fits an initially hidden session after activation and on subsequent resizes", async () => {
  const state = vi.fn();
  const view = render(<TerminalPane termId="session" cwd="/repo" hidden onSessionState={state} />);
  await waitFor(() => expect(state).toHaveBeenCalled());
  act(() => fake.observers.forEach(cb => cb()));
  expect(ipc.terminalResize).not.toHaveBeenCalled();
  view.rerender(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  act(() => fake.observers.forEach(cb => cb()));
  act(() => fake.observers.forEach(cb => cb()));
  expect(ipc.terminalResize).toHaveBeenCalledTimes(2);
  expect(fake.terminals).toHaveLength(1);
});

it("ignores stale generations before and after hydration, including delayed exit", async () => {
  let resolve!: (snapshot: TerminalSnapshot) => void;
  vi.mocked(ipc.terminalGetBuffer).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const state = vi.fn();
  render(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  await waitFor(() => expect(ipc.terminalGetBuffer).toHaveBeenCalled());
  emitData({ id: "session", generation: 6, seq: 3, data: btoa("old") });
  emitExit(6);
  await act(async () => resolve(snap()));
  const term = fake.terminals[0];
  expect(term.writes).not.toContainEqual(new TextEncoder().encode("old"));
  emitData({ id: "session", generation: 6, seq: 3, data: btoa("old") });
  emitExit(6);
  expect(state).toHaveBeenCalledTimes(1);
  term.input("still running");
  expect(ipc.terminalWrite).toHaveBeenCalledWith("session", "still running");
  emitExit(7);
  expect(state).toHaveBeenLastCalledWith({ generation: 7, running: false });
  term.input("after exit");
  expect(ipc.terminalWrite).toHaveBeenCalledTimes(1);
  expect(term.dispose).not.toHaveBeenCalled();
});

it("handles a matching quick exit queued before hydration without reviving it", async () => {
  let resolve!: (snapshot: TerminalSnapshot) => void;
  vi.mocked(ipc.terminalGetBuffer).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  const state = vi.fn();
  render(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  await waitFor(() => expect(ipc.terminalGetBuffer).toHaveBeenCalled());
  emitExit(7);
  await act(async () => resolve(snap()));
  expect(state).toHaveBeenCalledWith({ generation: 7, running: false });
  expect(state).not.toHaveBeenCalledWith({ generation: 7, running: true });
});

it("attaches to ended output without rerunning its command", async () => {
  vi.mocked(ipc.terminalGetBuffer).mockResolvedValue(snap({ running: false, buffer: btoa("completed"), seq: 9 }));
  const state = vi.fn();
  render(<TerminalPane termId="session" cwd="/repo" command="agent do-work" attachOnly onSessionState={state} />);
  await waitFor(() => expect(state).toHaveBeenCalledWith({ generation: 7, running: false }));
  expect(ipc.terminalOpen).not.toHaveBeenCalled();
  // TextEncoder and the DOM can return Uint8Arrays from different realms;
  // compare bytes rather than requiring the same typed-array constructor.
  expect(fake.terminals[0].writes.filter(part => typeof part !== "string").map(part => Array.from(part as Uint8Array)))
    .toContainEqual(Array.from(new TextEncoder().encode("completed")));
  fake.terminals[0].input("no process");
  expect(ipc.terminalWrite).not.toHaveBeenCalled();
});

it("refuses a delayed detached view of a replacement generation without touching its PTY", async () => {
  vi.mocked(ipc.terminalGetBuffer).mockResolvedValue(snap({ generation: 8, buffer: btoa("replacement"), seq: 11 }));
  const error = vi.fn(); const state = vi.fn();
  render(<TerminalPane termId="session" cwd="/repo" attachOnly expectedGeneration={7} onSessionError={error} onSessionState={state} />);
  await waitFor(() => expect(error).toHaveBeenCalledWith("This execution is no longer available"));
  const term = fake.terminals[0];
  emitData({ id: "session", generation: 8, seq: 14, data: btoa("new") });
  emitExit(8);
  term.input("must not reach replacement");
  act(() => fake.observers.forEach(cb => cb()));
  expect(ipc.terminalOpen).not.toHaveBeenCalled();
  expect(ipc.terminalWrite).not.toHaveBeenCalled();
  expect(ipc.terminalResize).not.toHaveBeenCalled();
  expect(state).not.toHaveBeenCalled();
  expect(term.writes.filter(value => value instanceof Uint8Array)).toEqual([]);
});

it("reports missing attachments and failed startup without inventing a live generation", async () => {
  vi.mocked(ipc.terminalGetBuffer).mockResolvedValue(null);
  const error = vi.fn(); const state = vi.fn();
  const view = render(<TerminalPane termId="session" cwd="/repo" attachOnly onSessionError={error} onSessionState={state} />);
  await waitFor(() => expect(error).toHaveBeenCalledWith("Session no longer available"));
  expect(ipc.terminalOpen).not.toHaveBeenCalled();
  view.unmount();
  vi.mocked(ipc.terminalOpen).mockRejectedValue(new Error("spawn failed"));
  render(<TerminalPane termId="other" cwd="/repo" onSessionError={error} onSessionState={state} />);
  await waitFor(() => expect(error).toHaveBeenCalledWith("spawn failed"));
  expect(state).not.toHaveBeenCalled();
  fake.terminals[fake.terminals.length - 1].input("not ready");
  expect(ipc.terminalWrite).not.toHaveBeenCalled();
});


it("releases hidden GPU contexts and reacquires only the visible renderer without reopening its PTY", async () => {
  const state = vi.fn();
  const view = render(<TerminalPane termId="session" cwd="/repo" hidden onSessionState={state} />);
  await waitFor(() => expect(state).toHaveBeenCalledWith({ generation: 7, running: true }));
  expect(fake.gpu).toHaveLength(0);
  const term = fake.terminals[0];
  view.rerender(<TerminalPane termId="session" cwd="/repo" onSessionState={state} />);
  expect(fake.gpu).toHaveLength(1);
  view.rerender(<TerminalPane termId="session" cwd="/repo" hidden onSessionState={state} />);
  expect(fake.gpu[0].dispose).toHaveBeenCalledOnce();
  view.rerender(<TerminalPane termId="session" cwd="/repo" readOnly onSessionState={state} />);
  expect(fake.gpu).toHaveLength(2);
  expect(fake.terminals).toHaveLength(1);
  expect(term.dispose).not.toHaveBeenCalled();
  expect(ipc.terminalOpen).toHaveBeenCalledTimes(1);
  expect(ipc.terminalGetBuffer).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(fake.gpu[1].dispose).toHaveBeenCalledOnce();
  expect(term.dispose).toHaveBeenCalledOnce();
});
