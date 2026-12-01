import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import WorkSurface from "./WorkSurface";
import { TerminalWorkspaceProvider } from "../TerminalWorkspace";
import { laneLabel, nextTermId, useStore } from "../../store";
import * as bridge from "../../ipc";
import type { RepoNode, WorktreeNode } from "../../types";

interface NativeWindow {
  label: string;
  options: { url: string };
  ownershipAtCreation: boolean;
  handlers: Map<string, () => void>;
  close: ReturnType<typeof vi.fn>;
  setFocus: ReturnType<typeof vi.fn>;
}
const native = vi.hoisted(() => ({
  windows: [] as NativeWindow[],
  lookup: vi.fn(),
  isDetached: (_label: string): boolean => false,
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: class {
    static getByLabel = native.lookup;
    handlers = new Map<string, () => void>();
    close = vi.fn(async () => {});
    setFocus = vi.fn(async () => {});
    ownershipAtCreation: boolean;
    constructor(public label: string, public options: { url: string }) {
      this.ownershipAtCreation = native.isDetached(label);
      native.windows.push(this);
    }
    once(event: string, handler: () => void) {
      this.handlers.set(event, handler);
      return Promise.resolve(() => this.handlers.delete(event));
    }
  },
}));
vi.mock("../TerminalPane", () => ({
  default: ({ termId, readOnly }: { termId: string; readOnly?: boolean }) =>
    <div data-testid={`inline-${termId}`} data-readonly={String(!!readOnly)} />,
}));
vi.mock("./LogsPane", () => ({ default: () => null }));

const wt = { wtKey: "/repo/detach", path: "/repo/detach", branch: "detach", services: [] } as unknown as WorktreeNode;
const repo = { repoId: "repo", name: "Repo", path: "/repo", worktrees: [wt] } as RepoNode;
const startAgent = vi.fn(), startShell = vi.fn();

beforeEach(() => {
  native.windows.length = 0;
  native.lookup.mockReset().mockResolvedValue(null);
  native.isDetached = label => [...useStore.getState().detachedTerms].some(id => laneLabel(id) === label);
  startAgent.mockClear(); startShell.mockClear();
  vi.spyOn(bridge, "hasBackend").mockReturnValue(true);
  vi.spyOn(bridge.ipc, "terminalOpen").mockResolvedValue();
  vi.spyOn(bridge.ipc, "terminalClose").mockResolvedValue();
  useStore.setState({ tree: [repo], sessions: {}, activeTerm: {}, detachedTerms: new Set(), workspaceViews: {}, showToast: vi.fn() });
});

function session(ended = false) {
  const id = nextTermId(wt.wtKey, "agent");
  useStore.getState().openSession({ id, wtKey: wt.wtKey, kind: "agent", title: "Claude", command: "claude 'do not relaunch'" });
  useStore.getState().updateTerminalSession(id, 0, { generation: 7, running: !ended });
  return id;
}
function workspace() {
  return render(<TerminalWorkspaceProvider>
    <WorkSurface wt={wt} panes={["shell"]} setPanes={() => {}} filter="all" onFilter={() => {}}
      na={null} onNext={() => {}} onRestart={() => {}} onEditContext={() => {}}
      launch={{ agents: [], startAgent, startShell }} />
  </TerminalWorkspaceProvider>);
}
function pendingLookup() {
  let resolve!: (value: NativeWindow | null) => void;
  native.lookup.mockImplementationOnce(() => new Promise<NativeWindow | null>(done => { resolve = done; }));
  return (value: NativeWindow | null = null) => resolve(value);
}
async function createdWindow() {
  await waitFor(() => expect(native.windows).toHaveLength(1));
  const win = native.windows[0];
  await waitFor(() => expect(win.handlers.has("tauri://destroyed")).toBe(true));
  return win;
}
async function emit(win: NativeWindow, event: string) {
  expect(win.handlers.has(event)).toBe(true);
  await act(async () => { win.handlers.get(event)!(); });
}

it("serializes duplicate Pop out clicks and transfers inline ownership before window creation", async () => {
  const id = session();
  const resolve = pendingLookup();
  workspace();
  const button = screen.getByRole("button", { name: "Pop out" });
  fireEvent.click(button); fireEvent.click(button);
  await waitFor(() => expect(native.lookup).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId(`inline-${id}`)).toBeInTheDocument();
  await act(async () => resolve());
  const win = await createdWindow();
  expect(win.ownershipAtCreation).toBe(true);
  expect(useStore.getState().detachedTerms.has(id)).toBe(true);
  expect(screen.queryByTestId(`inline-${id}`)).not.toBeInTheDocument();
  expect(native.windows).toHaveLength(1);
  expect(startAgent).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  await emit(win, "tauri://created");
  expect(win.close).not.toHaveBeenCalled();
  await emit(win, "tauri://destroyed");
});

