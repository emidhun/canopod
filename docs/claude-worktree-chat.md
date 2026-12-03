# Worktree Claude chat

Claude chat in the Canopod Desktop QA workspace is intentionally a read-only
companion—not a terminal replacement or another orchestration system. Each
registered worktree/branch has a separate chat. The existing terminal is
still the place for editing, shell commands, approvals, and custom agents.

## Requirements

- Install Claude Code CLI **2.1.259 or later** and put `claude` on PATH.
  This uses the [local CLI's documented flags](https://code.claude.com/docs/en/cli-reference),
  including restricted mode and noninteractive permission denial.
- Sign into your existing Claude Code account from a normal terminal first.
  Canopod never asks for your Anthropic password or token; your usual Claude
  usage limits and billing apply.
- Use chat only in repositories you trust and are permitted to share with the
  provider. Chat uses Claude Code to process your question, and Claude may
  read relevant local files. Canopod does not attach environment variables,
  worktree logs, terminal scrollback, or API credentials to the prompt.

## Behavior

- Prompts are sent as data on standard input, not as command arguments or PTY
  keystrokes. Canopod checks the registered worktree and current branch, runs
  a structured `--print` turn there and accepts only a valid Claude result.
- The CLI starts in restricted plan mode with the Read, Glob and Grep tools.
  Canopod does not grant tool permissions or load external MCP servers.
  Sensitive filename patterns such as `.env`, nested `.env.*`, `.ssh/`,
  `.aws/`, common private key extensions and `secrets/` are denied by the
  Claude file tool rules. These patterns are defense in depth, not a promise
  against secrets in arbitrary project files.
- State is kept across workspace views for the lifetime of the Canopod window
  (recent turns and drafts in memory); Claude Code itself retains its own
  sessions under its standard local retention policy. Canopod does not resume
  unrelated terminal sessions or restore conversations after app restart.
- Only one turn can run at a time per worktree. Different worktrees can answer
  independently. If a reply is not confirmed, the draft is preserved and is
  **not** retried automatically. A blocked tool action is not silently
  approved. Claude responses are displayed as text, not HTML.

## Review smoke test

1. With two test worktrees open, send an ordinary branch-specific question in
   the first one, switch to the second while it is answering, and verify the
   reply appears only in the first. Ask a follow-up and check that Claude
   carries forward the first turn's context.
2. Ask Claude to inspect a harmless source file (works), then ask it to edit
   that file or read a dummy `.env` marker (blocked or declined; no file
   change). Open the normal terminal and check that no draft was typed into it.
3. Repeat while signed out or offline. The chat should report a failure with
   the unsent/unconfirmed draft intact. A standalone browser-host view should
   explain the desktop requirement instead of issuing a native invocation.
