// Claude chat is a separate, read-only local CLI session per worktree/branch.
// Never parse a terminal transcript or write prompts into an existing PTY.
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useSyncExternalStore, type FormEvent } from "react";
import { Sparkle, Terminal } from "../../icons";
import { hasBackend, errText } from "../../ipc";
import "../../styles/claude-chat.css";

type Message = { id: string; role: "user" | "assistant"; text: string; denied?: boolean };
type Conversation = { draft: string; messages: Message[]; pending: boolean; error: string };
type ClaudeReply = { text: string; permissionDenied: boolean };

const EMPTY: Conversation = { draft: "", messages: [], pending: false, error: "" };
const sessions = new Map<string, Conversation>();
const listeners = new Set<() => void>();
const encoder = new TextEncoder();
const PROMPT_BYTES = 24 * 1024;

function listen(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function update(key: string, next: Conversation) {
  sessions.set(key, next);
  listeners.forEach(listener => listener());
}

export function ClaudeChat({ worktreeId, worktreeLabel, onOpenTerminal }: {
  worktreeId: string;
  worktreeLabel: string;
  onOpenTerminal?: () => void;
}) {
  const key = JSON.stringify([worktreeId, worktreeLabel]);
  const state = useSyncExternalStore(listen, () => sessions.get(key) ?? EMPTY, () => EMPTY);
  const native = hasBackend();
  const end = useRef<HTMLDivElement>(null);
  const tooLarge = encoder.encode(state.draft).byteLength > PROMPT_BYTES;
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [key, state.messages, state.pending]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Read the current snapshot, not a rendered closure. A double-click or
    // second view showing the same worktree cannot send a duplicate turn.
    const current = sessions.get(key) ?? EMPTY;
    const text = current.draft.trim();
    if (!native || current.pending || !text || encoder.encode(text).byteLength > PROMPT_BYTES) return;
    update(key, { ...current, pending: true, error: "" });
    try {
      const answer = await invoke<ClaudeReply>("claude_chat_send", { wtKey: worktreeId, branch: worktreeLabel, prompt: text });
      const id = crypto.randomUUID();
      update(key, {
        draft: "",
        messages: [...current.messages.slice(-22), { id: `${id}:user`, role: "user", text }, {
          id: `${id}:assistant`, role: "assistant", text: answer.text, denied: answer.permissionDenied,
        }],
        pending: false,
        error: "",
      });
    } catch (error) {
      update(key, { ...current, pending: false, error: errText(error) || "Claude could not answer. Your draft is still here." });
    }
  }

  return (
    <section className="qa-claude-chat" aria-label={`Claude chat for ${worktreeLabel}`}>
      <header className="qa-claude-chat__header">
        <span className="qa-claude-chat__mark"><Sparkle size={16} /></span>
        <div className="qa-claude-chat__title"><strong>Claude Code</strong><span title={worktreeLabel}>{worktreeLabel}</span></div>
        <span className="qa-claude-chat__badge">Read only</span>
        {onOpenTerminal && <button className="cx-btn" type="button" onClick={onOpenTerminal}><Terminal size={13} /> Terminal</button>}
      </header>
      {!native ? (
        <p className="qa-claude-chat__empty">Open Canopod Desktop to chat using your local Claude Code installation.</p>
      ) : (
        <>
          <div className="qa-claude-chat__history" role="log" aria-label="Chat messages" aria-live="polite">
            {state.messages.length === 0 && !state.pending && (
              <div className="qa-claude-chat__empty">
                <strong>Ask about this branch</strong>
                <p>Claude can explain code and help plan what to test. Use Terminal for edits, commands or approvals.</p>
                <p>Questions and relevant code are processed by Claude Code using your existing sign-in. Use trusted worktrees only.</p>
              </div>
            )}
            {state.messages.map(message => (
              <article key={message.id} className={`qa-claude-chat__message qa-claude-chat__message--${message.role}`}>
                <strong>{message.role === "user" ? "You" : "Claude"}</strong>
                {message.text && <div className="qa-claude-chat__text">{message.text}</div>}
                {message.denied && <p className="qa-claude-chat__notice">Some tool actions were blocked in read-only chat. Use Terminal if an action requires approval.</p>}
              </article>
            ))}
            {state.pending && <div className="qa-claude-chat__pending" role="status"><span>Claude is answering…</span>{/* Render plain text; never interpolate provider output as HTML. */}</div>}
            <div ref={end} />
          </div>
          <form className="qa-claude-chat__form" onSubmit={send}>
            {state.error && <p className="qa-claude-chat__error" role="alert">{state.error}</p>}
            {tooLarge && <p className="qa-claude-chat__error" role="alert">Keep the question under 24 KB.</p>}
            <label className="qa-claude-chat__label">
              <span>Your question</span>
              <textarea
                value={state.draft}
                readOnly={state.pending}
                placeholder="What should I test on this branch?"
                onChange={event => {
                  const latest = sessions.get(key) ?? EMPTY;
                  if (!latest.pending) update(key, { ...latest, draft: event.target.value, error: "" });
                }}
                onKeyDown={event => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
            </label>
            <div className="qa-claude-chat__actions">
              <span>Ctrl/⌘ + Enter to send</span>
              <button className="cx-btn cx-btn--primary" type="submit" disabled={state.pending || tooLarge || !state.draft.trim()}>
                {state.pending ? "Answering…" : "Send"}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