it.each(["close", "restart"] as const)("does not create a zombie window after %s during lookup", async action => {
  const id = session();
  const resolve = pendingLookup();
  workspace();
  fireEvent.click(screen.getByRole("button", { name: "Pop out" }));
  await waitFor(() => expect(native.lookup).toHaveBeenCalledTimes(1));
  await act(async () => {
    if (action === "close") useStore.getState().closeSession(id);
    else await useStore.getState().restartSession(id);
  });
  await act(async () => resolve());
  expect(native.windows).toHaveLength(0);
  expect(useStore.getState().detachedTerms.has(id)).toBe(false);
  expect(bridge.ipc.terminalClose).toHaveBeenCalledExactlyOnceWith(id);
  if (action === "close") expect(screen.queryByTestId(`inline-${id}`)).not.toBeInTheDocument();
  else {
    expect(useStore.getState().sessions[wt.wtKey][0].gen).toBe(1);
    expect(screen.getByTestId(`inline-${id}`)).toBeInTheDocument();
  }
});

it("attaches an ended session without passing a launch command to the detached window", async () => {
  const user = userEvent.setup(), id = session(true);
  workspace();
  expect(screen.getByTestId(`inline-${id}`)).toHaveAttribute("data-readonly", "true");
  await user.click(screen.getByRole("button", { name: "Pop out" }));
  const win = await createdWindow();
  const url = new URL(win.options.url, "https://canopod.test/");
  expect(url.searchParams.get("id")).toBe(id);
  expect(url.searchParams.get("cwd")).toBe(wt.path);
  expect(url.searchParams.has("cmd")).toBe(false);
  expect(url.searchParams.has("command")).toBe(false);
  expect(useStore.getState().sessions[wt.wtKey][0]).toMatchObject({ running: false, gen: 0, backendGeneration: 7 });
  expect(bridge.ipc.terminalOpen).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
  await emit(win, "tauri://created");
  await emit(win, "tauri://destroyed");
  expect(screen.getByTestId(`inline-${id}`)).toHaveAttribute("data-readonly", "true");
});

it("returns ownership inline after creation failure and ignores stale lifecycle callbacks", async () => {
  const user = userEvent.setup(), id = session();
  workspace();
  await user.click(screen.getByRole("button", { name: "Pop out" }));
  const first = await createdWindow();
  await emit(first, "tauri://error");
  expect(useStore.getState().detachedTerms.has(id)).toBe(false);
  expect(screen.getByTestId(`inline-${id}`)).toBeInTheDocument();
  expect(useStore.getState().showToast).toHaveBeenCalledWith("Could not open terminal window");

  await user.click(screen.getByRole("button", { name: "Pop out" }));
  await waitFor(() => expect(native.windows).toHaveLength(2));
  const second = native.windows[1];
  await waitFor(() => expect(second.handlers.has("tauri://destroyed")).toBe(true));
  await emit(first, "tauri://destroyed");
  await emit(first, "tauri://error");
  expect(useStore.getState().detachedTerms.has(id)).toBe(true);
  expect(screen.queryByTestId(`inline-${id}`)).not.toBeInTheDocument();
  await emit(second, "tauri://created");
  await emit(second, "tauri://destroyed");
  expect(screen.getByTestId(`inline-${id}`)).toBeInTheDocument();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});

it("defers an early Bring back until the pending native window can release ownership", async () => {
  const user = userEvent.setup(), id = session();
  workspace();
  await user.click(screen.getByRole("button", { name: "Pop out" }));
  const win = await createdWindow();
  let resolveClose!: () => void;
  win.close.mockImplementation(() => new Promise<void>(resolve => { resolveClose = resolve; }));
  await user.click(screen.getByRole("button", { name: "Bring back" }));
  expect(useStore.getState().detachedTerms.has(id)).toBe(true);
  expect(screen.queryByTestId(`inline-${id}`)).not.toBeInTheDocument();
  expect(win.close).not.toHaveBeenCalled();
  await emit(win, "tauri://created");
  await waitFor(() => expect(win.close).toHaveBeenCalledTimes(1));
  expect(useStore.getState().detachedTerms.has(id)).toBe(true);
  expect(screen.queryByTestId(`inline-${id}`)).not.toBeInTheDocument();
  await act(async () => resolveClose());
  await emit(win, "tauri://destroyed");
  expect(useStore.getState().detachedTerms.has(id)).toBe(false);
  expect(screen.getAllByTestId(`inline-${id}`)).toHaveLength(1);
  expect(useStore.getState().sessions[wt.wtKey][0].gen).toBe(0);
  expect(startAgent).not.toHaveBeenCalled();
  expect(startShell).not.toHaveBeenCalled();
  expect(bridge.ipc.terminalClose).not.toHaveBeenCalled();
});
