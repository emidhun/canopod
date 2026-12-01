// Fictional parallel-session data for the interactive prototype.
// resultSummary describes a future simulated completion, not a current result.
window.CANOPOD_PARALLEL_TASK = {
  id: "parallel-export",
  title: "Add CSV export",
  repo: "ToolJet",
  branch: "feat/csv-export",
  provider: "Claude Code",
  model: "Default",
  status: "running",
  updated: "Just now",
  summary: "API and Docs are progressing. UI needs one decision; Tests and Review are queued.",
  description: "Ship CSV export for the Table widget with a shared serializer, a clear export action, documentation, and integrated verification.",
  coordinating: "I split the work into five sessions. API, UI, and Docs each own a separate worktree. The UI question does not stop API or Docs. Tests waits for API and UI, then checks the combined contribution in the integration worktree. Review waits for Tests and Docs. Tests and Review have read-only access while their dependencies are pending.",
  prompt: "Add CSV export to the Table widget. Preserve visible column order and readable headers. Handle commas, quotes, line breaks, and empty values. Split independent work across agents, then verify the combined result before final review.",
  scope: "Coordinate five worker sessions and assemble their contributions into one reviewed feature.",
  deliverable: "An integrated CSV export feature with documentation and a reviewable verification report.",
  resultSummary: "The API, UI, and documentation contributions are integrated. The simulated verification and final review are complete.",
  waitingReason: "",
  worktreeLabel: "Integration worktree",
  accessMode: "write",
  stage: "Parallel implementation",
  dependencies: [],
  steps: [
    { title: "Divide the feature into independent scopes", state: "complete" },
    { title: "Coordinate API, UI, and Docs contributions", state: "current" },
    { title: "Verify the integrated feature", state: "pending" },
    { title: "Review the result", state: "pending" }
  ],
  files: [],
  messages: [
    {
      role: "user",
      text: "Add CSV export to the Table widget. Preserve visible column order and readable headers. Handle commas, quotes, line breaks, and empty values. Split independent work across agents, then verify the combined result before final review."
    },
    {
      role: "assistant",
      provider: "Claude Code",
      model: "Default",
      text: "I’ve opened five sessions: Codex for the serializer, Claude Code for the export action, Gemini CLI for documentation, Codex for integrated tests, and Claude Code for review. API, UI, and Docs work in separate branches. Tests waits for API and UI; Review waits for Tests and Docs. One row-scope choice needs your input in UI, while API and Docs continue."
    }
  ],
  port: 8340,
  contextUsed: 24,
  testSummary: "Integration verification has not started",
  sessions: [
    {
      id: "export-api",
      parentId: "parallel-export",
      sessionName: "API",
      sessionNumber: 1,
      title: "Build the CSV serializer",
      repo: "ToolJet",
      branch: "feat/csv-api",
      provider: "Codex",
      model: "Default",
      status: "running",
      updated: "Just now",
      summary: "Implementing escaping and stable column order in the shared serializer.",
      prompt: "Implement a reusable CSV serializer that accepts rows and ordered columns. Use column labels as headers; escape quotes, commas, and line breaks; normalize null values to empty cells. Leave row selection to the UI caller.",
      scope: "Shared CSV serialization only. The UI decides which rows to supply.",
      deliverable: "A reusable serializeCsv(rows, columns) function and serialization notes for Tests.",
      resultSummary: "CSV serialization handles quoted values, commas, line breaks, and empty cells while preserving the caller’s column order.",
      waitingReason: "",
      worktreeLabel: "Isolated API worktree",
      accessMode: "write",
      stage: "Building serializer",
      dependencies: [],
      steps: [
        { title: "Agree on the rows and columns interface", state: "complete" },
        { title: "Implement CSV serialization", state: "current" },
        { title: "Check escaping and empty values", state: "pending" },
        { title: "Hand the contribution to integration", state: "pending" }
      ],
      files: [
        {
          path: "frontend/src/utils/serializeCsv.ts",
          additions: 10,
          deletions: 0,
          before: [],
          after: [
            "export function serializeCsv(rows, columns) {",
            "  const escapeCell = value => {",
            "    const text = String(value ?? '');",
            "    return '\"' + text.replaceAll('\"', '\"\"') + '\"';",
            "  };",
            "  const header = columns.map(column => column.label);",
            "  const body = rows.map(row => columns.map(column => row[column.key]));",
            "  return [header, ...body].map(values =>",
            "    values.map(escapeCell).join(',')).join('\\r\\n');",
            "}"
          ]
        }
      ],
      messages: [
        { role: "user", text: "Own the shared serializer in feat/csv-api. Accept already-selected rows from the UI, preserve column order, and prepare edge cases for the test session." },
        { role: "assistant", provider: "Codex", model: "Default", text: "The serializer is independent of the filtered-versus-all-rows choice. I’m implementing escaping and empty-value handling now, so the UI decision does not block this session. Verification is still pending." }
      ],
      port: 8310,
      contextUsed: 21,
      testSummary: "Serializer checks pending"
    },
    {
      id: "export-ui",
      parentId: "parallel-export",
      sessionName: "UI",
      sessionNumber: 2,
      title: "Add the export action",
      repo: "ToolJet",
      branch: "feat/csv-ui",
      provider: "Claude Code",
      model: "Default",
      status: "needs-input",
      updated: "2 min ago",
      summary: "The export action is drafted. Choose which rows a filtered table should export.",
      prompt: "Add an Export CSV action to the Table widget toolbar. Pass the chosen rows and visible columns to the shared serializer, preserve readable headers, and keep the action accessible from the keyboard.",
      scope: "Table toolbar action, row selection, download behavior, and empty-state feedback.",
      deliverable: "A keyboard-accessible Export CSV action with an explicit row-scope policy.",
      resultSummary: "The table export action applies the selected row-scope policy and preserves visible column order and headers.",
      waitingReason: "Waiting for your decision about which rows to export.",
      worktreeLabel: "Isolated UI worktree",
      accessMode: "write",
      stage: "Needs a decision",
      dependencies: [],
      question: "When a table is filtered, should Export CSV include only matching rows or every row?",
      options: ["Export matching rows", "Export all rows"],
      steps: [
        { title: "Inspect the table toolbar and visible columns", state: "complete" },
        { title: "Draft the export action", state: "complete" },
        { title: "Confirm which rows to export", state: "blocked" },
        { title: "Finish download behavior and hand off", state: "pending" }
      ],
      files: [
        {
          path: "frontend/src/Editor/Components/Table/ExportCsvAction.tsx",
          additions: 10,
          deletions: 0,
          before: [],
          after: [
            "export function ExportCsvAction({ rows, columns, onExport }) {",
            "  return (",
            "    <button",
            "      type=\"button\"",
            "      disabled={rows.length === 0}",
            "      onClick={() => onExport(rows, columns)}>",
            "      Export CSV",
            "    </button>",
            "  );",
            "}"
          ]
        }
      ],
      messages: [
        { role: "user", text: "Own the table export action in feat/csv-ui. Use the agreed serializer interface and ask if the export scope needs a product decision." },
        { role: "assistant", provider: "Claude Code", model: "Default", text: "The toolbar action is drafted and will receive the visible columns in order. I need a decision about filtered rows before wiring the final row selection. API and Docs can keep working while this session waits." }
      ],
      port: 8320,
      contextUsed: 32,
      testSummary: "UI verification pending row-scope decision"
    },
    {
      id: "export-docs",
      parentId: "parallel-export",
      sessionName: "Docs",
      sessionNumber: 3,
      title: "Document table exports",
      repo: "ToolJet",
      branch: "feat/csv-docs",
      provider: "Gemini CLI",
      model: "Default",
      status: "running",
      updated: "1 min ago",
      summary: "Drafting export instructions, column behavior, and an empty-table example.",
      prompt: "Document the new Table widget CSV export action. Cover column order, readable headers, quoted values, and empty-table behavior. Explain the CSV format without assuming which rows the UI supplies.",
      scope: "User instructions and examples. No application code changes.",
      deliverable: "A CSV format guide with column, value, and empty-table examples.",
      resultSummary: "The format guide covers the toolbar action, ordered headers, escaped values, and empty tables. Row selection is owned by the UI.",
      waitingReason: "",
      worktreeLabel: "Isolated Docs worktree",
      accessMode: "write",
      stage: "Drafting documentation",
      dependencies: [],
      steps: [
        { title: "Read the export interface and existing table guide", state: "complete" },
        { title: "Draft instructions and examples", state: "current" },
        { title: "Check the documented format examples", state: "pending" },
        { title: "Hand the guide to final review", state: "pending" }
      ],
      files: [
        {
          path: "docs/widgets/table-csv-export.md",
          additions: 9,
          deletions: 0,
          before: [],
          after: [
            "# Export table data as CSV",
            "",
            "Use **Export CSV** in the Table widget toolbar.",
            "The export keeps the visible column order and uses column labels as headers.",
            "Values containing commas, quotes, or line breaks remain in one cell.",
            "",
            "The export action is unavailable when there are no rows to export.",
            "",
            "The table export action supplies the rows; this guide describes their CSV format."
          ]
        }
      ],
      messages: [
        { role: "user", text: "Own the export guide in feat/csv-docs. Document the CSV format and value examples independently of the UI row-scope decision." },
        { role: "assistant", provider: "Gemini CLI", model: "Default", text: "I’m drafting the instructions, headers example, and escaping explanation now. This guide covers the CSV format. The UI session owns row selection, so its pending decision does not block these format examples." }
      ],
      port: 8330,
      contextUsed: 14,
      testSummary: "Documentation review pending"
    },
    {
      id: "export-tests",
      parentId: "parallel-export",
      sessionName: "Tests",
      sessionNumber: 4,
      title: "Verify the integrated export",
      repo: "ToolJet",
      branch: "feat/csv-export",
      provider: "Codex",
      model: "Default",
      status: "waiting",
      updated: "Queued",
      summary: "Waiting for API and UI to finish before checking their combined behavior.",
      prompt: "After API and UI are integrated, verify CSV escaping, ordered headers, empty values, the chosen row scope, and the downloaded file. Do not change the integration worktree while those contributions are in progress.",
      scope: "Integrated verification of the API and UI contributions.",
      deliverable: "A verification report covering serializer behavior and the downloaded CSV.",
      resultSummary: "The integrated demo checks cover ordered headers, escaping, empty values, row scope, and the downloaded file. No failures remain in the simulated run.",
      waitingReason: "API and UI must finish and be integrated before verification can start.",
      worktreeLabel: "Integration worktree · waiting for API + UI",
      accessMode: "read",
      stage: "Waiting for API + UI",
      dependencies: ["export-api", "export-ui"],
      steps: [
        { title: "Wait for API and UI contributions", state: "pending" },
        { title: "Inspect the combined export behavior", state: "pending" },
        { title: "Run serializer and download checks", state: "pending" },
        { title: "Send the verification report to Review", state: "pending" }
      ],
      files: [],
      messages: [
        { role: "user", text: "Wait for export-api and export-ui. Verify their combined contribution in feat/csv-export and provide the results to Review. Keep read-only access until dependencies are ready." },
        { role: "assistant", provider: "Codex", model: "Default", text: "This session is queued behind API and UI. I’ll verify their combined behavior once both contributions are available in the integration worktree. No tests have run and no files have changed in this session." }
      ],
      port: 8340,
      contextUsed: 5,
      testSummary: "Not run · waiting for API and UI"
    },
    {
      id: "export-review",
      parentId: "parallel-export",
      sessionName: "Review",
      sessionNumber: 5,
      title: "Review the complete feature",
      repo: "ToolJet",
      branch: "feat/csv-export",
      provider: "Claude Code",
      model: "Default",
      status: "waiting",
      updated: "Queued",
      summary: "Waiting for the verification report and documentation contribution.",
      prompt: "After Tests and Docs finish, review the complete CSV export feature. Check the implementation against the brief, inspect verification evidence, compare documentation to the chosen behavior, and report actionable findings without silently changing code.",
      scope: "Final review of the integrated implementation, verification evidence, and documentation.",
      deliverable: "A final review with actionable findings or a clear ready-for-user-review result.",
      resultSummary: "The simulated final review checked the implementation, verification report, and documentation. The complete feature is ready for your review.",
      waitingReason: "Tests must finish verification and Docs must finish the guide before final review.",
      worktreeLabel: "Integration worktree · waiting for Tests + Docs",
      accessMode: "read",
      stage: "Waiting for Tests + Docs",
      dependencies: ["export-tests", "export-docs"],
      steps: [
        { title: "Wait for Tests and Docs", state: "pending" },
        { title: "Review the combined implementation and guide", state: "pending" },
        { title: "Inspect verification evidence and open findings", state: "pending" },
        { title: "Return the final review to the coordinator", state: "pending" }
      ],
      files: [],
      messages: [
        { role: "user", text: "Wait for export-tests and export-docs. Review the complete contribution in feat/csv-export and report findings to the coordinator. Use read-only access while dependencies are pending." },
        { role: "assistant", provider: "Claude Code", model: "Default", text: "This review is queued behind Tests and Docs. I’ll inspect the integrated changes alongside their evidence when both are ready. The feature has not been reviewed or approved yet." }
      ],
      port: 8340,
      contextUsed: 4,
      testSummary: "Review not started · verification evidence pending"
    }
  ]
};

window.CANOPOD_DEMO.tasks.unshift(window.CANOPOD_PARALLEL_TASK);
