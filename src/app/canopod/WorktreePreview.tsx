// A worktree-scoped native webview, not an iframe in the privileged app DOM.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { External, Globe, Refresh, X } from "../../icons";
import { errText } from "../../ipc";
import type { ServiceNode, WorktreeNode } from "../../types";
import "../../styles/worktree-preview.css";

interface Bounds { x: number; y: number; width: number; height: number }
interface Destination { id: string; wtKey: string; serviceKey: string; port: number }
type Request =
  | (Destination & { action: "show"; bounds: Bounds })
  | (Destination & { action: "reload" })
  | (Omit<Destination, "id"> & { action: "openExternal" })
  | { id: string; action: "hide" | "close" };

export interface WorktreePreviewProps {
  wt: WorktreeNode;
  /** Hide the native surface, not the running site or terminal. */
  active: boolean;
  /** Use during split resizing or a host-managed overlay. */
  obscured?: boolean;
  onClose: () => void;
}

// One queue for the native surface itself. View A's pending show cannot land
// after view B's close/show when the user switches worktrees or tabs quickly.
let surfaceQueue = Promise.resolve();
function surface(request: Request, current?: () => boolean): Promise<void> {
  const job = surfaceQueue.then(() => {
    if (current && !current()) return;
    return invoke<void>("preview_surface", { request });
  });
  surfaceQueue = job.catch(() => undefined);
  return job;
}

const epoch = Math.random().toString(36).slice(2);
const blockedMessages = {
  navigation: "This page tried to leave the selected service. Use your browser for external navigation.",
  popup: "Pop-ups are disabled in the preview. Use your browser to open this flow.",
  download: "Downloads are disabled in the preview. Use your browser to download files.",
} as const;

export function previewServices(services: readonly ServiceNode[]): ServiceNode[] {
  return services
    .filter((service) => service.kind !== "worker" && service.port != null &&
      Number.isInteger(service.port) && service.port >= 1024 && service.port <= 65535)
    .sort((a, b) => {
      // Prefer the runnable frontend, not a healthy API with a blank root.
      const rank = (s: ServiceNode) => (s.status === "running" ? 0 : 2) + (s.kind === "web" ? 0 : 1);
      return rank(a) - rank(b);
    });
}

