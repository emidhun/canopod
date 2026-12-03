import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ClaudeChat } from "./ClaudeChat";

const { send, native } = vi.hoisted(() => ({ send: vi.fn(), native: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: send }));
vi.mock("../../ipc", () => ({ hasBackend: native, errText: String }));

beforeEach(() => {
  send.mockReset();
  native.mockReset().mockReturnValue(true);
});

it("keeps drafts and a pending response in the worktree that originated them", async () => {
  const user = userEvent.setup();
  let finish: (reply: { text: string; permissionDenied: boolean }) => void = () => {};
  send.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const first = <ClaudeChat worktreeId="/test/chat-one" worktreeLabel="alpha" />;
  const second = <ClaudeChat worktreeId="/test/chat-two" worktreeLabel="beta" />;
  const ui = render(first);
  await user.type(screen.getByRole("textbox"), "First question");
  await user.click(screen.getByRole("button", { name: "Send" }));
  fireEvent.submit(screen.getByRole("button", { name: "Answering…" }).closest("form")!);
  expect(send).toHaveBeenCalledExactlyOnceWith("claude_chat_send", {
    wtKey: "/test/chat-one", branch: "alpha", prompt: "First question",
  });
  ui.rerender(second);
  expect(screen.getByRole("textbox")).toHaveValue("");
  await user.type(screen.getByRole("textbox"), "Second draft");
  await act(async () => finish({ text: "First answer", permissionDenied: false }));
  expect(screen.queryByText("First answer")).toBeNull();
  expect(screen.getByRole("textbox")).toHaveValue("Second draft");
  ui.rerender(first);
  expect(screen.getByText("First answer")).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue("");
  ui.rerender(second);
  expect(screen.getByRole("textbox")).toHaveValue("Second draft");
});

it("does not share a draft when the same checkout switches branches", async () => {
  const user = userEvent.setup();
  const first = <ClaudeChat worktreeId="/test/change-branch" worktreeLabel="first" />;
  const ui = render(first);
  await user.type(screen.getByRole("textbox"), "Branch-specific draft");
  ui.rerender(<ClaudeChat worktreeId="/test/change-branch" worktreeLabel="second" />);
  expect(screen.getByRole("textbox")).toHaveValue("");
  ui.rerender(first);
  expect(screen.getByRole("textbox")).toHaveValue("Branch-specific draft");
});

it("preserves failed drafts and only opens Terminal if the user asks", async () => {
  const user = userEvent.setup();
  const terminal = vi.fn();
  send.mockRejectedValue("Could not launch Claude Code");
  render(<ClaudeChat worktreeId="/test/chat-failure" worktreeLabel="failure" onOpenTerminal={terminal} />);
  await user.type(screen.getByRole("textbox"), "Shell metacharacters ; & are literal here");
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not launch Claude Code");
  expect(screen.getByRole("textbox")).toHaveValue("Shell metacharacters ; & are literal here");
  expect(terminal).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Terminal" }));
  expect(terminal).toHaveBeenCalledOnce();
});

it("renders untrusted replies as literal text and shows a permission refusal", async () => {
  const user = userEvent.setup();
  send.mockResolvedValue({ text: '<img src=x onerror="alert(1)">', permissionDenied: true });
  render(<ClaudeChat worktreeId="/test/chat-literal" worktreeLabel="literal" />);
  await user.type(screen.getByRole("textbox"), "Check this branch");
  await user.click(screen.getByRole("button", { name: "Send" }));
  const body = await screen.findByRole("log");
  expect(body).toHaveTextContent('<img src=x onerror="alert(1)">');
  expect(body.querySelector("img")).toBeNull();
  expect(body).toHaveTextContent("Some tool actions were blocked");
});

it("has no chat input in browser-only mode", () => {
  native.mockReturnValue(false);
  render(<ClaudeChat worktreeId="/test/chat-browser" worktreeLabel="browser" />);
  expect(screen.getByText(/Open Canopod Desktop/)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
