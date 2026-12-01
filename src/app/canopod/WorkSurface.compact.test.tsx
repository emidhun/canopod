import { createRef, useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { useStore } from "../../store";
import type { WorktreeNode } from "../../types";
import { TerminalWorkspaceProvider } from "../TerminalWorkspace";
import WorkSurface, { type CompactTerminalControls, type CompactWorkSurface, type PaneKind } from "./WorkSurface";
import type { LaneLaunch } from "./laneLaunch";

const lifecycle = vi.hoisted(() => ({ mounts: [] as string[], disposals: [] as string[] }));
vi.mock("../TerminalPane", async () => {
  const { useEffect } = await import("react");
  return { default: ({ termId }: { termId: string }) => {
    useEffect(() => { lifecycle.mounts.push(termId);return () => { lifecycle.disposals.push(termId); }; }, [termId]);
    return <div data-testid={termId}><textarea className="xterm-helper-textarea" aria-label={`Input ${termId}`} /></div>;
  } };
});
const profile = { id: "claude", name: "Claude Code", command: "claude", promptOnLaunch: true, waitingPatterns: "" };
let count = 0;
let wt: WorktreeNode;
let shellSequence = 0;
beforeEach(() => {
  count++;shellSequence = 0;lifecycle.mounts.length = 0;lifecycle.disposals.length = 0;
  wt = { wtKey: `/repo-${count}`, path: `/repo-${count}`, branch: "feature", services: [] } as unknown as WorktreeNode;
  useStore.setState({ sessions: {}, activeTerm: {}, detachedTerms: new Set(), workspaceViews: {}, tree: [] });
});
function open(title: string, kind: "agent" | "shell" = "shell", target = wt) {
  const id = `${target.wtKey}::${kind}-${title}`;
  useStore.getState().openSession({ id, wtKey: target.wtKey, kind, title });
  return id;
}
function launcher(): LaneLaunch {
  return { agents: [profile], startAgent: vi.fn(async () => {}), startShell: vi.fn(() => { open(`Shell ${++shellSequence}`); }) };
}
function Harness({ target = wt, launch, compact = {}, onContext = () => {} }: { target?: WorktreeNode; launch: LaneLaunch; compact?: CompactWorkSurface; onContext?: () => void }) {
  const [panes, setPanes] = useState<PaneKind[]>(["shell"]);
  return <WorkSurface wt={target} panes={panes} setPanes={setPanes} filter="all" onFilter={() => {}} na={null} onNext={() => {}} onRestart={() => {}} launch={launch} onEditContext={onContext} compact={compact} />;
}
const menu = async (user: ReturnType<typeof userEvent.setup>) => { await user.click(screen.getByRole("button", { name: "Terminal actions" })); };

it("splits, focuses, resizes and zooms real sessions without duplicating or disposing their renderers", async () => {
  const user = userEvent.setup(), agent = open("Claude", "agent"), shell = open("Shell"), launch = launcher();
  render(<TerminalWorkspaceProvider><Harness launch={launch} /></TerminalWorkspaceProvider>);
  const agentRenderer = screen.getByTestId(agent), shellRenderer = screen.getByTestId(shell);
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /Focus .* pane/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Split terminal side by side" }));
  expect(screen.getAllByRole("tabpanel")).toHaveLength(2);
  expect(launch.startShell).not.toHaveBeenCalled();
  expect(lifecycle.mounts).toEqual([agent, shell]);
  await user.click(screen.getByLabelText(`Input ${shell}`));
  expect(useStore.getState().activeTerm[wt.wtKey]).toBe(shell);
  const divider = screen.getByRole("separator", { name: "Resize terminal split" });
  expect(divider).toHaveAttribute("aria-orientation", "vertical");
  fireEvent.keyDown(divider, { key: "ArrowRight" });
  expect(divider).toHaveAttribute("aria-valuenow", "55");
  await menu(user);await user.click(screen.getByRole("menuitem", { name: "Maximize active pane" }));
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  expect(screen.getByRole("tabpanel")).toContainElement(shellRenderer);
  await user.click(screen.getByRole("button", { name: "Restore terminal split" }));
  expect(screen.getAllByRole("tabpanel")).toHaveLength(2);
  await menu(user);await user.click(screen.getByRole("menuitem", { name: "Single pane" }));
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  expect(screen.getByTestId(agent)).toBe(agentRenderer);
  expect(screen.getByTestId(shell)).toBe(shellRenderer);
  expect(lifecycle.disposals).toEqual([]);
});

it("creates one shell on an explicit split when no second session exists and changes orientation without creating another", async () => {
  const user = userEvent.setup(), agent = open("Claude", "agent"), launch = launcher();
  render(<TerminalWorkspaceProvider><Harness launch={launch} /></TerminalWorkspaceProvider>);
  const original = screen.getByTestId(agent);
  await user.click(screen.getByRole("button", { name: "Split terminal side by side" }));
  expect(launch.startShell).toHaveBeenCalledTimes(1);
  expect(useStore.getState().sessions[wt.wtKey]).toHaveLength(2);
  await menu(user);await user.click(screen.getByRole("menuitem", { name: "Split terminal top and bottom" }));
  const divider = screen.getByRole("separator", { name: "Resize terminal split" });
  expect(divider).toHaveAttribute("aria-orientation", "horizontal");
  fireEvent.keyDown(divider, { key: "ArrowUp" });
  expect(divider).toHaveAttribute("aria-valuenow", "45");
  fireEvent.keyDown(divider, { key: "End" });
  expect(divider).toHaveAttribute("aria-valuenow", "80");
  expect(launch.startShell).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId(agent)).toBe(original);
  expect(lifecycle.mounts).toHaveLength(2);
});

