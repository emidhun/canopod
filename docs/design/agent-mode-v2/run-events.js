// Fictional adapter events for the interactive design prototype. No agent,
// terminal, worktree, command, or task is created or changed by this module.
(() => {
  'use strict';
  const runs = new Map();
  const listeners = new Set();
  const scenarios = new Set(['parallel', 'solo', 'unconnected']);
  const clone = value => JSON.parse(JSON.stringify(value));
  function freeze(value) {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  const readOnly = value => freeze(clone(value));
  function taskInfo(task) {
    if (typeof task === 'string') return runs.get(task)?.task || taskInfo({ id: task, title: 'Agent run' });
    if (!task?.id) throw new TypeError('A task with an id is required.');
    return {
      id: String(task.id), title: String(task.title || 'Agent run'),
      prompt: String(task.prompt || task.title || 'Continue the requested task.'),
      provider: String(task.provider || 'Agent'),
      worktree: String(task.worktreeLabel || task.branch || 'Current worktree'),
      file: String(task.files?.[0]?.path || 'src/index.ts'),
      secondFile: String(task.files?.[1]?.path || 'src/components/Action.tsx'),
      question: String(task.question || 'Should the change preserve the current default, or enable the new behavior by default?'),
      options: task.options?.length ? task.options.map(String) : ['Preserve the current default', 'Enable the new behavior by default']
    };
  }
  function replayEvents(task, scenario, runId) {
    const root = `${task.id}:root`, api = `${task.id}:inspect-api`;
    const ui = `${task.id}:inspect-ui`, edge = `${task.id}:edge-cases`;
    const events = [];
    const add = (type, agentId, title, detail, extra = {}) => {
      const index = events.length, seconds = 14 * 3600 + 32 * 60 + index * 3;
      const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
      events.push({ id: `${runId}:event:${String(index + 1).padStart(2, '0')}`, type, agentId, parentId: null, title, detail, time, simulated: true, ...extra });
    };
    if (scenario === 'unconnected') {
      add('terminal.started', null, 'Terminal session observed', 'Only the terminal lifecycle is available. An agent event adapter is not connected.', { terminalTaskId: task.id });
      add('terminal.output', null, 'Terminal output available', 'Open the terminal to inspect its output. Text output alone does not establish agent steps, tools, or subagents.', { terminalTaskId: task.id });
      add('terminal.idle', null, 'Waiting for structured events', 'No agent graph is inferred. Connect an adapter to observe a run; this replay does not change the terminal.', { terminalTaskId: task.id });
    } else {
      add('run.started', root, 'Agent turn started', `Working on “${task.title}”.`, {
        name: task.title, provider: task.provider, worktree: task.worktree,
        terminalTaskId: task.id, status: 'running'
      });
      add('prompt.received', root, 'Request received', task.prompt);
      add('tool.started', root, 'Reading the current implementation', 'Inspecting the relevant source before choosing what to do next.', { file: task.file, command: `read ${task.file}`, status: 'running' });
      add('tool.finished', root, 'Source read', 'Located the current behavior and the nearby checks.', { file: task.file, result: 'Read completed', status: 'finished' });
      if (scenario === 'parallel') {
        const spawn = (id, parentId, name, summary) => add('subagent.started', id, `${name} started`, summary, {
          parentId, name, provider: task.provider, worktree: task.worktree,
          terminalTaskId: null, status: 'running'
        });
        spawn(api, root, 'Inspect API', 'Inspect the data boundary and report the smallest compatible change.');
        spawn(ui, root, 'Inspect UI', 'Inspect the user action and identify any product decisions.');
        add('tool.started', api, 'Inspecting data handling', 'Reading the relevant functions and their callers.', { parentId: root, file: task.file, command: `read ${task.file}`, status: 'running' });
        add('tool.started', ui, 'Inspecting the user action', 'Reading the control and its current defaults.', { parentId: root, file: task.secondFile, command: `read ${task.secondFile}`, status: 'running' });
        spawn(edge, api, 'Check edge cases', 'Check empty values and unusual input while the API inspection continues.');
        add('tool.finished', ui, 'Current UI behavior identified', 'The existing default should be clarified before changing the action.', { parentId: root, file: task.secondFile, result: 'Current behavior recorded', status: 'finished' });
        add('tool.finished', api, 'API findings recorded', 'The change can use the existing boundary without introducing a new service.', { parentId: root, file: task.file, result: 'Compatible approach identified', status: 'finished' });
        add('tool.finished', edge, 'Edge cases inspected', 'Empty input and special characters need explicit coverage.', { parentId: api, file: task.file, result: 'Two edge cases reported', status: 'finished' });
        add('subagent.finished', edge, 'Edge-case inspection returned', 'Returned findings to Inspect API. This ends the delegated turn.', { parentId: api, result: 'Findings returned', status: 'finished' });
        add('subagent.finished', api, 'API inspection returned', 'Returned an implementation suggestion and the edge-case findings.', { parentId: root, result: 'Findings returned to the parent', status: 'finished' });
        add('input.requested', ui, 'A product decision is needed', task.question, { parentId: root, status: 'needs-input', options: task.options });
        add('input.received', ui, 'Decision received', `Demo answer: ${task.options[0]}. The delegated turn can continue.`, { parentId: root, result: task.options[0], status: 'running' });
        add('tool.started', ui, 'Updating the user action', 'Applying the agreed behavior to the existing control.', { parentId: root, file: task.secondFile, command: `edit ${task.secondFile}`, status: 'running' });
        add('tool.finished', ui, 'UI change recorded', 'The illustrative change follows the recorded decision.', { parentId: root, file: task.secondFile, result: 'Sample edit recorded', status: 'finished' });
        add('subagent.finished', ui, 'UI turn returned', 'Returned the change and the decision to the parent agent.', { parentId: root, result: 'Change returned to the parent', status: 'finished' });
        add('tool.started', root, 'Running the relevant checks', 'Checking the combined change against the observed findings.', { command: 'npm test -- --runInBand', status: 'running' });
        add('tool.failed', root, 'A check failed', 'The empty-input assertion failed. The agent turn is still active; it can inspect and retry.', { command: 'npm test -- --runInBand', result: 'Exit 1 · empty input assertion failed (simulated)', status: 'failed' });
        add('tool.started', root, 'Investigating the failed assertion', 'Applying a small correction for the empty-input case.', { file: task.file, command: `edit ${task.file}`, status: 'running' });
        add('tool.finished', root, 'Correction recorded', 'The illustrative empty-input correction is ready for another check.', { file: task.file, result: 'Sample edit recorded', status: 'finished' });
        add('tool.started', root, 'Rerunning the failed checks', 'Retrying the same command after the correction.', { command: 'npm test -- --runInBand', status: 'running' });
        add('tool.finished', root, 'Checks returned successfully', 'The simulated retry passed. This is a replay event, not verification of a real workspace.', { command: 'npm test -- --runInBand', result: 'Exit 0 · 12 sample checks passed (simulated)', status: 'finished' });
      } else {
        add('tool.started', root, 'Editing the relevant source', 'The agent continues directly; it has not delegated work.', { file: task.file, command: `edit ${task.file}`, status: 'running' });
        add('tool.finished', root, 'Source change recorded', 'An illustrative change is ready to check.', { file: task.file, result: 'Sample edit recorded', status: 'finished' });
        add('tool.started', root, 'Checking the change', 'Running the relevant local checks in the simulated event stream.', { command: 'npm test -- --runInBand', status: 'running' });
        add('tool.finished', root, 'Checks returned successfully', 'The sample command returned successfully; no real checks ran.', { command: 'npm test -- --runInBand', result: 'Exit 0 · sample checks passed (simulated)', status: 'finished' });
      }
      add('turn.finished', root, 'Agent turn finished', 'The agent returned its result. Task completion, approval, and merge status are separate and have not been inferred.', { result: 'Ready for the user to inspect', status: 'finished' });
    }
    return events;
  }
  function nodeFrom(event) {
    return {
      id: event.agentId, parentId: event.parentId || null,
      name: event.name || 'Agent', provider: event.provider || 'Agent',
      status: 'running', summary: event.detail,
      worktree: event.worktree || null, terminalTaskId: event.terminalTaskId || null
    };
  }
  // Provider-neutral reduction. A tool event cannot invent an agent. Delegation
  // is represented only when a subagent.started event names an observed parent.
  function applyEvent(state, event) {
    state.events.push(event);
    let node = state.agents.find(agent => agent.id === event.agentId);
    if (event.type === 'run.started' && !node) {
      node = nodeFrom(event);state.agents.push(node);state.selectedId = node.id;
    } else if (event.type === 'subagent.started' && !node && state.agents.some(agent => agent.id === event.parentId)) {
      node = nodeFrom(event);state.agents.push(node);
    }
    if (node) {
      node.summary = event.detail || node.summary;
      if (event.type === 'input.requested') node.status = 'needs-input';
      else if (['subagent.finished', 'turn.finished'].includes(event.type)) node.status = 'finished';
      else if (['subagent.failed', 'agent.failed'].includes(event.type)) node.status = 'failed';
      else if (event.type === 'input.received') node.status = 'running';
      // A failed tool is an observation, not a failed or completed agent turn.
    }
    const root = state.agents.find(agent => !agent.parentId);
    state.status = state.scenario === 'unconnected' ? 'unconnected'
      : root?.status === 'finished' ? 'finished'
      : root?.status === 'failed' ? 'failed'
      : state.agents.some(agent => agent.status === 'needs-input') ? 'needs-input' : 'running';
    state.cursor = state.events.length;
  }
  function initialState(task, scenario, total) {
    return {
      id: `run:${task.id}:${scenario}`, taskId: task.id, scenario,
      cursor: 0, total, events: [], agents: [], status: scenario === 'unconnected' ? 'unconnected' : 'running',
      selectedId: null, simulated: true, taskCompleted: false
    };
  }
  function createRun(task, scenario, seed) {
    const id = `run:${task.id}:${scenario}`, plan = replayEvents(task, scenario, id);
    const record = { task, plan, state: initialState(task, scenario, plan.length) };
    for (const event of plan.slice(0, seed)) applyEvent(record.state, event);
    runs.set(task.id, record);
    return record;
  }
  function emit(record, action) {
    const state = readOnly(record.state);
    listeners.forEach(callback => callback(state, { action, taskId: state.taskId }));
    return state;
  }
  function ensure(task) {
    const info = taskInfo(task);
    return runs.get(info.id) || createRun(info, 'parallel', 6);
  }
  function get(task) { return readOnly(ensure(task).state); }
  function configure(task, scenario = 'parallel') {
    const info = taskInfo(task), selected = scenarios.has(scenario) ? scenario : 'parallel';
    return emit(createRun(info, selected, selected === 'parallel' ? 6 : selected === 'solo' ? 3 : 1), 'configure');
  }
  function next(task) {
    const record = ensure(task);
    if (record.state.cursor >= record.plan.length) return readOnly(record.state);
    applyEvent(record.state, record.plan[record.state.cursor]);
    return emit(record, 'next');
  }
  function reset(task) {
    const record = ensure(task);
    record.state = initialState(record.task, record.state.scenario, record.plan.length);
    if (record.plan.length) applyEvent(record.state, record.plan[0]);
    return emit(record, 'reset');
  }
  function snapshot(taskId) {
    const record = runs.get(String(taskId));
    return record ? readOnly(record.state) : null;
  }
  function subscribe(callback) {
    if (typeof callback !== 'function') throw new TypeError('A run event subscriber must be a function.');
    listeners.add(callback);
    return () => listeners.delete(callback);
  }
  function clear(){runs.clear();}
  window.CanopodRunEvents = Object.freeze({ get, configure, next, reset, subscribe, snapshot, clear });
})();
