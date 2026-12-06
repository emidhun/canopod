// #89 — the keybinding registry. The handler dispatches off it and the
// Shortcuts page renders from it, so they cannot drift; these pin the rules
// that make remapping safe.
import { describe, expect, it, vi } from "vitest";
import { KEY_ACTIONS, actionFor, conflicts, displayBinding, normalizeBinding, resolveBindings as resolvePlatformBindings } from "./keys";
import type { Settings } from "../ipc";

const settings = (keybindings: Record<string, string>) => ({ keybindings } as unknown as Settings);
// The shared-binding tests below deliberately use Mac defaults. Platform
// differences are tested separately, without depending on jsdom's host OS.
const resolveBindings = (settings: Settings | null) => resolvePlatformBindings(settings, true);
const ev = (o: Partial<KeyboardEvent>) =>
  ({ key: "k", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...o }) as KeyboardEvent;

describe("normalizeBinding", () => {
  // one stored binding has to be correct on macOS and everywhere else; storing
  // "Meta+k" would mean a config that works on one machine and not another
  it("folds Cmd and Ctrl into one Mod", () => {
    expect(normalizeBinding(ev({ key: "k", metaKey: true }))).toBe("Mod+k");
    expect(normalizeBinding(ev({ key: "k", ctrlKey: true }))).toBe("Mod+k");
  });

  it("orders modifiers consistently, whatever order they arrive in", () => {
    expect(normalizeBinding(ev({ key: "n", metaKey: true, shiftKey: true }))).toBe("Mod+Shift+n");
    expect(normalizeBinding(ev({ key: "n", shiftKey: true, metaKey: true }))).toBe("Mod+Shift+n");
  });

  it("lowercases single characters but keeps named keys intact", () => {
    expect(normalizeBinding(ev({ key: "K", metaKey: true }))).toBe("Mod+k");
    expect(normalizeBinding(ev({ key: "Enter" }))).toBe("Enter");
  });
});

describe("resolveBindings", () => {
  it("returns the shipped defaults when nothing is overridden", () => {
    const b = resolveBindings(null);
    expect(b.palette).toBe("Mod+k");
    expect(Object.keys(b).length).toBe(KEY_ACTIONS.length);
  });

  it("applies an override", () => {
    expect(resolveBindings(settings({ palette: "Mod+j" })).palette).toBe("Mod+j");
  });

  // losing Escape would leave modals and the palette with no keyboard
  // dismissal at all, so a hand-edited config cannot take it
  it("refuses to remap a fixed action", () => {
    expect(resolveBindings(settings({ dismiss: "Mod+q" })).dismiss).toBe("Escape");
  });

  it("ignores an override for an action this build no longer has", () => {
    const b = resolveBindings(settings({ "no-such-action": "Mod+z" }));
    expect(b["no-such-action"]).toBeUndefined();
  });

  it("ignores a blank override rather than unbinding the action", () => {
    expect(resolveBindings(settings({ palette: "   " })).palette).toBe("Mod+k");
  });
});

describe("conflicts", () => {
  it("finds nothing in the shipped defaults", () => {
    expect(conflicts(resolveBindings(null)).size).toBe(0);
  });

  // surfaced rather than prevented: two bindings can legitimately collide
  // while someone is halfway through swapping them
  it("names both sides of a clash", () => {
    const c = conflicts(resolveBindings(settings({ overview: "Mod+k" })));
    expect(c.has("overview")).toBe(true);
    expect(c.has("palette")).toBe(true);
  });

  it("allows a shared key in the mutually exclusive Worktree and Agent views", () => {
    const b = resolveBindings(settings({ "agent-find": "Mod+Shift+s" }));
    expect(b["agent-find"]).toBe(b["sync-submodules"]);
    expect(conflicts(b).size).toBe(0);
  });

  it("reports conflicts within Agent mode", () => {
    const c = conflicts(resolveBindings(settings({ "agent-find": "Mod+d" })));
    expect([...c].sort()).toEqual(["agent-find", "agent-split-right"]);
  });

  it("reports a Global collision with both exclusive views", () => {
    const c = conflicts(resolveBindings(settings({ palette: "Mod+1" })));
    expect([...c].sort()).toEqual(["agent-tab-1", "layout-1", "palette"]);
  });

  it("does not hide a same-view collision when the key is also shared by another view", () => {
    const c = conflicts(resolveBindings(settings({ "agent-find": "Mod+1" })));
    expect([...c].sort()).toEqual(["agent-find", "agent-tab-1"]);
    expect(c.has("layout-1")).toBe(false);
  });
});

