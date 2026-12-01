import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { ipc } from "./ipc";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
beforeEach(() => { vi.mocked(invoke).mockReset().mockResolvedValue(undefined); });

it("waits for an in-flight open before closing its terminal, without blocking other ids or input", async () => {
  const opening = deferred();
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_open" && (args as { id: string }).id === "first") return opening.promise;
    return undefined;
  });
  const opened = ipc.terminalOpen("first", "/repo", 80, 24);
  const closed = ipc.terminalClose("first");
  await ipc.terminalOpen("second", "/other", 90, 30);
  await ipc.terminalWrite("second", "\x1b[200~text\x1b[201~");
  expect(invoke).toHaveBeenCalledWith("terminal_open", expect.objectContaining({ id: "second" }));
  expect(invoke).toHaveBeenCalledWith("terminal_write", { id: "second", data: "\x1b[200~text\x1b[201~" });
  expect(invoke).not.toHaveBeenCalledWith("terminal_close", { id: "first" });
  opening.resolve();
  await Promise.all([opened, closed]);
  expect(invoke).toHaveBeenLastCalledWith("terminal_close", { id: "first" });
});

it("runs close after a rejected open and permits a subsequent restart", async () => {
  const opening = deferred();
  vi.mocked(invoke).mockImplementationOnce(() => opening.promise);
  const opened = ipc.terminalOpen("failed", "/repo", 80, 24);
  const failure = expect(opened).rejects.toThrow("spawn failed");
  const closed = ipc.terminalClose("failed");
  opening.reject(new Error("spawn failed"));
  await failure;
  await closed;
  await ipc.terminalOpen("failed", "/repo", 80, 24, "agent");
  expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual(["terminal_open", "terminal_close", "terminal_open"]);
});

it("serializes restart after close and recovers when that close rejects", async () => {
  const closing = deferred();
  vi.mocked(invoke).mockImplementationOnce(() => closing.promise);
  const closed = ipc.terminalClose("restart");
  const failure = expect(closed).rejects.toThrow("close failed");
  const reopened = ipc.terminalOpen("restart", "/repo", 80, 24);
  await Promise.resolve();
  expect(invoke).toHaveBeenCalledTimes(1);
  closing.reject(new Error("close failed"));
  await failure;
  await reopened;
  expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual(["terminal_close", "terminal_open"]);
  await ipc.terminalClose("restart");
  expect(invoke).toHaveBeenLastCalledWith("terminal_close", { id: "restart" });
});
