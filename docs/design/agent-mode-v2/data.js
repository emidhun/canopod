// Fictional sample data for the Agent mode design prototype. No commands run.
window.CANOPOD_DEMO = {
  providers: ["Codex", "Claude Code", "Gemini CLI"],
  repos: ["ToolJet", "Canopod"],
  tasks: [
    {
      id: "export-scope",
      title: "Add CSV export to tables",
      repo: "ToolJet",
      branch: "feat/table-csv-export",
      provider: "Claude Code",
      model: "Default",
      status: "needs-input",
      updated: "2 min ago",
      summary: "Export is ready. One choice about which rows to include.",
      prompt: "Add a CSV export action to the Table widget. Keep the current column order and use readable column names.",
      steps: [
        { title: "Understand the table and export utilities", state: "complete" },
        { title: "Add the export action", state: "complete" },
        { title: "Confirm which rows to export", state: "blocked" },
        { title: "Check filtering and download behavior", state: "pending" }
      ],
      question: "When a table is filtered, should Export CSV include only the matching rows or every row?",
      options: ["Export matching rows", "Export all rows"],
      files: [
        {
          path: "frontend/src/Editor/Components/Table/exportCsv.ts",
          additions: 8,
          deletions: 0,
          before: [],
          after: [
            "export function exportCsv(rows, columns) {",
            "  const headers = columns.map(column => column.label);",
            "  const values = rows.map(row =>",
            "    columns.map(column => row[column.key])",
            "  );",
            "  const csv = serializeCsv([headers, ...values]);",
            "  downloadFile(csv, 'table.csv', 'text/csv');",
            "}"
          ]
        }
      ],
      messages: [
        { role: "user", text: "Add a CSV export action to the Table widget. Keep the current column order and use readable column names." },
        { role: "assistant", text: "The export action now follows the displayed column order and uses column labels as headers. Values with commas, quotes, or line breaks are escaped. I need one product decision before I finish the filtering tests." }
      ],
      port: 8270,
      contextUsed: 34,
      testSummary: "12 checks passed · filtering decision pending"
    },
    {
      id: "table-tests",
      title: "Fix the flaky table selection test",
      repo: "ToolJet",
      branch: "fix/table-selection-test",
      provider: "Codex",
      model: "Default",
      status: "needs-input",
      updated: "6 min ago",
      summary: "The test runner could not reach the preview server.",
      prompt: "Make the Table widget row-selection test reliable without increasing arbitrary wait times.",
      steps: [
        { title: "Reproduce the intermittent selection failure", state: "complete" },
        { title: "Wait for table data instead of a fixed delay", state: "complete" },
        { title: "Run the affected Cypress spec", state: "blocked" },
        { title: "Review the result", state: "pending" }
      ],
      question: "The preview server stopped before Cypress connected to localhost:8280. Start it and retry the table-selection spec?",
      options: ["Start preview and retry", "Keep task paused"],
      retryCommand: "CYPRESS_baseUrl=http://localhost:8280 npx cypress run --spec cypress/e2e/widgets/table-selection.cy.js",
      files: [
        {
          path: "cypress/e2e/widgets/table-selection.cy.js",
          additions: 4,
          deletions: 2,
          before: [
            "cy.visit('/applications/table-demo');",
            "cy.wait(2000);",
            "cy.get('[data-cy=table-row]').first().click();"
          ],
          after: [
            "cy.intercept('GET', '**/table-data').as('tableData');",
            "cy.visit('/applications/table-demo');",
            "cy.wait('@tableData');",
            "cy.get('[data-cy=table-row]').first()",
            "  .should('be.visible').click();"
          ]
        }
      ],
      messages: [
        { role: "user", text: "Make the Table widget row-selection test reliable without increasing arbitrary wait times." },
        { role: "assistant", text: "The test clicked before table data finished loading. I replaced the fixed delay with a wait for the data request. The verification run stopped because the preview server was unavailable; there is no passing result yet. Starting the preview and rerunning the same spec is the next step." }
      ],
      port: 8280,
      contextUsed: 52,
      testSummary: "Verification blocked · preview server unavailable"
    },
    {
      id: "worktree-search",
      title: "Search worktrees by branch name",
      repo: "Canopod",
      branch: "feat/worktree-search",
      provider: "Codex",
      model: "Default",
      status: "running",
      updated: "Just now",
      summary: "Checking keyboard navigation and empty results.",
      prompt: "Add a quick search to the worktree sidebar. Match branch names and keep repository groups easy to scan.",
      steps: [
        { title: "Inspect the sidebar and repository grouping", state: "complete" },
        { title: "Add branch-name filtering", state: "complete" },
        { title: "Check keyboard navigation and empty results", state: "current" },
        { title: "Prepare changes for review", state: "pending" }
      ],
      files: [
        {
          path: "src/app/canopod/SidebarNav.tsx",
          additions: 5,
          deletions: 1,
          before: ["const visibleWorktrees = worktrees;"],
          after: [
            "const query = search.trim().toLocaleLowerCase();",
            "const visibleWorktrees = worktrees.filter(worktree =>",
            "  worktree.branch.toLocaleLowerCase().includes(query)",
            ");",
            "const isEmpty = visibleWorktrees.length === 0;"
          ]
        },
        {
          path: "src/styles/canopod-shell.css",
          additions: 4,
          deletions: 0,
          before: [],
          after: [
            ".worktree-search {",
            "  min-width: 0;",
            "  margin: 8px 12px;",
            "}"
          ]
        }
      ],
      messages: [
        { role: "user", text: "Add a quick search to the worktree sidebar. Match branch names and keep repository groups easy to scan." },
        { role: "assistant", text: "Search now filters branch names within their repository groups. Empty groups disappear while a query is active. I’m checking that clearing the search restores the list and keyboard focus stays in the search field." }
      ],
      port: 1421,
      contextUsed: 27,
      testSummary: "Verification in progress"
    },
    {
      id: "settings-theme",
      title: "Polish settings in dark mode",
      repo: "ToolJet",
      branch: "fix/settings-dark-mode",
      provider: "Gemini CLI",
      model: "Default",
      status: "running",
      updated: "1 min ago",
      summary: "Checking form labels, borders, and focus states.",
      prompt: "Fix the low-contrast inputs in dark settings and keep the saved appearance preference intact.",
      steps: [
        { title: "Inspect saved theme preferences", state: "complete" },
        { title: "Use semantic colors for form controls", state: "complete" },
        { title: "Check contrast and keyboard focus", state: "current" },
        { title: "Capture the updated settings view", state: "pending" }
      ],
      files: [
        {
          path: "frontend/src/styles/settings.scss",
          additions: 6,
          deletions: 3,
          before: [
            ".settings-input {",
            "  background: #ffffff;",
            "  border-color: #dddddd;",
            "  color: #111111;",
            "}"
          ],
          after: [
            ".settings-input {",
            "  background: var(--surface-input);",
            "  border-color: var(--border-default);",
            "  color: var(--text-primary);",
            "}",
            ".settings-input:focus-visible {",
            "  outline: 2px solid var(--focus-ring);",
            "}"
          ]
        }
      ],
      messages: [
        { role: "user", text: "Fix the low-contrast inputs in dark settings and keep the saved appearance preference intact." },
        { role: "assistant", text: "The inputs now use the existing theme tokens. Saved appearance choices still take precedence over the default theme. I’m checking the label contrast and focus ring in both appearances." }
      ],
      port: 8290,
      contextUsed: 19,
      testSummary: "Visual checks in progress"
    },
    {
      id: "service-errors",
      title: "Make service errors easier to recover from",
      repo: "Canopod",
      branch: "fix/service-recovery",
      provider: "Claude Code",
      model: "Default",
      status: "review",
      updated: "8 min ago",
      summary: "Added failure details and a clear retry action.",
      prompt: "When a service stops unexpectedly, show the reason and make it easy to retry from the service row.",
      steps: [
        { title: "Trace service exit events", state: "complete" },
        { title: "Show the failure reason and retry action", state: "complete" },
        { title: "Verify stopped and running states", state: "complete" },
        { title: "Review changes", state: "current" }
      ],
      files: [
        {
          path: "src/app/canopod/ServiceRail.tsx",
          additions: 7,
          deletions: 2,
          before: [
            "<span>{service.status}</span>",
            "<button onClick={start}>Start</button>"
          ],
          after: [
            "<span>{service.failureReason ?? service.status}</span>",
            "{service.status === 'stopped' && (",
            "  <button onClick={start} disabled={isStarting}>",
            "    {isStarting ? 'Starting…' : service.failureReason",
            "      ? 'Retry service' : 'Start service'}",
            "  </button>",
            ")}"
          ]
        },
        {
          path: "src/app/canopod/ServiceRail.test.tsx",
          additions: 5,
          deletions: 0,
          before: [],
          after: [
            "it('shows a retry action after a service failure', () => {",
            "  render(<ServiceRail service={failedService} />);",
            "  expect(screen.getByText('Port is already in use')).toBeVisible();",
            "  expect(screen.getByRole('button', { name: 'Retry service' })).toBeEnabled();",
            "});"
          ]
        }
      ],
      messages: [
        { role: "user", text: "When a service stops unexpectedly, show the reason and make it easy to retry from the service row." },
        { role: "assistant", text: "The service row now shows the failure reason and a Retry service action. While restarting, the action is disabled and reads Starting…. All 18 targeted checks passed. The two changed files are ready for your review." }
      ],
      port: 1422,
      contextUsed: 43,
      testSummary: "18 checks passed"
    },
    {
      id: "copy-branch",
      title: "Copy a worktree’s branch name",
      repo: "Canopod",
      branch: "feat/copy-branch-name",
      provider: "Codex",
      model: "Default",
      status: "completed",
      updated: "32 min ago",
      summary: "Reviewed and marked done. The worktree is still available.",
      prompt: "Add a copy action beside the branch name so I can paste it into a pull request or terminal.",
      steps: [
        { title: "Add the branch copy action", state: "complete" },
        { title: "Check success and clipboard failure feedback", state: "complete" },
        { title: "Review changes", state: "complete" },
        { title: "Mark task done", state: "complete" }
      ],
      files: [
        {
          path: "src/app/WorktreeHeader.tsx",
          additions: 7,
          deletions: 0,
          before: [],
          after: [
            "async function copyBranch() {",
            "  try {",
            "    await navigator.clipboard.writeText(worktree.branch);",
            "    notify('Branch name copied');",
            "  } catch { notify('Could not copy. Select the branch name to copy it.'); }",
            "}",
            "<button onClick={copyBranch}>Copy branch name</button>"
          ]
        }
      ],
      messages: [
        { role: "user", text: "Add a copy action beside the branch name so I can paste it into a pull request or terminal." },
        { role: "assistant", text: "Added Copy branch name with success and failure feedback. The branch label stays selectable if clipboard access is unavailable. The changes were reviewed and this task was marked done; its worktree has been kept." }
      ],
      port: 1423,
      contextUsed: 16,
      testSummary: "6 checks passed"
    }
  ]
};
