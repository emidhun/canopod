/* QA tools augment the worktree, not the lifetime of its terminal or services. */
import { useState, type ReactNode } from "react";
import { Browser, Sparkle, Terminal } from "../../icons";
import type { WorktreeNode } from "../../types";
import type { CompactWorkSurface } from "./WorkSurface";
import { ClaudeChat } from "./ClaudeChat";
import WorktreePreview from "./WorktreePreview";
import "../../styles/qa-workspace.css";

type View = "tools" | "claude" | "preview" | "both";

export default function QaWorkspace({ wt, enabled, compact, children }: {
  wt: WorktreeNode;
  enabled: boolean;
  compact?: CompactWorkSurface;
  children: (visible: boolean) => ReactNode;
}) {
  const [views, setViews] = useState<Record<string, View>>({});
  const [openedPreview, setOpenedPreview] = useState<ReadonlySet<string>>(() => new Set());
  const [openedChat, setOpenedChat] = useState<ReadonlySet<string>>(() => new Set());
  if (!enabled) return children(true);

  const scope = JSON.stringify([wt.wtKey, wt.branch]);
  const view = views[scope] ?? "tools";
  const showChat = view === "claude" || view === "both";
  const showPreview = view === "preview" || view === "both";
  const setView = (next: View) => {
    setViews(previous => ({ ...previous, [scope]: next }));
    if (next === "preview" || next === "both") setOpenedPreview(previous => new Set(previous).add(scope));
    if (next === "claude" || next === "both") setOpenedChat(previous => new Set(previous).add(scope));
  };
  return (
    <section className="qa-workspace" aria-label={`QA workspace for ${wt.branch}`}>
      <nav className="qa-workspace-nav" aria-label="Worktree tools">
        {view !== "tools" && compact?.focus && compact.leading}
        <button className="cx-tab" aria-pressed={view === "tools"} onClick={() => setView("tools")}><Terminal size={12} /> Terminal &amp; logs</button>
        <button className="cx-tab" aria-pressed={view === "claude"} onClick={() => setView("claude")}><Sparkle size={12} /> Claude chat</button>
        <button className="cx-tab" aria-pressed={view === "preview"} onClick={() => setView("preview")}><Browser size={12} /> App preview</button>
        <button className="cx-tab" aria-pressed={view === "both"} onClick={() => setView("both")}>Chat + preview</button>
        {view !== "tools" && compact?.focus && compact.trailing}
      </nav>
      <div className="qa-workspace-tools" hidden={view !== "tools"}>{children(view === "tools")}</div>
      <div className={`qa-workspace-panels${view === "both" ? " qa-workspace-panels--split" : ""}`} hidden={view === "tools"}>
        {openedChat.has(scope) && <div className="qa-workspace-panel" hidden={!showChat} key={`chat:${scope}`}><ClaudeChat worktreeId={wt.wtKey} worktreeLabel={wt.branch} onOpenTerminal={() => setView("tools")} /></div>}
        {openedPreview.has(scope) && (
          <div className="qa-workspace-panel" key={`preview:${scope}`} hidden={!showPreview}>
            <WorktreePreview wt={wt} active={showPreview} onClose={() => {
              setOpenedPreview(previous => {
                const remaining = new Set(previous);
                remaining.delete(scope);
                return remaining;
              });
              setView(view === "both" ? "claude" : "tools");
            }} />
          </div>
        )}
      </div>
    </section>
  );
}
