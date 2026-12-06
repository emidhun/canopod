/* The keybinding registry.

   Every global shortcut is declared here once, with a default, and the keydown
   handler matches against the registry rather than a chain of hardcoded `if
   (meta && e.key === "b")` branches. That is what makes remapping possible at
   all — without a registry there is nothing to remap, and the Shortcuts page
   can only be a static list that drifts from the code the moment either
   changes.

   Overrides live in `Settings.keybindings` (a map of action id → binding), so
   they travel with the config file like every other preference and are visible
   to the popover window. */
import type { Settings } from "../ipc";

export type KeyScope = "Global" | "Worktree" | "Agent" | "Settings";

export interface KeyAction {
  id: string;
  label: string;
  scope: KeyScope;
  /** The shipped binding, in the same normalized form as an override.
      Agent defaults gain Alt on non-Mac platforms when resolved. */
  def: string;
  /** shortcuts the app hard-codes for a reason (Escape dismisses things
      everywhere); listed so the page is complete, but not remappable */
  fixed?: boolean;
}

/** Canonical form: modifiers in a fixed order, then the key, lowercased.
    `Mod` is ⌘ on macOS and Ctrl elsewhere — one binding, both platforms. */
export function normalizeBinding(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): string {
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  parts.push(key);
  return parts.join("+");
}

/** How a binding is written for a human. */
export function displayBinding(binding: string, mac = navigator.platform.toLowerCase().includes("mac")): string {
  return binding
    .split("+")
    .map((p) => {
      if (p === "Mod") return mac ? "⌘" : "Ctrl";
      if (p === "Alt") return mac ? "⌥" : "Alt";
      if (p === "Shift") return mac ? "⇧" : "Shift";
      if (p === "Enter") return "⏎";
      if (p === "Escape") return "Esc";
      return p.length === 1 ? p.toUpperCase() : p;
    })
    .join(mac ? " " : "+");
}

export const KEY_ACTIONS: KeyAction[] = [
  { id: "palette", label: "Command palette", scope: "Global", def: "Mod+k" },
  { id: "new-worktree", label: "New worktree", scope: "Global", def: "Mod+n" },
  { id: "toggle-sidebar", label: "Toggle worktree list", scope: "Global", def: "Mod+b" },
  { id: "overview", label: "Cross-worktree overview", scope: "Global", def: "Mod+o" },
  { id: "dismiss", label: "Dismiss / close", scope: "Global", def: "Escape", fixed: true },
  { id: "settings", label: "Open settings", scope: "Global", def: "Mod+," },
  { id: "add-repo", label: "Add repository", scope: "Global", def: "Mod+Shift+n" },
  { id: "sync-submodules", label: "Sync submodules", scope: "Worktree", def: "Mod+Shift+s" },
  { id: "switch-branch", label: "Switch branch", scope: "Worktree", def: "Mod+\\" },
  { id: "layout-1", label: "Logs layout", scope: "Worktree", def: "Mod+1" },
  { id: "layout-2", label: "Terminal layout", scope: "Worktree", def: "Mod+2" },
  { id: "layout-3", label: "Terminal + logs layout", scope: "Worktree", def: "Mod+3" },
  { id: "run-next", label: "Run next action", scope: "Worktree", def: "Enter" },
  { id: "agent-focus", label: "Toggle terminal focus", scope: "Agent", def: "Mod+Enter" },
  { id: "agent-navigator", label: "Toggle agent navigation", scope: "Agent", def: "Mod+Shift+b" },
  { id: "agent-panel", label: "Toggle agent side panel", scope: "Agent", def: "Mod+\\" },
  { id: "agent-palette", label: "Find agent or command", scope: "Agent", def: "Mod+Shift+p" },
  { id: "agent-new-shell", label: "Open terminal tab", scope: "Agent", def: "Mod+t" },
  { id: "agent-close-tab", label: "Close active terminal tab", scope: "Agent", def: "Mod+w" },
  ...Array.from({ length: 9 }, (_, index): KeyAction => ({
    id: `agent-tab-${index + 1}`, label: `Select terminal tab ${index + 1}`, scope: "Agent", def: `Mod+${index + 1}`,
  })),
  { id: "agent-split-right", label: "Split terminal to the right", scope: "Agent", def: "Mod+d" },
  { id: "agent-split-down", label: "Split terminal below", scope: "Agent", def: "Mod+Shift+d" },
  { id: "agent-find", label: "Find in terminal", scope: "Agent", def: "Mod+f" },
  { id: "agent-zoom", label: "Maximize or restore terminal pane", scope: "Agent", def: "Mod+Shift+Enter" },
];

/** The effective binding for every action: defaults with the user's overrides
    applied. Agent defaults add Alt outside macOS so Ctrl+W/D/F/T and other
    terminal input stay available. Explicit overrides are preserved verbatim.
    An override naming an action this build no longer has is ignored. */
export function resolveBindings(settings: Settings | null, mac = navigator.platform.toLowerCase().includes("mac")): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of KEY_ACTIONS) out[a.id] = !mac && a.scope === "Agent" ? a.def.replace(/^Mod\+/, "Mod+Alt+") : a.def;
  for (const [id, binding] of Object.entries(settings?.keybindings ?? {})) {
    const action = KEY_ACTIONS.find((a) => a.id === id);
    // A fixed action cannot be remapped even if a hand-edited config tries:
    // losing Escape would leave modals with no keyboard dismissal at all.
    if (action && !action.fixed && binding.trim()) out[id] = binding.trim();
  }
  return out;
}

/** Action ids that share a binding with another action.
 *
 *  Surfaced rather than prevented: two bindings can legitimately collide while
 *  someone is halfway through swapping them, and refusing the first edit makes
 *  the swap impossible. The page shows the clash; the resolver below decides
 *  which one actually fires. Worktree and Agent bindings may share a key:
 *  their views are mutually exclusive. Global bindings still conflict with
 *  either view, and unknown action IDs retain conservative conflict reporting. */
export function conflicts(bindings: Record<string, string>): Set<string> {
  const seen = new Map<string, string[]>();
  for (const [id, b] of Object.entries(bindings)) {
    seen.set(b, [...(seen.get(b) ?? []), id]);
  }
  const bad = new Set<string>();
  const scopes = new Map(KEY_ACTIONS.map(action => [action.id, action.scope]));
  for (const ids of seen.values()) {
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = scopes.get(ids[i]), b = scopes.get(ids[j]);
      if (a === "Worktree" && b === "Agent" || a === "Agent" && b === "Worktree") continue;
      bad.add(ids[i]);
      bad.add(ids[j]);
    }
  }
  return bad;
}

/** Which action a keystroke triggers, or null.
 *
 *  On a conflict the FIRST action in registry order wins, deterministically —
 *  so a clash produces one consistent behaviour rather than one that depends
 *  on object key order. A supplied scope includes only that view and Global
 *  actions; omitting it preserves the original unscoped lookup. The caller
 *  remains responsible for modal ownership and terminal-owned input keys. */
export function actionFor(e: KeyboardEvent, bindings: Record<string, string>, activeScope?: KeyScope): string | null {
  const pressed = normalizeBinding(e);
  for (const a of KEY_ACTIONS) {
    if (activeScope !== undefined && a.scope !== "Global" && a.scope !== activeScope) continue;
    if (bindings[a.id] === pressed) return a.id;
  }
  return null;
}
