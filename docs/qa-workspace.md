# QA workspace: Claude chat and app preview

Canopod's QA workspace is deliberately worktree-first. Use **Claude chat**, **App preview**, or **Chat + preview** for the selected branch. **Terminal & logs** goes back to the existing workspace without stopping the dev server or closing terminal sessions.

- **Claude chat** is a separate, read-only conversation for the selected worktree. Ask Claude to explain a change or identify where to test. It does not adopt, type into, or approve requests from a Claude session already running in a terminal. Use the terminal when you need edits or interactive permissions.
- **App preview** displays a running web service from that worktree. Start the service in the existing service rail first. Check the branch, service, and port before testing. Use the browser fallback if the embedded webview cannot display the page.
- Choose **Chat + preview** to keep the question and running app in view while you test. Switching panels does not stop services, discard terminal input, or intentionally reload an open preview.

## Review before merging

Start with disposable worktrees, local test data, and a Claude Code account authorized for the repository. Do not point test services at a production database, put credentials in prompts, or use real customer sessions in the preview.

1. Create two worktrees of the same app. Start their web services on different ports and show a distinct marker in each. Confirm that both workspace modes open the expected branch and port without cross-routing.
2. In the first worktree, ask Claude to describe an innocuous checked-in fixture. Ask a follow-up referring to the first answer. Switch worktrees and verify the other chat cannot see the first conversation or an unsent draft.
3. While a chat request is in flight, switch worktrees; verify its reply appears only on the originating branch. Check missing login, missing CLI, and unsupported permissions. No reply or approval should be sent to a shell.
4. Enter an unsent shell command and an unsaved value in a local preview form. Switch between terminal, preview and split view, then return. Reload the preview and close it. The shell and service should still be running.
5. Verify HMR on a small, known-good service. Try a stopped service and an external redirect; confirm the UI does not silently open a different branch or trust the new origin. Confirm the browser fallback, modal behavior, window resizing, and keyboard navigation.
6. Repeat the preview smoke on the packaged desktop builds you plan to ship. Browser-only development does not exercise the native child webview or its permission boundary.

Not part of this slice: cross-provider orchestration, background agent workers, write-enabled chat, or remote previews.
