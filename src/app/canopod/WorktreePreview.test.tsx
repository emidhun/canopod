import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { ServiceNode, WorktreeNode } from "../../types";
import WorktreePreview, { previewServices } from "./WorktreePreview";

const native = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args: { request: Record<string, unknown> }) => Promise<void>>(),
  listen: vi.fn(async () => () => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ listen: native.listen }) }));
vi.mock("../../ipc", () => ({ errText: String }));

const service = (id: string, kind: ServiceNode["kind"], status: ServiceNode["status"], port: number): ServiceNode => ({
  name: id, svcKey: `/repo/qa::${id}`, serviceId: id, kind, status, port, derivedPort: port,
});
const web = service("Frontend", "web", "running", 8782);
const api = service("API", "server", "running", 3001);
const worker = service("Queue", "worker", "running", 9800);
const wt: WorktreeNode = {
  wtKey: "/repo/qa", path: "/repo/qa", branch: "qa/fix", isMain: false, git: null, dbName: null,
  setup: null, setupConfigured: false, pinned: false, services: [api, web, worker],
};

function useNative() {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 100, 300, 400));
  native.invoke.mockReset().mockResolvedValue(undefined);
}

const anAction = (action: string) => native.invoke.mock.calls.map(([, { request }]) => request)
  .filter((request) => request.action === action);

it("prefers the live web service and omits non-web workers or invalid ports", () => {
  expect(previewServices([api, web, worker, { ...web, port: 0 }, { ...web, port: 70000 }])).toEqual([web, api]);
  expect(previewServices([api, { ...web, status: "stopped" }]).map((item) => item.name)).toEqual(["API", "Frontend"]);
});

it("targets the worktree’s actual port and provides an explicit browser fallback in the browser host", () => {
  render(<WorktreePreview wt={wt} active onClose={vi.fn()} />);
  expect(screen.getByText("qa/fix")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Preview service" })).toHaveValue(web.svcKey);
  expect(screen.queryByRole("option", { name: /Queue/ })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open in browser" })).toHaveAttribute("href", "http://localhost:8782/");
  expect(screen.getByRole("button", { name: "Reload preview" })).toBeDisabled();
});

it("resumes the same native preview after hiding, and reloads only that child", async () => {
  useNative();
  const user = userEvent.setup();
  const closed = vi.fn();
  const view = render(<WorktreePreview wt={wt} active onClose={closed} />);
  await waitFor(() => expect(anAction("show")).toHaveLength(1));
  const id = anAction("show")[0].id;
  expect(anAction("show")[0]).toMatchObject({ wtKey: wt.wtKey, serviceKey: web.svcKey, port: web.port });
  view.rerender(<WorktreePreview wt={wt} active={false} onClose={closed} />);
  await waitFor(() => expect(anAction("hide")).toContainEqual({ action: "hide", id }));
  expect(anAction("close")).toHaveLength(0);
  view.rerender(<WorktreePreview wt={wt} active onClose={closed} />);
  await waitFor(() => expect(anAction("show")).toHaveLength(2));
  expect(anAction("show")[1].id).toBe(id);
  await user.click(screen.getByRole("button", { name: "Reload preview" }));
  await waitFor(() => expect(anAction("reload")).toEqual([{ action: "reload", id, wtKey: wt.wtKey, serviceKey: web.svcKey, port: web.port }]));
  await user.click(screen.getByRole("button", { name: "Close preview" }));
  expect(closed).toHaveBeenCalledOnce();
  view.unmount();
  await waitFor(() => expect(anAction("close")).toContainEqual({ action: "close", id }));
  expect(native.invoke.mock.calls.every(([command]) => command === "preview_surface")).toBe(true);
});

it("picks another running service with a new native id, so it never shows the old branch or port", async () => {
  useNative();
  const user = userEvent.setup();
  render(<WorktreePreview wt={wt} active onClose={vi.fn()} />);
  await waitFor(() => expect(anAction("show")).toHaveLength(1));
  await user.selectOptions(screen.getByRole("combobox"), api.svcKey);
  await waitFor(() => expect(anAction("show")).toHaveLength(2));
  const [first, second] = anAction("show");
  expect(second).toMatchObject({ serviceKey: api.svcKey, port: api.port });
  expect(second.id).not.toBe(first.id);
  expect(anAction("close")).toContainEqual({ action: "close", id: first.id });
});

it("does not try to load a stopped service or close it when an overlay is open", async () => {
  useNative();
  const stopped = { ...wt, services: [{ ...web, status: "stopped" as const }] };
  const view = render(<WorktreePreview wt={stopped} active onClose={vi.fn()} />);
  expect(screen.getByText("Start Frontend for this worktree, then preview it here.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open in browser" })).not.toBeInTheDocument();
  expect(anAction("show")).toHaveLength(0);
  view.rerender(<WorktreePreview wt={wt} active onClose={vi.fn()} />);
  await waitFor(() => expect(anAction("show")).toHaveLength(1));
  const id = anAction("show")[0].id;
  view.rerender(<WorktreePreview wt={wt} active obscured onClose={vi.fn()} />);
  await waitFor(() => expect(anAction("hide")).toContainEqual({ action: "hide", id }));
  expect(anAction("close")).toHaveLength(0);
});

it("shows a native error and leaves the external browser fallback usable", async () => {
  useNative();
  const user = userEvent.setup();
  native.invoke.mockRejectedValueOnce("Native preview unavailable");
  render(<WorktreePreview wt={wt} active onClose={vi.fn()} />);
  await screen.findByText("Native preview unavailable");
  await user.click(screen.getByRole("button", { name: "Open in browser" }));
  await waitFor(() => expect(anAction("openExternal")).toEqual([{ action: "openExternal", wtKey: wt.wtKey, serviceKey: web.svcKey, port: 8782 }]));
});