it("keeps the tabbar and real actions accessible while Logs is selected", async () => {
  const user = userEvent.setup(), agent = open("Claude", "agent"), launch = launcher(), context = vi.fn();
  render(<TerminalWorkspaceProvider><Harness launch={launch} onContext={context} compact={{ leading: <button>Workspace menu</button>, trailing: <button>Exit focus</button>, focus: true }} /></TerminalWorkspaceProvider>);
  const original = screen.getByTestId(agent);
  expect(screen.getByRole("button", { name: "Workspace menu" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Exit focus" }).closest(".cxs-work--compact")).toHaveClass("is-focus");
  expect(screen.queryByRole("button", { name: "Task context" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show logs" }));
  expect(screen.getByRole("tab", { name: /Claude/ })).toBeInTheDocument();
  expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show terminals" }));
  expect(screen.getByRole("tabpanel")).toContainElement(original);
  await menu(user);await user.click(screen.getByRole("menuitem", { name: "Task context" }));
  expect(context).toHaveBeenCalledTimes(1);
  await menu(user);
  expect(screen.getByRole("menuitem", { name: "Pop out terminal" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Restart session" })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Logs alongside" })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: "Find in terminal" })).not.toBeInTheDocument();
  expect(lifecycle.disposals).toEqual([]);
});

it("routes host shortcut actions to the selected real session and keeps provider selection available", async () => {
  const user = userEvent.setup(), agent = open("Claude", "agent"), shell = open("Shell"), launch = launcher();
  launch.agents.push({ ...profile, id: "codex", name: "Codex", command: "codex" });
  const controls = createRef<CompactTerminalControls>(), find = vi.fn();
  render(<TerminalWorkspaceProvider><Harness launch={launch} compact={{ controlsRef: controls, onFind: find }} /></TerminalWorkspaceProvider>);
  await user.click(screen.getByRole("button", { name: "Add session" }));
  await user.click(screen.getByRole("menuitem", { name: "Start agent" }));
  await user.click(screen.getByRole("menuitem", { name: "Codex" }));
  expect(launch.startAgent).toHaveBeenCalledWith({ profile: launch.agents[1] });
  act(() => { expect(controls.current?.runAction("agent-tab-1")).toBe(true); });
  expect(useStore.getState().activeTerm[wt.wtKey]).toBe(agent);
  act(() => { controls.current?.runAction("agent-find"); });
  expect(find).toHaveBeenCalledWith(agent);
  act(() => { controls.current?.runAction("agent-close-tab"); });
  expect(useStore.getState().sessions[wt.wtKey].map(s => s.id)).toEqual([shell]);
  expect(lifecycle.disposals).toEqual([agent]);
  expect(controls.current?.runAction("unrelated-global-action")).toBe(false);
});

it("retains each worktree split arrangement and the same renderer nodes across route changes", async () => {
  const user = userEvent.setup(), first = open("First"), second = open("Second"), launch = launcher();
  const other = { ...wt, wtKey: "/other-compact", path: "/other-compact" };
  open("Other", "shell", other);
  const view = render(<TerminalWorkspaceProvider><Harness launch={launch} /></TerminalWorkspaceProvider>);
  const firstRenderer = screen.getByTestId(first), secondRenderer = screen.getByTestId(second);
  await menu(user);await user.click(screen.getByRole("menuitem", { name: "Split terminal top and bottom" }));
  fireEvent.keyDown(screen.getByRole("separator", { name: "Resize terminal split" }), { key: "ArrowUp" });
  view.rerender(<TerminalWorkspaceProvider><Harness target={other} launch={launch} /></TerminalWorkspaceProvider>);
  expect(screen.queryByRole("separator", { name: "Resize terminal split" })).not.toBeInTheDocument();
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  view.rerender(<TerminalWorkspaceProvider><Harness launch={launch} /></TerminalWorkspaceProvider>);
  expect(screen.getByRole("separator", { name: "Resize terminal split" })).toHaveAttribute("aria-valuenow", "45");
  expect(screen.getAllByRole("tabpanel")).toHaveLength(2);
  expect(screen.getByTestId(first)).toBe(firstRenderer);expect(screen.getByTestId(second)).toBe(secondRenderer);
  expect(lifecycle.disposals).toEqual([]);
});

it("replaces only the active pane when choosing a third session and never mounts two slots for one session", async () => {
  const user = userEvent.setup(), first = open("First"), second = open("Second"), third = open("Third"), launch = launcher();
  render(<TerminalWorkspaceProvider><Harness launch={launch} /></TerminalWorkspaceProvider>);
  await user.click(screen.getByRole("tab", { name: /First/ }));
  await user.click(screen.getByRole("button", { name: "Split terminal side by side" }));
  expect(useStore.getState().activeTerm[wt.wtKey]).toBe(second);
  await user.click(screen.getByRole("tab", { name: /Third/ }));
  const visible = screen.getAllByRole("tabpanel");
  expect(visible.some(p => within(p).queryByTestId(first))).toBe(true);
  expect(visible.some(p => within(p).queryByTestId(third))).toBe(true);
  expect(visible.some(p => within(p).queryByTestId(second))).toBe(false);
  expect(screen.getAllByTestId(first)).toHaveLength(1);expect(screen.getAllByTestId(second)).toHaveLength(1);expect(screen.getAllByTestId(third)).toHaveLength(1);
  expect(lifecycle.mounts).toHaveLength(3);expect(lifecycle.disposals).toEqual([]);
});

it("keeps Agent logs and split preferences independent from Worktrees", async () => {
  const user = userEvent.setup(), launch = launcher();open("Shell");
  useStore.getState().setWorkspaceLayout(wt.wtKey, "shell");
  useStore.getState().setWorkspaceTerminalRatio(wt.wtKey, .7);
  const worktreePreference = useStore.getState().workspaceViews[wt.wtKey];
  render(<TerminalWorkspaceProvider><Harness launch={launch} /></TerminalWorkspaceProvider>);
  expect(screen.queryByRole("separator", { name: "Resize terminal pane" })).not.toBeInTheDocument();
  expect(useStore.getState().workspaceViews[wt.wtKey]).toBe(worktreePreference);
  await menu(user);await user.click(screen.getByRole("menuitem", { name: "Logs alongside" }));
  const divider = screen.getByRole("separator", { name: "Resize terminal pane" });
  expect(divider).toHaveAttribute("aria-valuenow", "60");
  fireEvent.keyDown(divider, { key: "ArrowRight" });
  expect(divider).toHaveAttribute("aria-valuenow", "62");
  await user.click(screen.getByRole("button", { name: "Show logs" }));
  await user.click(screen.getByRole("button", { name: "Show terminals" }));
  expect(screen.getByRole("separator", { name: "Resize terminal pane" })).toHaveAttribute("aria-valuenow", "62");
  expect(useStore.getState().workspaceViews[wt.wtKey]).toBe(worktreePreference);
});

it("keeps compact menus keyboard reachable and returns focus to their trigger", async () => {
  const user = userEvent.setup(), launch = launcher(), session = open("Shell");
  render(<TerminalWorkspaceProvider><Harness launch={launch} /></TerminalWorkspaceProvider>);
  const original = screen.getByTestId(session), trigger = screen.getByRole("button", { name: "Terminal actions" });
  trigger.focus();await user.keyboard("{Enter}{ArrowDown}");
  expect(screen.getByRole("menuitem", { name: "Split terminal top and bottom" })).toHaveFocus();
  await user.keyboard("{End}");
  expect(screen.getByRole("menuitem", { name: "Close session" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(screen.getByTestId(session)).toBe(original);expect(lifecycle.disposals).toEqual([]);
});
