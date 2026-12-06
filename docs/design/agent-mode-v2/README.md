# Canopod workspace and Agent mode prototype

A standalone, interactive design exploration. It uses fictional task data and a real xterm renderer with simulated commands. It does not start agents, create worktrees, execute shell commands, or call model APIs. State lasts until the page is reset or reloaded.

The redesign changes presentation and navigation. Existing Worktrees features remain part of the product; Agent mode is an additional workspace view. Worktrees can be used with services, shells, commands, and direct CLI agents without creating an Agent-mode task. The production application and its backend are untouched by this prototype.

Open `../canopod-agent-mode-v2.html` with one of these fragments:

- No fragment or `#worktrees`: worktree management, the default product view.
- `#combined`: Agent mode with agents, terminal, and chat together.
- `#home`: the all-tasks overview.
- `#herdr`: full-window terminal with the cross-worktree Agents panel.
- `#focus`: compact terminal focus with workspace/session access in the terminal tab bar.
- `#sessions`: the selected worker's observed run in the multi-session example.
- `#run`: the generic workflow, with dynamic subagents and an event replay.
- `#terminal`: the original single-task terminal workspace.

The combined workbench has three presets. **Workbench** shows an agent navigator on the left, terminal in the center, and resizable session context on the right. **Terminal** hides both side panels, preserving the mounted terminal and its input. **Workflow** follows the selected terminal run through observed events. Subagents appear when spawn events arrive; the tree shows parent/child relationships, not assumed dependencies. Workbench remembers your panel preferences when you return. On smaller screens, panels open as overlays.

The Agents panel supports priority grouping, parent/worker grouping, search, repository filters, and a read-only peek. Peeking preserves the current terminal. Opening another agent is explicit and reuses that session's buffers and drafts. Chat, changes, workflow details, and agent/model handoffs stay scoped to the active session. Reopening a task restores its last selected worker.

Terminal chrome is now two compact rows: a workspace bar and terminal tabs. The active-agent picker retains the coordinator/workers, branch, status, progress, model handoff, and Manage worktree action. Workspace navigation, Settings, Activity, Sync, and theme are in the Canopod menu. Terminal splits, search, Preview, Changes, maximize/restore and close remain in the tab bar or its action menu. Single panes omit redundant headers; split panes keep them.

Terminal focus integrates workspace/session menus, panel access, and Exit focus into the tab bar. Worktrees' Terminal view uses the same compact presentation, with management views in its view selector and existing branch/session actions in the worktree menu. In the default-scale 1100px browser check, terminal output begins at 94px rather than 318px; focus starts at 60px with split-pane headers, or 38px for a single pane. Menu toggles and layout changes preserve the mounted terminal, input, and chat drafts.

`Cmd+Shift+P` opens the session/action palette. `Cmd+Backslash` toggles the right panel, `Cmd+Shift+B` toggles agents, and `Cmd+Enter` switches between terminal focus and the previous layout. Terminal tabs, splits, search, and pane zoom retain their familiar shortcuts.

The new terminal-layout shortcuts are scoped to Agent mode. `Cmd+K` opens the global palette and `Cmd+,` opens settings from either view. Existing Worktrees bindings retain their meanings: `Cmd+N` creates a worktree, `Cmd+Shift+N` adds a repository, and `Cmd+O` opens the overview. Preserve configured worktree bindings for branch switching, submodules, next action, and surface layouts; Pull remains a visible worktree action.

## Feature-preservation requirements

The generic Workflow replaces the fixed Plan/Build/Verify/Review presentation. Play demo, Next event, and Restart replay drive a simulated provider-neutral event stream. Parallel investigation shows dynamic and nested subagents, input requests, a failed check and retry. Single-agent run shows a timeline without an invented agent tree. Terminal only shows lifecycle events and explains that internal agent activity is unavailable. Selecting a node or event inspects it without switching the active terminal. Child agents do not imply new terminals or worktrees. Tool completion, turn completion and user-approved task completion remain distinct.