function boundsFor(node: HTMLElement): Bounds | null {
  const box = node.getBoundingClientRect();
  const x = Math.max(0, Math.ceil(box.left));
  const y = Math.max(0, Math.ceil(box.top));
  const width = Math.floor(Math.min(window.innerWidth, box.right)) - x;
  const height = Math.floor(Math.min(window.innerHeight, box.bottom)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

function hasOverlay(node: HTMLElement): boolean {
  // Child webviews are composited above DOM content. Temporarily hide the
  // surface under app dialogs and menus instead of covering their controls.
  const box = node.getBoundingClientRect();
  return Array.from(document.querySelectorAll<HTMLElement>(
    '[aria-modal="true"], [role="menu"], [role="dialog"], [data-preview-obscure]',
  )).some((overlay) => {
    if (overlay.contains(node) || overlay.closest("[hidden]") || !overlay.getClientRects().length) return false;
    const other = overlay.getBoundingClientRect();
    return box.left < other.right && box.right > other.left &&
      box.top < other.bottom && box.bottom > other.top;
  });
}

export default function WorktreePreview({
  wt, active, obscured = false, onClose,
}: WorktreePreviewProps) {
  // Keying only this child resets the service selection on worktree switch;
  // parent panes (including PTY hosts) need not remount.
  return <Preview key={wt.wtKey} wt={wt} active={active} obscured={obscured} onClose={onClose} />;
}

function Preview({ wt, active, obscured = false, onClose }: WorktreePreviewProps) {
  const element = useRef<HTMLDivElement>(null);
  const reactId = useId().replace(/[^a-z0-9-]/gi, "");
  const [chosenKey, setChosenKey] = useState("");
  const services = previewServices(wt.services);
  const chosen = services.find((service) => service.svcKey === chosenKey) ?? services[0];
  const serviceKey = chosen?.svcKey;
  const port = chosen?.port ?? null;
  const reachable = chosen?.status === "running";
  const url = port == null ? "" : `http://localhost:${port}/`;
  const localDesktop = "__TAURI_INTERNALS__" in window;
  const [retry, setRetry] = useState(0);
  const [issue, setIssue] = useState<{ id: string; text: string }>();
  const [ready, setReady] = useState<string>();
  const [opened, setOpened] = useState<string>();
  // A generation number ensures a replacement service on the same port
  // cannot accidentally take over the previous worktree's live document.
  const identity = `${serviceKey ?? ""}:${port ?? ""}`;
  const previous = useRef({ identity, revision: 0 });
  if (previous.current.identity !== identity) {
    previous.current = { identity, revision: previous.current.revision + 1 };
  }
  const id = `${epoch}-${reactId}-${previous.current.revision}`;

  useLayoutEffect(() => {
    if (!localDesktop) return;
    let done = false;
    const listener = getCurrentWebview().listen<{ id: string; kind: keyof typeof blockedMessages }>(
      "worktree-preview:blocked",
      ({ payload }) => {
        const text = blockedMessages[payload.kind];
        if (!done && payload.id === id && typeof text === "string") setIssue({ id, text });
      },
    );
    void listener.catch(() => undefined);
    return () => {
      done = true;
      void listener.then((unlisten) => unlisten()).catch(() => undefined);
      void surface({ action: "close", id }).catch(() => undefined);
    };
  }, [id, localDesktop]);

  useLayoutEffect(() => {
    if (!localDesktop) return;
    const node = element.current;
    if (!active || obscured || !reachable || !node || !serviceKey || port == null) {
      void surface({ action: "hide", id }).catch(() => undefined);
      return;
    }
    let disposed = false;
    let frame: number | undefined;
    let previous: string | null | undefined;
    let failed = false;
    const target = { id, wtKey: wt.wtKey, serviceKey, port };
    const reconcile = () => {
      frame = undefined;
      if (disposed || failed) return;
      const next = !document.hidden && !hasOverlay(node) ? boundsFor(node) : null;
      const marker = next && JSON.stringify(next);
      if (marker === previous) return;
      previous = marker;
      if (!next) {
        void surface({ action: "hide", id }, () => !disposed && previous === marker).catch(() => undefined);
        return;
      }
      void surface({ action: "show", ...target, bounds: next }, () => !disposed && previous === marker)
        .then(() => {
          if (!disposed && previous === marker) {
            setReady(id);
            setOpened(id);
          }
        }, (error: unknown) => {
          if (disposed || previous !== marker) return;
          failed = true;
          setReady(undefined);
          setIssue({ id, text: errText(error) });
          void surface({ action: "hide", id }).catch(() => undefined);
        });
    };
    const schedule = () => {
      if (frame === undefined) frame = window.requestAnimationFrame(reconcile);
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(node);
    const overlayObserver = new MutationObserver(schedule);
    overlayObserver.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["hidden", "aria-hidden", "aria-modal"] });
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    schedule();
    return () => {
      disposed = true;
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      resize?.disconnect();
      overlayObserver.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [active, id, localDesktop, obscured, port, reachable, retry, serviceKey, wt.wtKey]);

  const reload = () => {
    if (!reachable || !localDesktop || !serviceKey || port == null) return;
    setIssue(undefined);
    if (opened !== id || ready !== id) {
      setRetry((attempt) => attempt + 1);
      return;
    }
    void surface({ action: "reload", id, wtKey: wt.wtKey, serviceKey, port })
      .catch((error: unknown) => setIssue({ id, text: errText(error) }));
  };

  let detail = "";
  if (!chosen) detail = "No web service with a valid port is configured for this worktree.";
  else if (!reachable) detail = `Start ${chosen.name} for this worktree, then preview it here.`;
  else if (!localDesktop) detail = "Embedded preview is available in the desktop app only.";
  else if (obscured) detail = "Preview paused while workspace controls are open.";
  else if (ready !== id) detail = issue?.id === id ? "Preview couldn’t open." : "Opening the running service…";

  return (
    <section className="worktree-preview" aria-label="Worktree preview" hidden={!active}>
      <div className="worktree-preview__toolbar">
        <Globe size={15} />
        <span className="worktree-preview__branch" title={wt.branch}>{wt.branch}</span>
        {services.length > 1 ? (
          <select aria-label="Preview service" className="worktree-preview__services"
            value={serviceKey ?? ""}
            onChange={(event) => { setChosenKey(event.currentTarget.value); setIssue(undefined); }}>
            {services.map((service) => (
              <option key={service.svcKey} value={service.svcKey}>
                {service.name} · :{service.port}{service.status === "running" ? "" : ` · ${service.status}`}
              </option>
            ))}
          </select>
        ) : chosen && <span className="worktree-preview__branch" title={chosen.name}>{chosen.name}</span>}
        {url && <span className="worktree-preview__origin" title={url}>{url}</span>}
        <div className="worktree-preview__actions">
          <button className="cx-ib" title="Reload preview" aria-label="Reload preview"
            disabled={!reachable || !localDesktop || obscured} onClick={reload}><Refresh size={13} /></button>
          {reachable && url && (localDesktop ? (
            <button className="cx-ib" title="Open in browser" aria-label="Open in browser"
              onClick={() => {
                if (port != null && serviceKey) void surface({ action: "openExternal", wtKey: wt.wtKey, serviceKey, port })
                  .catch((error: unknown) => setIssue({ id, text: errText(error) }));
              }}><External size={13} /></button>
          ) : (
            <a className="cx-ib" title="Open in browser" aria-label="Open in browser"
              href={url} target="_blank" rel="noopener noreferrer"><External size={13} /></a>
          ))}
          <button className="cx-ib" title="Close preview" aria-label="Close preview"
            onClick={onClose}><X size={14} /></button>
        </div>
      </div>
      {issue?.id === id && <div className="worktree-preview__notice" role="status">{issue.text}</div>}
      <div className="worktree-preview__content" ref={element} aria-label="Running app preview">
        {detail && <div className="worktree-preview__empty"><Globe size={22} /><span>{detail}</span></div>}
      </div>
    </section>
  );
}