describe("actionFor scopes", () => {
  it.each([1, 2, 3])("keeps Mod+%s layouts separate from Agent terminal tabs", number => {
    const bindings = resolveBindings(null), event = ev({ key: String(number), metaKey: true });
    expect(actionFor(event, bindings, "Worktree")).toBe(`layout-${number}`);
    expect(actionFor(event, bindings, "Agent")).toBe(`agent-tab-${number}`);
    expect(actionFor(event, bindings, "Settings")).toBeNull();
    expect(actionFor(event, bindings)).toBe(`layout-${number}`);
  });

  it("keeps branch switching and the Agent panel separate", () => {
    const bindings = resolveBindings(null), event = ev({ key: "\\", metaKey: true });
    expect(actionFor(event, bindings, "Worktree")).toBe("switch-branch");
    expect(actionFor(event, bindings, "Agent")).toBe("agent-panel");
    expect(actionFor(event, bindings)).toBe("switch-branch");
  });

  it.each(["Global", "Worktree", "Agent", "Settings"] as const)("keeps Global shortcuts available in %s", scope => {
    const bindings = resolveBindings(null);
    expect(actionFor(ev({ key: "k", metaKey: true }), bindings, scope)).toBe("palette");
    expect(actionFor(ev({ key: ",", ctrlKey: true }), bindings, scope)).toBe("settings");
    expect(actionFor(ev({ key: "Escape" }), bindings, scope)).toBe("dismiss");
  });

  it("does not dispatch Agent actions in Worktrees or Settings", () => {
    const bindings = resolveBindings(null), event = ev({ key: "Enter", metaKey: true });
    expect(actionFor(event, bindings, "Agent")).toBe("agent-focus");
    expect(actionFor(event, bindings, "Worktree")).toBeNull();
    expect(actionFor(event, bindings, "Settings")).toBeNull();
    expect(actionFor(ev({ key: "Enter" }), bindings, "Agent")).toBeNull();
  });

  it("uses remapped Agent bindings and retains deterministic Global precedence", () => {
    const bindings = resolveBindings(settings({ "agent-panel": "Mod+j" }));
    expect(actionFor(ev({ key: "j", metaKey: true }), bindings, "Agent")).toBe("agent-panel");
    expect(actionFor(ev({ key: "\\", metaKey: true }), bindings, "Agent")).toBeNull();
    expect(actionFor(ev({ key: "j", metaKey: true }), bindings, "Worktree")).toBeNull();
    const collision = resolveBindings(settings({ "agent-panel": "Mod+k" }));
    expect(actionFor(ev({ key: "k", metaKey: true }), collision, "Agent")).toBe("palette");
  });
});

describe("platform-specific Agent defaults", () => {
  it.each(["w", "d", "f", "t"])("leaves plain Ctrl+%s to terminal input on non-Mac platforms", key => {
    const bindings = resolvePlatformBindings(null, false);
    expect(actionFor(ev({ key, ctrlKey: true }), bindings, "Agent")).toBeNull();
    const expected = { w: "agent-close-tab", d: "agent-split-right", f: "agent-find", t: "agent-new-shell" }[key];
    expect(actionFor(ev({ key, ctrlKey: true, altKey: true }), bindings, "Agent")).toBe(expected);
  });

  it("adds Alt before Shift and keeps the existing Worktree and Global defaults", () => {
    const bindings = resolvePlatformBindings(null, false);
    expect(bindings["agent-split-down"]).toBe("Mod+Alt+Shift+d");
    expect(actionFor(ev({ key: "D", ctrlKey: true, altKey: true, shiftKey: true }), bindings, "Agent")).toBe("agent-split-down");
    expect(bindings["agent-panel"]).toBe("Mod+Alt+\\");
    expect(bindings["agent-tab-1"]).toBe("Mod+Alt+1");
    expect(bindings["layout-1"]).toBe("Mod+1");
    expect(bindings["switch-branch"]).toBe("Mod+\\");
    expect(bindings.palette).toBe("Mod+k");
    expect(conflicts(bindings).size).toBe(0);
  });

  it("keeps Mac Agent defaults and preserves explicit overrides on every platform", () => {
    expect(resolvePlatformBindings(null, true)["agent-close-tab"]).toBe("Mod+w");
    const custom = settings({ "agent-close-tab": "Mod+Shift+x", "agent-find": "Mod+f" });
    for (const mac of [true, false]) {
      expect(resolvePlatformBindings(custom, mac)["agent-close-tab"]).toBe("Mod+Shift+x");
      expect(resolvePlatformBindings(custom, mac)["agent-find"]).toBe("Mod+f");
    }
  });

  it.each(["MacIntel", "Win32", "Linux x86_64"])("uses %s when no platform is supplied", platform => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    expect(resolvePlatformBindings(null)["agent-new-shell"]).toBe(platform === "MacIntel" ? "Mod+t" : "Mod+Alt+t");
  });
});

describe("displayBinding", () => {
  it("writes mac glyphs on a mac", () => {
    expect(displayBinding("Mod+Shift+n", true)).toBe("⌘ ⇧ N");
    expect(displayBinding("Enter", true)).toBe("⏎");
  });

  it("writes words elsewhere", () => {
    expect(displayBinding("Mod+Shift+n", false)).toBe("Ctrl+Shift+N");
  });
});

describe("the registry", () => {
  it("has no duplicate ids", () => {
    const ids = KEY_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // the page is a reference, so an entry with no listener is worse than a gap
  it("covers the shortcuts the app grew after the registry was written", () => {
    for (const id of ["settings", "add-repo", "sync-submodules"]) {
      expect(KEY_ACTIONS.some((a) => a.id === id)).toBe(true);
    }
  });

  it("publishes all compact Agent actions as remappable settings entries", () => {
    const expected: Record<string, string> = {
      "agent-focus": "Mod+Enter", "agent-navigator": "Mod+Shift+b", "agent-panel": "Mod+\\",
      "agent-palette": "Mod+Shift+p", "agent-new-shell": "Mod+t", "agent-close-tab": "Mod+w",
      "agent-split-right": "Mod+d", "agent-split-down": "Mod+Shift+d", "agent-find": "Mod+f", "agent-zoom": "Mod+Shift+Enter",
      ...Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`agent-tab-${index + 1}`, `Mod+${index + 1}`])),
    };
    for (const [id, binding] of Object.entries(expected)) {
      expect(KEY_ACTIONS.find(action => action.id === id)).toMatchObject({ id, scope: "Agent", def: binding });
      expect(KEY_ACTIONS.find(action => action.id === id)?.fixed).not.toBe(true);
      expect(resolveBindings(settings({ [id]: "Mod+Alt+j" }))[id]).toBe("Mod+Alt+j");
    }
  });
});