Replay state and selection are scoped to the active terminal task. Replay/scenario changes never reset terminal buffers, unfinished commands, chat drafts, or web-preview state. Restart replay resets only the selected run's demo events. The prototype does not connect to Claude hooks or another agent event source; those adapters remain production work.

Web preview is a peer tab beside terminal sessions. Open `#preview` for the split-view example. Its toolbar offers preview only, a resizable split, and full-screen preview; Escape restores the previous layout. The terminal instances, scrollback, unfinished input, pane splits, and preview form state survive these view changes. Closing the preview returns to the same terminal. Reload preview refreshes only the sample web content. The same controls are available in Worktrees terminals. Preview content and localhost URLs are illustrative; this prototype does not connect to a running web server.

The following map is based on the current production source, rather than on the smaller Agent-mode demo. It is the acceptance boundary for a later UI implementation: relocating a control must keep its action, validation, permissions, configured shortcuts, running-process lifetime, and error handling. Prototype controls use sample state; their presence is not a claim of complete backend parity.

| Existing capability | Place in the redesigned UI | Production reference |
| --- | --- | --- |
| Repository search/filter/add; Needs you, Pinned, Running and Idle groups; pinning; creation/removal progress | Worktrees navigation and overview | `src/app/canopod/SidebarNav.tsx` |
| Multi-selection and batch removal, including per-item checks, retry and partial errors | Worktrees selection toolbar and removal dialog | `src/app/RemoveWorktreesModal.tsx` |
| Service and agent state, CPU/memory, measured disk size, partial measurements and re-measure, Git state and next action | All worktrees overview | `src/app/canopod/Overview.tsx` |
| Start/stop all worktrees or services in the selected worktree | Overview and worktree service controls | `Overview.tsx`, `ServiceRail.tsx` |
| New or existing local/remote/tag ref; fetch; branch-in-use restrictions; destination, ports and database preview; PR/issue context; progress/background setup | New worktree dialog and operation progress | `src/app/NewWorktreeModal.tsx` |
| Ahead/behind, Pull, Sync submodules, configured branch switching, editor, Finder, copy path, task context | Worktree header and actions | `src/app/canopod/WorktreeView.tsx` |
| Dirty-file review; commit, stash, discard; untracked-file options and deletion confirmation; conflict/submodule guards | Changes dialog from worktree Git status | `src/app/UncommittedChangesModal.tsx` |
| Per-service start/stop/restart, port links/override, status, command, CPU/memory and failure details | Worktree Services area and service detail | `ServiceRail.tsx`, `ServiceDetailModal.tsx` |
| Logs, service filters, search, follow, clear, download and existing surface layouts | Worktree Logs and work surface | `LogsPane.tsx`, `WorkSurface.tsx` |
| Persistent shells and direct CLI agent sessions, profile selection, restart/close, pop out/bring back and inherited task context | Worktree Terminal and Sessions | `WorkSurface.tsx`, `ContextModal.tsx` |
| Ordered setup tasks, progress/output, cancellation, background execution, retry/failure state | Worktree Setup and operation details | `SetupRunnerModal.tsx` |
| Database tools, template/create/restore flows and configured commands | Worktree Database and Commands | `DatabaseModal.tsx`, `RestoreDatabaseModal.tsx`, `CommandButtons.tsx` |
| Dirty and submodule checks; branch/database cleanup choices; non-main restrictions; progress and failures | Worktree removal dialog | `src/app/RemoveWorktreeModal.tsx` |
| Sync/rescan, missing-worktree cleanup, service/agent totals, ranked attention queue, operation notifications and dismissal | Shared application controls and Worktrees overview | `TopBar.tsx`, `src/app/PruneWorktreesModal.tsx`, `src/app/App.tsx` |
| Global palette, current shortcut meanings and tray entrypoints | Shared shell; existing application integrations | `Palette.tsx`, `src/app/keys.ts`, `src/app/App.tsx` |
| Application/repository settings, search, JSON preview/import/export, load from repository, Save/Discard, invalid-entry and unsaved-close handling | Global Settings, accessible from both modes | `src/app/settings/SettingsView.tsx` |

All 13 settings sections remain: application General, MCP, Terminal, Notifications, Shortcuts, Security and Advanced; repository General, Services, Agents, Commands, Files and Setup. Preserve the current availability of each control, including any disabled or not-yet-implemented settings; a UI redesign does not change their implementation status.

Hiding a panel never means stopping a process. Completing an agent task never means deleting its worktree. Worktree management must not depend on Agent mode, and agent-only attention must not replace service crashes, setup reminders, or operation failures.

## Build and verify

From the repository root:

```sh
python3 docs/design/build-agent-mode-v2.py
python3 docs/design/build-agent-mode-v2.py --check
node docs/design/agent-mode-v2/verify.mjs
node docs/design/agent-mode-v2/verify-combined.mjs
node docs/design/agent-mode-v2/verify-worktrees.mjs
node docs/design/agent-mode-v2/verify-compact.mjs
node docs/design/agent-mode-v2/verify-web-preview.mjs
node docs/design/agent-mode-v2/verify-run-workflow.mjs
python3 -m http.server 4176 --bind 127.0.0.1 --directory docs/design
```

The browser checks use the repository's Playwright dependency. Set `CANOPOD_SCREENSHOTS` to an existing directory to save captures. They exercise navigation, peeking, preserved terminal input, reply targeting, command palette actions, dependency waiting, and responsive layouts. The combined check also covers stable terminal mounting across presets, actual panel resizing, workflow selection, scoped handoffs, and restored panel preferences.

`app.js` owns the shared task, workflow, session, and focus-dock state. The builder inserts `agent-navigator.js`, `combined-workbench.js`, `worktree-management.js`, `workspace-shell.js`, `compact-terminal.js`, and `run-workflow.js` at explicit markers, with their associated CSS after the base styles. Worktree management has independent sample state; the shared shell switches views without resetting agent context. `terminal.js` owns the simulated shell and xterm instances, including independent worktree shells and explicitly launched agent tabs. Its compact API changes chrome and layout without recreating the terminal. `data.js` and `sessions-data.js` provide sample tasks. `run-events.js` reduces simulated provider-neutral events into per-session runs; `run-workflow.js` renders those runs without remounting terminal or preview instances. `vendor.js` contains the existing bundled xterm/FitAddon distributions. Font and vendor licenses remain in `template.html`; fonts remain embedded in `styles.css` so the result works offline.

## Design reference

The November 26 iteration draws interaction ideas from [Herdr](https://github.com/herdrdev/herdr-app), inspected at commit `1180a5cec3b8bd4dfebf4a9b217ab8cb59a96ffa`:

- [Priority and parent/worker agent navigation](https://github.com/herdrdev/herdr-app/blob/1180a5cec3b8bd4dfebf4a9b217ab8cb59a96ffa/defaults/mods/agents/main.js).
- [Peek with an explicit destination action](https://github.com/herdrdev/herdr-app/blob/1180a5cec3b8bd4dfebf4a9b217ab8cb59a96ffa/defaults/mods/peek/main.js).
- [Searchable command palette](https://github.com/herdrdev/herdr-app/blob/1180a5cec3b8bd4dfebf4a9b217ab8cb59a96ffa/defaults/frame/palette/main.js).
- [Optional contextual files/changes panel](https://github.com/herdrdev/herdr-app/blob/1180a5cec3b8bd4dfebf4a9b217ab8cb59a96ffa/defaults/layouts/main.json).

The interface and implementation here are original Canopod work. This adaptation retains Canopod's task/worktree hierarchy, permanent Completed state, dependency gates, and explicit agent/model handoffs. Herdr's unread Done-to-Idle behavior and process lifecycle are not implemented by this prototype. Closing a peek or side panel only hides that view; it does not pause or reset a demo session.
