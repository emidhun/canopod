(() => {
  'use strict';
  const demo = window.CANOPOD_DEMO;
  const clone = value => JSON.parse(JSON.stringify(value));
  let tasks = clone(demo.tasks);
  const state = { screen: 'home', selected: null, filter: 'all', repo: 'all', query: '', tool: 'preview', file: 0, sidebar: false, focus: false, drafts: {}, choices: {}, reviewed: {}, theme: 'dark', presentation: 'terminal', inspector: false, immersive: false, workflowSelection: null, sessionId: null, dockPanel: null, dockLast: 'chat', dockWidth: 392, agentNavMode: 'priority', agentNavQuery: '', agentNavRepo: 'all', agentPeek: null, agentGroups: {}, layout: null, navigatorOpen: true, layoutRestore: null, terminalReturn: 'workbench', peekReturnPanel: 'chat' };
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const icons = {
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 7v2a6 6 0 0 0 6 6m6-8v2a6 6 0 0 1-6 6v2"/>',
    spark: '<path d="m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6Z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
    back: '<path d="M19 12H5m5-5-5 5 5 5"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    folder: '<path d="M3 7V5h6l2 2h10v13H3Z"/>',
    code: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-14-2 18"/>',
    browser: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 8h18m-14-3h.01m3 0h.01"/>',
    terminal: '<path d="m5 6 6 6-6 6m8 0h6"/>',
    diff: '<path d="M6 3v6m-3-3h6m6 12h6M3 13l8 8m2-18 8 8"/>',
    file: '<path d="M14 2H5v20h14V7Zm0 0v5h5M8 12h8m-8 4h6"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    play: '<path d="m7 4 14 8-14 8Z"/>',
    moon: '<path d="M20 14A9 9 0 0 1 10 4a9 9 0 1 0 10 10Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
    refresh: '<path d="M20 7v5h-5M4 17v-5h5m-4-3a8 8 0 0 1 14-3l1 6M4 12l1 6a8 8 0 0 0 14-3"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    send: '<path d="M12 20V4m-6 6 6-6 6 6"/>',
    help: '<path d="M9 8a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 4h.01"/><circle cx="12" cy="12" r="9"/>',
  };
  const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.spark}</svg>`;
  const button = (label, action, cls = 'secondary', attrs = '') => `<button type="button" class="btn ${cls}" data-action="${action}" ${attrs}>${label}</button>`;
  const statusNames = { 'needs-input': 'Needs input', running: 'Running', review: 'Ready for review', completed: 'Done', paused: 'Paused', waiting: 'Waiting' };
  const statusIcon = { 'needs-input': 'alert', running: 'clock', review: 'diff', completed: 'check', paused: 'pause', waiting: 'clock' };
  const status = t => `<span class="status ${t.status}">${icon(statusIcon[t.status])}${statusNames[t.status]}</span>`;
  const count = kind => tasks.filter(t => kind === 'all' || (kind === 'needs-input' ? needsAttention(t) : t.status === kind)).length;
  const scopedCount = kind => tasks.filter(t => (state.repo === 'all' || t.repo === state.repo) && (kind === 'all' || (kind === 'needs-input' ? needsAttention(t) : t.status === kind))).length;
  const selectedRoot = () => tasks.find(t => t.id === state.selected);
  const selected = () => selectedRoot()?.sessions?.find(t => t.id === state.sessionId) || selectedRoot();
  const needsAttention = t => t.status === 'needs-input' || t.sessions?.some(s => s.status === 'needs-input');
  const taskAttrs = t => `data-id="${t.id}"`;
  const providerMark = name => `<span class="provider-mark ${name === 'Claude Code' ? 'claude' : name === 'Gemini CLI' ? 'gemini' : ''}">${name === 'Claude Code' ? '✳' : name === 'Gemini CLI' ? '✦' : icon('code')}</span>`;
  const meta = t => `<div class="task-meta"><span>${icon('folder')}${escape(t.repo)}</span><span>${providerMark(t.provider)}${escape(t.provider)}</span><span>${escape(t.updated)}</span></div>`;
  const totals = t => ({ added: t.files.reduce((n,f) => n + f.additions, 0), removed: t.files.reduce((n,f) => n + f.deletions, 0) });
  function toast(message) {
    $('#toast').textContent = message;
    $('#toast').classList.add('visible');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => $('#toast').classList.remove('visible'), 4500);
  }
  function render() {
    tasks.forEach(t => {if(t.sessions)reconcileParallel(t);initContinuityTask(t);});
    document.querySelector('.app').classList.toggle('terminal-focus', state.immersive && state.screen === 'task' && state.presentation === 'terminal');
    document.documentElement.dataset.theme = state.theme;
    $('#topbar').innerHTML = `<div class="brand">${button(icon('menu'),'sidebar','icon-btn mobile-menu','aria-label="Toggle navigation"')}<span class="brand-mark">${icon('branch')}</span><span>canopod<span class="brand-period">.</span></span></div><div class="mode-switch" role="group" aria-label="Workspace mode">${button(`${icon('branch')} Worktrees`,'worktrees',state.screen === 'worktrees' ? 'active' : 'ghost')}${button(`${icon('spark')} Agent mode`,'home',state.screen !== 'worktrees' ? 'active' : 'ghost')}</div><div class="top-actions"><span class="prototype-tag"><span></span>Design preview</span>${button(icon(state.theme === 'dark' ? 'sun' : 'moon'),'theme','icon-btn',`aria-label="Switch to ${state.theme === 'dark' ? 'light' : 'dark'} theme"`)}${button(icon('help'),'guide','icon-btn','aria-label="Prototype guide"')}</div>`;
    renderSidebar();
    renderMain();
    $('#footer').innerHTML = `<span class="footer-left">${icon('branch')} Local workspace <span class="footer-divider">/</span> <span>${count('running')} tasks running</span></span><span>Interactive prototype · sample data</span>${button('Reset demo','reset','ghost small')}`;
  }
  function renderSidebar() {
    $('#sidebar').className = 'sidebar' + (state.sidebar ? ' open' : '');
    $('#sidebar').innerHTML = `${button(`${icon('plus')} New task <kbd>N</kbd>`,'new','primary new-task')}
      <nav aria-label="Task navigation">${button(`${icon('grid')} All tasks <span class="nav-count">${tasks.length}</span>`,'home','nav-button '+(state.screen === 'home' && state.filter === 'all' ? 'active' : ''))}${button(`${icon('alert')} Needs attention <span class="nav-count attention-count">${count('needs-input')}</span>`,'attention','nav-button '+(state.screen === 'home' && state.filter === 'needs-input' ? 'active' : ''))}</nav>
      <div class="sidebar-divider"></div><label class="nav-caption" for="repo-filter">Repository</label><select id="repo-filter" class="repo-select"><option value="all">All repositories</option>${demo.repos.map(r=>`<option ${state.repo===r?'selected':''}>${escape(r)}</option>`).join('')}</select>
      <div class="side-task-list"><div class="nav-caption">Recent tasks <span>${icon('clock')}</span></div>${tasks.filter(t=>state.repo==='all'||t.repo===state.repo).slice(0,7).map(t=>`<button type="button" class="side-task ${state.screen === 'task' && state.selected===t.id?'active':''}" data-action="open" ${taskAttrs(t)}><span class="side-status ${t.status}">${icon(statusIcon[t.status])}</span><span><span class="side-task-title">${escape(t.title)}</span><span class="side-task-meta">${escape(t.repo)} · ${statusNames[t.status]}</span></span></button>`).join('')}</div>
      <div class="sidebar-note">${icon('branch')}<div><strong>A space for every task</strong><span>Separate worktrees. One place to stay in the loop.</span></div></div>`;
  }
  function renderMain() {
    window.CanopodTerminal?.unmount();
    if (state.screen === 'task') renderTask();
    else if (state.screen === 'worktrees') renderWorktrees();
    else renderHome();
  }
  function renderHome() {
    const hasNeed = scopedCount('needs-input');
    $('#main').innerHTML = `<section class="dashboard"><div class="page-heading"><div><div class="eyebrow">Your workspace, in motion</div><h1>${state.repo==='all'?'All tasks':escape(state.repo)+' tasks'} <span class="count-inline">${scopedCount('all')}</span></h1><p>${hasNeed ? `${hasNeed} tasks need your input. Pick up where you’re needed.` : 'You’re all caught up. Keep an eye on what’s moving.'}</p></div>${button(`${icon('plus')} New task`,'new','primary')}</div>
      <div class="filters"><div class="filter-group" role="group" aria-label="Filter tasks">${[['all','All'],['running','Running'],['review','Ready for review'],['completed','Done']].map(([v,l])=>button(`${l} <span>${scopedCount(v)}</span>`,'filter','filter '+(state.filter===v?'active':''),`data-filter="${v}" aria-pressed="${state.filter===v}"`)).join('')}</div><label class="search">${icon('search')}<input id="task-search" type="search" placeholder="Search tasks…" aria-label="Search tasks" value="${escape(state.query)}"><kbd>/</kbd></label></div><div id="task-results"></div><div class="dashboard-note">${icon('info')} Every task keeps its own conversation, changes, and worktree.</div></section>`;
    renderResults();
  }
  function renderResults() {
    const visible = tasks.filter(t => (state.repo === 'all' || state.repo === t.repo) && (state.filter === 'all' || (state.filter === 'needs-input' ? needsAttention(t) : state.filter === t.status)) && `${t.title} ${t.repo} ${t.branch} ${t.provider}`.toLowerCase().includes(state.query.toLowerCase()));
    const needs = visible.filter(needsAttention);
    const other = visible.filter(t=>!needsAttention(t));
    $('#task-results').innerHTML = `${needs.length ? `<section class="attention-section"><div class="section-heading"><h2><span class="attention-dot"></span> Needs your attention <span class="muted">${needs.length}</span></h2><small>Waiting for you to continue</small></div><div class="attention-list">${needs.map(t=>`<article class="attention-row"><span class="attention-icon">${icon(t.retryCommand?'terminal':'help')}</span><div><button class="text-link task-title" data-action="open" ${taskAttrs(t)}>${escape(t.title)}</button><p class="task-summary">${escape(t.summary)}</p>${meta(t)}</div>${button(`${t.sessions?'View workflow':t.retryCommand?'Resolve blocker':'Answer question'} ${icon('arrow')}`,'open-question','secondary small',taskAttrs(t))}</article>`).join('')}</div></section>` : ''}
      ${other.length ? `<section class="active-section"><div class="section-heading"><h2>${state.filter==='all'?'Active & recent':state.filter==='running'?'In progress':state.filter==='review'?'Ready for your review':'Completed tasks'} <span class="muted">${other.length}</span></h2><small>Latest activity</small></div><div class="task-list">${other.map(t=>`<article class="task-row"><div><button class="text-link task-title" data-action="open" ${taskAttrs(t)}>${escape(t.title)}</button><p class="task-summary">${escape(t.summary)}</p>${meta(t)}</div>${status(t)}${button(`${t.status==='review'?`Review ${t.files.length} files`:t.status==='completed'?'View task':t.status==='paused'?'Resume task':'View progress'} ${icon('arrow')}`,'open','ghost small row-action',taskAttrs(t))}</article>`).join('')}</div></section>` : ''}
      ${!visible.length?`<div class="empty-state">${icon('search')}<h2>No tasks here yet</h2><p>${state.query?'Try another search or clear the filters.':'Start a task and let an agent take the first step.'}</p>${button('Clear filters','clear','secondary')}${button(`${icon('plus')} New task`,'new','primary')}</div>`:''}`;
  }
  function openTask(id, tool) {
    state.selected = id;state.sessionId=null;
    const t = selected();
    if (!t) return;
    initContinuityTask(t);state.workflowSelection=null;
    state.screen = 'task'; state.file = 0; state.focus = false; state.sidebar = false; state.presentation = 'terminal'; state.inspector = ['review','completed'].includes(t.status);
    state.tool = tool || (t.status === 'review' || t.status === 'completed' ? 'changes' : t.retryCommand && t.status === 'needs-input' ? 'terminal' : 'preview');
    if(state.tool === 'terminal') state.tool = 'preview';
    if(t.sessions){state.presentation='workflow';state.sessionId=t.sessions.find(s=>s.status==='needs-input')?.id||t.sessions[0].id;}
    if(state.layout&&Object.hasOwn(lastCombinedSessions,t.id)){
      const saved=lastCombinedSessions[t.id];
      if(saved===null||t.sessions?.some(s=>s.id===saved))state.sessionId=saved;
    }
    if(state.layout){state.presentation='terminal';state.immersive=true;state.layout='workbench';state.agentPeek=null;state.dockPanel=tool==='changes'?'changes':'chat';}
    render();
    const messages = $('#messages');
    if(messages && innerWidth > 1050) messages.scrollTop = messages.scrollHeight;
  }
  function renderSingleTask() {
    window.CanopodTerminal?.unmount();
    const t = selected();
    if(state.presentation === 'terminal') return renderTerminalTask(t);
    if(state.presentation === 'workflow') return renderWorkflow(t);
    if(state.tool === 'terminal') state.tool = 'preview';
    const action = t.status === 'running' ? button(`${icon('pause')} Pause`,'pause','secondary small') : t.status === 'paused' ? button(`${icon('play')} Resume`,'resume','primary small') : t.status==='review' ? button(`${icon('diff')} Review changes`,'show-changes','primary small') : '';
    $('#main').innerHTML = `<section class="workspace ${state.focus?'focus-tool':''}"><header class="task-header"><div class="breadcrumb">${button(`${icon('back')} All tasks`,'home','ghost small')}<span>/</span><span>${escape(t.repo)}</span><span class="spacer"></span>${presentationSwitch()}${button(`${icon('info')} Task details`,'details','ghost small')}</div><div class="task-heading"><h1>${escape(t.title)}</h1>${action}</div><div class="task-heading-meta">${status(t)}<span class="mono branch-label">${icon('branch')}${escape(t.branch)}</span></div><div class="stepper" aria-label="Task progress">${['Plan','Build','Verify','Review'].map((label,i)=>{const stage=t.status==='completed'?4:t.status==='review'?3:Math.max(0,t.steps.findIndex(s=>s.state==='current'||s.state==='blocked'));const done=i<stage;const current=i===stage;return `<div class="step ${done?'complete':''} ${current?'current':''}"><span class="step-circle">${done?icon('check'):i+1}</span><span>${label}</span>${current?`<small>${t.status==='needs-input'?'Waiting for you':t.status==='paused'?'Paused':'In progress'}</small>`:''}</div>`;}).join('')}</div></header>${continuityBar(t)}<div class="workspace-body"><section class="conversation" aria-label="Task conversation"><div class="messages" id="messages">${renderMessages(t)}</div><form id="reply-form" class="composer"><label class="sr-only" for="reply">Message the agent</label><textarea id="reply" placeholder="Add context or steer the task…" rows="2">${escape(state.drafts[t.id]||'')}</textarea><div class="composer-footer"><span>${providerMark(t.provider)} ${escape(t.provider)}<span class="muted"> · ${escape(t.model)} model</span></span><button class="btn primary icon-btn" aria-label="Send message" type="submit" ${state.drafts[t.id]?.trim()?'':'disabled'}>${icon('send')}</button></div></form><div class="composer-hint">Enter to send <span>Shift + Enter for a new line</span></div></section><aside class="workbench" aria-label="Task tools">${renderTools(t)}</aside></div></section>`;
  }

  function presentationSwitch() {
    return `<div class="terminal-view-toggle" role="group" aria-label="Task workspace view">${button(`${icon('terminal')} Terminal`,'presentation',state.presentation==='terminal'?'active':'ghost',`data-view="terminal" aria-pressed="${state.presentation==='terminal'}"`)}${button(`${icon('spark')} Chat`,'presentation',state.presentation==='conversation'?'active':'ghost',`data-view="conversation" aria-pressed="${state.presentation==='conversation'}"`)}${button(`${icon('branch')} Workflow`,'presentation',state.presentation==='workflow'?'active':'ghost',`data-view="workflow" aria-pressed="${state.presentation==='workflow'}"`)}</div>`;
  }
  function renderTerminalTask(t) {
    $('#main').innerHTML = `<section class="terminal-workspace"><header class="terminal-taskbar">${button(icon('back'),'home','icon-btn','aria-label="Back to all tasks"')}<div class="terminal-title"><h1>${escape(t.title)}</h1><div><span>${escape(t.repo)}</span><span class="mono">${icon('branch')} ${escape(t.branch)}</span></div></div><div class="terminal-task-status">${status(t)}</div><span class="spacer"></span>${presentationSwitch()}<div class="terminal-task-actions">${button(icon('browser'),'terminal-preview','icon-btn','aria-label="Open preview beside terminal" title="Preview"')}${button(icon('diff'),'show-changes','icon-btn','aria-label="Open changes beside terminal" title="Review changes"')}${button(icon('info'),'details','icon-btn','aria-label="Task details" title="Task details"')}${button(icon('expand'),'terminal-focus','icon-btn',`aria-label="${state.immersive?'Exit focus mode':'Focus terminal'}" title="Focus terminal (⌘Enter)" aria-pressed="${state.immersive}"`)}</div></header>${continuityBar(t)}${t.status==='needs-input'?`<div class="terminal-notice">${icon('alert')}<span>${escape(t.summary)}</span>${button('Answer in conversation','jump-question','ghost small')}</div>`:''}<div class="terminal-layout"><div id="terminal-host" class="terminal-host"></div>${state.inspector?`<aside class="terminal-inspector workbench" aria-label="Task tools">${renderTools(t)}</aside>`:''}</div><div class="terminal-workspace-footer"><span>${icon('terminal')} Your terminal, with task context.</span><span class="spacer"></span>${button('Keyboard shortcuts','terminal-shortcuts','ghost small')}${t.status==='running'?button(`${icon('pause')} Pause agent`,'pause','ghost small'):t.status==='paused'?button(`${icon('play')} Resume agent`,'resume','ghost small'):''}</div></section>`;
    mountTerminalTask(t);
  }
  function mountTerminalTask(t) {
    window.CanopodTerminal.mount($('#terminal-host'), t, {
      onNotice: toast,
      renderPreview: preview,
      previewURL: task => `http://localhost:${task.port || 3000}`,
      onFocus() {if(state.layout){actions['terminal-focus']();return;}state.immersive=!state.immersive;setTimeout(render,0);},
      onInspect(tool) {state.inspector=true;state.tool=tool==='changes'?'changes':'preview';if(state.immersive){setFocusDock('changes');}else renderTask();},
      onAnswer(message) {
        if(typeof message!=='string'||!message.trim()) return;
        if(t.sessions&&t.sessions.every(s=>s.status==='completed')){t.revisionPending=true;t.humanReviewed=false;}
        t.messages.push({role:'user',text:message},{role:'assistant',provider:t.provider,model:t.model,text:t.status==='waiting'?`Instruction queued: “${message}”\nThis session will start when its dependencies finish.`:`I’ve noted: “${message}”\nThis is a local demo response. No model request was sent.`});
        if(t.status==='needs-input'){t.status='running';t.summary='Continuing with your answer from the terminal.';t.testSummary='Verification in progress';t.steps=t.steps.map(step=>step.state==='blocked'?{...step,state:'current'}:step);}
        if(t.status==='review'||t.status==='completed'){t.status='running';t.summary='Working through your latest instructions.';state.reviewed[t.id]=[];}
        // Defer host rerender until xterm has finished its input handler.
        setTimeout(()=>{if(selected()?.id===t.id && state.screen==='task')render();},0);
      }
    });
  }
  function terminalShortcuts() {
    dialog('Familiar terminal controls',`<div class="terminal-shortcut-list">${[['⌘T','New terminal tab'],['⌘D','Split into side-by-side panes'],['⇧⌘D','Split into stacked panes'],['⌘W','Close the active pane'],['⌘⌥← / →','Move between panes'],['⇧⌘Enter','Maximize or restore the active pane'],['⌘1 … ⌘9','Switch terminal tabs'],['⌘F','Find in the active session'],['⌘Enter','Focus terminal workspace'],['↑ / ↓','Browse command history'],['Ctrl+C','Interrupt input'],['Ctrl+L','Clear the screen']].map(([key,label])=>`<div><span>${label}</span><kbd>${key}</kbd></div>`).join('')}</div><p class="form-note">Try <code>help</code>, <code>git status</code>, <code>git diff</code>, <code>npm test</code>, or <code>echo hello</code>. The terminal renderer is real; the shell responses are simulated locally. Tabs and buffers are kept while switching views, until the demo is reset or reloaded.</p>`,button('Back to terminal','close','primary'));
  }

  function renderMessages(t) {
    return `<div class="conversation-date">Today <span>·</span> ${escape(t.repo)} workspace</div>${t.messages.map(m=>renderAttributedMessage(t,m)).join('')}
      <details class="activity-block"><summary>${icon(t.status==='review'||t.status==='completed'?'check':'clock')} ${t.steps.filter(s=>s.state==='complete').length} steps complete <span class="muted"> · View activity</span></summary>${t.steps.map(s=>`<div class="activity-line">${icon(s.state==='complete'?'check':s.state==='blocked'?'alert':'clock')}<span>${escape(s.title)}</span><small>${s.state==='complete'?'Done':t.status==='paused'&&(s.state==='current'||s.state==='blocked')?'Paused':s.state==='blocked'?'Blocked':s.state==='current'?'In progress':'Next'}</small></div>`).join('')}</details>
      ${t.status==='needs-input'?`<section class="question-card"><div class="question-label">${icon(t.retryCommand?'alert':'help')} ${t.retryCommand?'Verification needs attention':'One decision to keep going'}</div><h3>${escape(t.question)}</h3>${t.retryCommand?`<p>This starts the preview in <span class="mono">${escape(t.branch)}</span> on port ${t.port}, then reruns the affected test.</p>`:''}<fieldset class="choices"><legend class="sr-only">Choose how to continue</legend>${(t.options||[]).map((o,i)=>`<label class="choice"><input type="radio" name="answer" value="${i}" ${state.choices[t.id]===String(i)?'checked':''}><span>${escape(o)}${i===0?'<small>Recommended</small>':''}</span></label>`).join('')}</fieldset><div class="question-actions">${button(t.retryCommand?'Continue':'Send answer','answer','primary small',state.choices[t.id]===undefined?'disabled':'')}<span class="muted">Or add your own answer below</span></div></section>`:''}
      ${t.status==='running'?`<div class="live-activity"><span class="live-dot"></span><div><strong>${escape(t.summary)}</strong><span>Working in its own worktree</span></div>${button('View output','show-terminal','ghost small')}</div>`:''}
      ${t.status==='paused'?`<div class="question-card"><div class="question-label">${icon('pause')} Task paused</div><p>Your conversation and changes are kept. Resume when you’re ready.</p>${button(`${icon('play')} Resume task`,'resume','primary small')}</div>`:''}
      ${t.status==='review'||t.status==='completed'?`<div class="review-summary"><span class="review-icon">${icon('check')}</span><div><h3>${t.status==='completed'?'Task completed':'Ready for your review'}</h3><p>${escape(t.testSummary)} · ${t.files.length} changed files</p>${t.status==='review'?button(`Review changes ${icon('arrow')}`,'show-changes','secondary small'):''}</div></div>`:''}`;
  }
  function renderTools(t) {
    const tools = [['preview','browser','Preview'],['changes','diff',`Changes <span>${t.files.length}</span>`],['files','folder','Files']];
    return `<div class="tool-tabs" role="tablist" aria-label="Task tools">${tools.map(([v,i,l])=>`<button type="button" id="tab-${v}" class="tool-tab ${state.tool===v?'active':''}" data-action="tool" data-tool="${v}" role="tab" aria-selected="${state.tool===v}" aria-controls="tool-panel">${icon(i)}${l}</button>`).join('')}${button(icon(state.presentation==='terminal'?'close':'expand'),'focus','icon-btn expand-tool',`aria-label="${state.presentation==='terminal'?'Close tools':state.focus?'Restore split view':'Expand tool panel'}" aria-pressed="${state.focus}"`)}</div><div id="tool-panel" role="tabpanel" aria-labelledby="tab-${state.tool}" class="tool-panel">${toolContent(t)}</div>`;
  }
  function toolContent(t) {
    const f = t.files[state.file] || t.files[0];
    const n = totals(t);
    if(state.tool==='preview'&&state.presentation==='terminal')return `<div class="empty-state">${icon('browser')}<h2>Web preview</h2><p>Open this worktree’s app alongside your terminal tabs.</p>${button('Open web preview','terminal-preview','secondary small')}</div>`;
    if (!f && (state.tool === 'changes' || state.tool === 'files')) return `<div class="empty-state">${icon('file')}<h2>No changes yet</h2><p>Files will appear here when the agent starts making changes.</p></div>`;
    if (state.tool === 'changes') return `<div class="tool-toolbar"><strong>${t.files.length} changed files</strong><span class="green">+${n.added}</span><span class="red">−${n.removed}</span><span class="spacer"></span><span class="muted">Illustrative diff</span></div><div class="file-tabs">${t.files.map((f,i)=>button(`${icon('file')}${escape(f.path.split('/').pop())}${state.reviewed[t.id]?.includes(i)?icon('check'):''}`,'file','file-tab '+(state.file===i?'active':''),`data-file="${i}"`)).join('')}</div><div class="tool-content"><div class="diff-path mono">${escape(f.path)}</div><div class="diff-heading">@@ ${f.before.length?'Update existing behavior':'New file'} @@</div><div class="code-view">${f.before.map((l,i)=>`<div class="code-line removed"><span class="line-no">${i+1}</span><span>−</span><code>${escape(l)||' '}</code></div>`).join('')}${f.after.map((l,i)=>`<div class="code-line added"><span class="line-no">${i+1}</span><span>+</span><code>${escape(l)||' '}</code></div>`).join('')}</div>${t.status==='review'?`<div class="file-review">${button(`${icon('check')}${state.reviewed[t.id]?.includes(state.file)?'File reviewed':'Mark file reviewed'}`,'review-file','secondary small',state.reviewed[t.id]?.includes(state.file)?'disabled':'')}</div>`:''}</div>${t.status==='review'?`<div class="tool-footer"><span class="muted">${(state.reviewed[t.id]||[]).length} of ${t.files.length} files reviewed</span>${button('Finish review','finish-review','primary small',(state.reviewed[t.id]||[]).length===t.files.length?'':'disabled')}</div>`:t.status==='completed'?`<div class="tool-footer green">${icon('check')} Reviewed · worktree kept</div>`:`<div class="tool-footer muted">${icon('info')} Changes may update while the agent is working.</div>`}`;
    if (state.tool === 'files') return `<div class="tool-toolbar"><strong>Files in this task</strong><span class="spacer"></span><span class="muted">${t.files.length} changed</span></div><div class="tool-content file-list">${t.files.map((f,i)=>`<button class="file-button" data-action="file-open" data-file="${i}">${icon('file')}<span><strong>${escape(f.path.split('/').pop())}</strong><small>${escape(f.path.split('/').slice(0,-1).join('/'))}</small></span><span class="green">+${f.additions}</span>${icon('arrow')}</button>`).join('')}<p class="form-note">Select a file to inspect its changes.</p></div>`;
    return `<div class="tool-toolbar preview-url">${icon('browser')}<span class="mono">localhost:${t.port}</span><span class="spacer"></span><span class="badge">Sample preview</span></div><div class="tool-content preview-content">${preview(t)}</div><div class="tool-footer"><span>${t.retryCommand&&t.status==='needs-input'?'<span class="amber">Preview stopped</span>':'<span class="green">●</span> Preview available'}</span><span class="muted">Isolated worktree</span></div>`;
  }
  function preview(t) {
    if (t.retryCommand&&t.status==='needs-input') return `<div class="preview-offline">${icon('browser')}<h3>Preview is offline</h3><p>The agent needs the preview server to verify its changes.</p>${button('Resolve blocker','jump-question','secondary small')}</div>`;
    if (t.id==='export-scope'||t.id==='table-tests'||t.parentId==='parallel-export'||t.id==='parallel-export') return `<div class="mini-app"><header><span class="mini-logo">T</span><strong>ToolJet</strong><span class="spacer"></span><span>Workspace</span></header><div class="mini-page"><div class="mini-breadcrumb">Applications / Customer directory</div><div class="mini-title"><h2>Customers</h2>${button('Export CSV','sample-export','mini-btn')}</div><p>Manage your customer directory.</p><div class="mini-table"><div><b>Name</b><b>Company</b><b>Status</b></div>${[['Alex Morgan','Acme Inc.'],['Sam Rivera','Linear Labs'],['Jamie Chen','Orbit'],['Jordan Lee','Northstar']].map(([n,c])=>`<div><span>${n}</span><span>${c}</span><span class="mini-status">Active</span></div>`).join('')}</div><small>4 customers · All rows shown</small></div></div>`;
    if (t.id==='settings-theme') return `<div class="mini-app mini-dark"><header><span class="mini-logo">T</span><strong>ToolJet</strong><span class="spacer"></span><span>Settings</span></header><div class="mini-page"><div class="mini-breadcrumb">Workspace / Settings</div><h2>Make it feel like you.</h2><p>Choose how your workspace looks.</p><div class="mini-settings-row"><div><strong>Appearance</strong><span>Use the theme that works for you.</span></div><select aria-label="Sample app appearance" id="sample-theme"><option>Dark</option><option>Light</option><option>System</option></select></div><label class="mini-label">Workspace name<input aria-label="Sample workspace name" value="My workspace"></label><div class="mini-settings-row"><div><strong>Compact view</strong><span>Fit more into your workspace.</span></div><input type="checkbox" aria-label="Sample compact view" checked></div><small>Your saved appearance stays yours.</small></div></div>`;
    return `<div class="mini-app mini-canopod"><header><span class="mini-logo">${icon('branch')}</span><strong>canopod.</strong><span class="spacer"></span><span>Worktrees</span></header><div class="mini-page"><div class="mini-breadcrumb">Canopod / Worktrees</div><h2>${t.id==='service-errors'?'Everything in its place.':'Find your next branch.'}</h2><p>${t.id==='service-errors'?'Your services, ready when you are.':'A little less searching. A little more building.'}</p>${t.id==='service-errors'?`<div class="mini-service"><span><b>Frontend</b><small>Port 1420 · Healthy</small></span><span class="mini-status">Running</span></div><div class="mini-service"><span><b>API server</b><small>Port is already in use</small></span>${button('Retry service','sample-retry','mini-btn')}</div>`:`<label class="mini-search">${icon('search')}<input id="sample-search" placeholder="Find a branch…" aria-label="Sample branch search"></label><div id="sample-branches">${['main','feat/worktree-search','fix/service-recovery'].map((b,i)=>`<div class="mini-branch" data-branch="${b}">${icon('branch')}<span>${b}</span><span class="spacer"></span><small>${i===0?'Default':'Ready'}</small></div>`).join('')}<p id="sample-empty" hidden>No branches match your search.</p></div>`}</div></div>`;
  }
  function renderWorktrees() {
    $('#main').innerHTML = `<section class="dashboard"><div class="page-heading"><div><div class="eyebrow">Workspace mode</div><h1>Worktrees</h1><p>The same workspaces, organized by branch.</p></div>${button(`${icon('spark')} Go to Agent mode`,'home','primary')}</div><div class="mode-note">${icon('info')} This screen demonstrates switching modes. The full worktree manager stays in the existing app.</div><div class="task-list">${tasks.map(t=>`<article class="task-row"><div><div class="task-title mono">${icon('branch')} ${escape(t.branch)}</div><p class="task-summary">${escape(t.repo)} · ${escape(t.title)}</p></div>${status(t)}${button('Open task '+icon('arrow'),'open','ghost small',taskAttrs(t))}</article>`).join('')}</div></section>`;
  }
  let dialogTrigger;
  function dialog(title, body, footer = '', subtitle = '') {
    const modal = $('#dialog');modal.classList.remove('command-palette'); dialogTrigger = document.activeElement;
    modal.innerHTML = `<header class="modal-header"><div><h2 id="dialog-title">${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div>${button(icon('close'),'close','icon-btn','aria-label="Close dialog"')}</header><div class="modal-body">${body}</div>${footer?`<footer class="modal-footer">${footer}</footer>`:''}`;
    modal.setAttribute('aria-labelledby','dialog-title');
    modal.showModal();
  }
  function closeDialog() { $('#dialog').close(); if(dialogTrigger?.isConnected) dialogTrigger.focus(); }
  function newTask(seed = '') {
    dialog('What would you like to work on?',`<form id="new-task-form"><label class="field" for="task-prompt">Describe the task<textarea id="task-prompt" name="prompt" rows="4" placeholder="e.g. Add a search to the worktree sidebar…" required autofocus>${escape(seed)}</textarea></label><div class="prompt-ideas">${['Fix a bug','Build a feature','Review code'].map(s=>button(s,'idea','ghost small',`data-idea="${s}"`)).join('')}</div><div class="field-grid"><label class="field" for="task-repo">Repository<select id="task-repo" name="repo">${demo.repos.map(r=>`<option ${state.repo===r?'selected':''}>${r}</option>`).join('')}</select></label><label class="field" for="task-provider">Agent<select id="task-provider" name="provider">${demo.providers.map(r=>`<option>${r}</option>`).join('')}</select></label></div><div class="isolation-note">${icon('branch')}<div><strong>Starts in a new, isolated worktree</strong><span>Your current branch and running tasks stay as they are.</span></div></div><details class="advanced"><summary>Advanced options ${icon('down')}</summary><div class="field-grid"><label class="field" for="base-branch">Base branch<select id="base-branch" name="base"><option>main</option><option>develop</option></select></label><label class="field" for="task-approach">Approach<select id="task-approach" name="approach"><option>Build and verify</option><option>Plan first</option><option>Review only</option></select></label></div><p class="form-note">Uses the repository’s saved setup and the agent’s default model.</p></details></form>`,`${button('Cancel','close','secondary')}<button class="btn primary" type="submit" form="new-task-form">${icon('spark')} Start task</button>`,'Give the agent a clear outcome. You can steer it as it works.');
    $('#task-prompt').focus();
  }
  function details() {
    const t = selected();
    initContinuityTask(t);
    dialog('Task details',`<dl class="detail-list"><dt>Task</dt><dd>${escape(t.title)}</dd><dt>Repository</dt><dd>${escape(t.repo)}</dd><dt>Worktree</dt><dd class="mono">${escape(t.branch)}</dd><dt>Agent</dt><dd>${escape(t.provider)} · ${escape(t.model)} model</dd><dt>Status</dt><dd>${status(t)}</dd><dt>Preview</dt><dd class="mono">localhost:${t.port}</dd><dt>Verification</dt><dd>${escape(t.testSummary)}</dd><dt>Context used</dt><dd>${t.contextUsed}% <span class="muted">of the agent’s context window</span></dd></dl><p class="form-note">Context is conversation capacity, not task completion.</p>`,button('Done','close','primary'));
  }
  function guide() {
    dialog('A calmer way to work with agents',`<div class="guide-list"><div><span>01</span><div><h3>Start with the outcome</h3><p>Tasks are the main unit. The agent and worktree stay attached to the task.</p></div></div><div><span>02</span><div><h3>Know when you’re needed</h3><p>Questions and blockers surface first, with a clear next action.</p></div></div><div><span>03</span><div><h3>Keep the terminal in your hands</h3><p>Agent and shell sessions share a terminal workspace. Use tabs, splits, and familiar keyboard shortcuts; open conversation or tools when needed.</p></div></div><div><span>04</span><div><h3>Review before finishing</h3><p>Inspect each changed file, request a revision, or mark the task done.</p></div></div></div><p class="form-note">This prototype runs locally with fictional data. Messages, tests, and worktrees are simulated. Changes last until you reset or reload.</p>`,`${button('Try an empty workspace','empty-demo','secondary')}${button('Explore the prototype','close','primary')}`);
  }
  function refreshTask(scroll = false) {
    render();
    if(scroll && $('#messages')) $('#messages').scrollTop = $('#messages').scrollHeight;
  }
  function finishChecks() {
    const t = selected();
    t.status='review'; t.summary='Checks passed. The changes are ready for you.'; t.testSummary='18 checks passed · simulated';
    t.steps=t.steps.map((s,i)=>({...s,state:i===3?'current':'complete'}));
    t.messages.push({role:'assistant',text:'The simulated checks passed. Review the changed files when you’re ready. Your worktree stays available.'});
    state.tool='changes'; refreshTask(true); toast('Demo checks passed. Ready for review.');
  }
  const actions = {
    home() {state.screen='home';state.filter='all';state.repo='all';state.sidebar=false;render();},
    worktrees(){state.screen='worktrees';state.sidebar=false;render();},
    attention(){state.screen='home';state.repo='all';state.filter='needs-input';state.query='';state.sidebar=false;render();},
    sidebar(){state.sidebar=!state.sidebar;renderSidebar();},
    theme(){state.theme=state.theme==='dark'?'light':'dark';render();},
    new(){newTask();}, guide,
    reset(){window.CanopodTerminal?.reset();tasks=clone(demo.tasks);Object.assign(state,{screen:'home',selected:null,filter:'all',query:'',repo:'all',drafts:{},choices:{},reviewed:{},sessionId:null,immersive:false,inspector:false});render();toast('Demo reset to its starting state.');},
    'empty-demo'(){closeDialog();window.CanopodTerminal?.reset();tasks=[];state.screen='home';state.filter='all';state.query='';render();toast('Empty workspace. Start a task or reset the demo.');},
    open(b){openTask(b.dataset.id);},
    'open-question'(b){openTask(b.dataset.id);if(state.layout){state.presentation='terminal';state.layout=selectedRoot()?.sessions?'workflow':'workbench';state.dockPanel=state.layout==='workflow'?'workflow':'chat';state.dockLast='chat';}else if(!selectedRoot()?.sessions)state.presentation='conversation';render();},
    'presentation'(b){state.presentation=b.dataset.view;render();},
    'terminal-inspector'(){state.inspector=!state.inspector;render();},
    'terminal-preview'(){state.tool='preview';state.inspector=true;renderTask();},
    'terminal-focus'(){state.immersive=!state.immersive;render();},
    'terminal-shortcuts'(){terminalShortcuts();},
    filter(b){state.filter=b.dataset.filter;renderMain();},
    clear(){state.filter='all';state.repo='all';state.query='';render();},
    tool(b){state.tool=b.dataset.tool;$('.workbench').innerHTML=renderTools(selected());$('#tab-'+state.tool).focus();},
    focus(){if(state.presentation==='terminal'){state.inspector=false;renderTask();}else{state.focus=!state.focus;renderTask();}},
    file(b){state.file=Number(b.dataset.file);$('.workbench').innerHTML=renderTools(selected());document.querySelector(`[data-action="file"][data-file="${state.file}"]`)?.focus();},
    'file-open'(b){state.file=Number(b.dataset.file);state.tool='changes';$('.workbench').innerHTML=renderTools(selected());document.querySelector(`[data-action="file"][data-file="${state.file}"]`)?.focus();},
    'show-changes'(){state.tool='changes';if(state.presentation!=='conversation'){state.presentation='terminal';state.inspector=true;render();}else{$('.workbench').innerHTML=renderTools(selected());}$('.workbench').scrollIntoView({block:'nearest'});},
    'show-terminal'(){state.presentation='terminal';state.inspector=false;render();},
    'jump-question'(){state.presentation='conversation';state.focus=false;render();$('.question-card')?.scrollIntoView({block:'center'});},
    pause(){const t=selected();t.previousSummary=t.summary;t.status='paused';t.summary='Paused by you. Ready to resume.';refreshTask(true);},
    resume(){const t=selected();t.status='running';t.summary=t.previousSummary||'Continuing with your latest instructions.';refreshTask(true);},
    answer(){const t=selected();const v=Number(state.choices[t.id]);if(state.choices[t.id]===undefined)return;t.messages.push({role:'user',text:t.options[v]});t.status=(t.retryCommand||t.approach==='Plan first')&&v===1?'paused':'running';t.summary=t.status==='paused'?'Paused by you. Ready to resume.':t.retryCommand?'Preview started. Rerunning the table-selection spec.':'Applying your choice and checking the result.';t.testSummary=t.status==='paused'?'Verification paused':'Verification in progress';t.steps=t.steps.map(s=>s.state==='blocked'?{...s,state:'current'}:s);t.messages.push({role:'assistant',text:t.status==='paused'?'I’ve kept this task paused, with its changes and output available.':t.retryCommand?'In this demo, the preview is back up and verification is running. You can follow the result in Terminal.':`I’ll continue with “${t.options[v]}” and check the behavior before handing this back for review.`});if(t.retryCommand){state.presentation='terminal';state.inspector=false;state.tool='preview';}refreshTask(true);toast(t.status==='paused'?'Task paused.':'Answer sent. The agent can continue.');},
    checks:finishChecks,
    'review-file'(){const t=selected();const seen=state.reviewed[t.id]||[];if(!seen.includes(state.file))seen.push(state.file);state.reviewed[t.id]=seen;if(state.file<t.files.length-1)state.file++;$('.workbench').innerHTML=renderTools(t);document.querySelector(seen.length===t.files.length?'[data-action="finish-review"]':'[data-action="review-file"]')?.focus();},
    'finish-review'(){const t=selected();if((state.reviewed[t.id]||[]).length!==t.files.length)return;dialog('Finish this task?',`<div class="finish-icon">${icon('check')}</div><h3>${escape(t.title)}</h3><p>You’ve reviewed all ${t.files.length} changed files.</p><div class="isolation-note">${icon('branch')}<div><strong>Keep the worktree</strong><span>Marking done keeps your branch and changes available. It does not merge or delete anything.</span></div></div>`,`${button('Keep reviewing','close','secondary')}${button('Mark task done','complete','primary')}`);},
    complete(){const t=selected();t.status='completed';t.summary='Reviewed and marked done. The worktree is still available.';t.steps=t.steps.map(s=>({...s,state:'complete'}));closeDialog();refreshTask();toast('Task marked done. Worktree kept.');},
    details, close:closeDialog,
    idea(b){const ideas={'Fix a bug':'Fix the issue where ','Build a feature':'Add the ability to ','Review code':'Review the changes for '};$('#task-prompt').value=ideas[b.dataset.idea];$('#task-prompt').focus();},
    'sample-export'(){toast('Sample preview: CSV export follows the row selection you choose.');},
    'sample-retry'(b){b.textContent='Running';b.disabled=true;toast('Sample preview: service recovered. No service was started.');}
  };
  document.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(!b||b.disabled)return;actions[b.dataset.action]?.(b);});
  document.addEventListener('input',e=>{
    if(e.target.id==='task-search'){state.query=e.target.value;renderResults();}
    if(e.target.id==='reply'){state.drafts[selected().id]=e.target.value;$('#reply-form button').disabled=!e.target.value.trim();}
    if(e.target.id==='sample-search'){const app=e.target.closest('.mini-app');let shown=0;app.querySelectorAll('[data-branch]').forEach(b=>{b.hidden=!b.dataset.branch.includes(e.target.value.toLowerCase());if(!b.hidden)shown++;});app.querySelector('#sample-empty').hidden=shown>0;}
  });
  document.addEventListener('change',e=>{
    if(e.target.id==='repo-filter'){state.repo=e.target.value;state.screen='home';render();}
    if(e.target.name==='answer'){state.choices[selected().id]=e.target.value;document.querySelector('[data-action="answer"]').disabled=false;}
    if(e.target.id==='sample-theme'){const isDark=e.target.value==='Dark'||e.target.value==='System'&&state.theme==='dark';e.target.closest('.mini-app').classList.toggle('mini-dark',isDark);}
  });
  document.addEventListener('submit',e=>{
    if(e.target.id==='reply-form'){e.preventDefault();const t=selected();const message=$('#reply').value.trim();if(!message)return;if(['needs-input','review','completed'].includes(t.status)){t.status='running';t.summary='Working through your latest instructions.';t.testSummary='Verification pending after your message';state.reviewed[t.id]=[];t.steps=t.steps.map((step,i)=>({...step,state:i<2?'complete':i===2?'current':'pending'}));}t.messages.push({role:'user',text:message},{role:'assistant',text:'I’ve added this to the task context. In the connected app, the agent would use it to guide its next step.'});const added=t.messages.slice(-2);added.forEach(m=>{if(m.role==='assistant'){m.provider=t.provider;m.model=t.model;}window.CanopodTerminal.appendConversation(t.id,{provider:m.role==='user'?'You':t.provider,model:t.model,text:m.text,kind:m.role});});state.drafts[t.id]='';refreshTask(true);toast('Message added to the demo conversation.');}
    if(e.target.id==='new-task-form'){e.preventDefault();const form=new FormData(e.target);const prompt=form.get('prompt').trim();if(!prompt)return;const repo=form.get('repo'),provider=form.get('provider');const branch='agent/'+(prompt.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,38).replace(/-$/,'').replace(/^-/, '')||'task-'+Date.now());const id='task-'+Date.now();tasks.unshift({id,title:prompt.length>68?prompt.slice(0,65)+'…':prompt,repo,branch,provider,model:'Default',status:'running',updated:'Just now',summary:form.get('approach')==='Plan first'?'Preparing a plan for your review.':'Reading the task and workspace context.',prompt,steps:[{title:'Understand the task and repository',state:'current'},{title:'Prepare a plan',state:'pending'},{title:'Make and verify changes',state:'pending'},{title:'Review the result',state:'pending'}],files:[],messages:[{role:'user',text:prompt},{role:'assistant',text:`I’ll ${form.get('approach')==='Review only'?'review the code':form.get('approach')==='Plan first'?'prepare a plan first':'start by reading the relevant code'} in ${repo}, using ${form.get('base')} as the base branch. This prototype shows the flow; it does not create a real worktree or start an agent.`}],port:1430+tasks.length,contextUsed:0,testSummary:'Not started'});const created=tasks[0];created.approach=form.get('approach');if(created.approach==='Plan first'){created.status='needs-input';created.summary='A short plan is ready for your approval.';created.steps[0].state='blocked';created.question='I’ll inspect the existing behavior, make the smallest focused change, and verify it before review. Start with this plan?';created.options=['Approve plan and start','Keep planning'];created.messages[1].text='Here is a proposed plan for this demo: inspect the relevant code, agree on the expected behavior, implement the change, then run focused checks. You can approve it or suggest a different approach.';}closeDialog();openTask(id,'terminal');toast('Demo task started in its own workspace.');}
  });
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented || e.__canopodTerminalHandled || $('#dialog').open) return;
    if(state.screen==='task' && state.presentation==='terminal'){
      if(e.metaKey && e.key==='Enter' && !e.shiftKey && !e.target.closest('.focus-dock,.focus-rail') && (!e.target.closest('input,textarea,select')||e.target.closest('.xterm'))){e.preventDefault();actions['terminal-focus']();return;}
      if(window.CanopodTerminal?.handleShortcut(e)) return;
    }
    if(e.target.id==='reply'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('#reply-form').requestSubmit();return;}
    if(e.target.closest('input,textarea,select')||$('#dialog').open)return;
    if(e.key==='n'&&!e.metaKey&&!e.ctrlKey){e.preventDefault();newTask();}
    if(e.key==='/'){e.preventDefault();if(state.screen!=='home'){state.screen='home';render();}$('#task-search').focus();}
    if(e.key==='Escape'&&state.sidebar){state.sidebar=false;renderSidebar();}
    const tab=e.target.closest('[role="tab"]');
    if(tab?.dataset.action==='tool'&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const list=['preview','changes','files'];let idx=list.indexOf(state.tool);idx=e.key==='Home'?0:e.key==='End'?2:(idx+(e.key==='ArrowRight'?1:2))%3;state.tool=list[idx];$('.workbench').innerHTML=renderTools(selected());$('#tab-'+state.tool).focus();}
  });
  $('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog();}});
    const workflowNames = ['Plan', 'Build', 'Verify', 'Review'];
  const workflowDescriptions = ['Understand the task and agree on an approach.', 'Make the changes in this worktree.', 'Check behavior and collect verification results.', 'Inspect the changes before handing them back to you.'];
  function initContinuityTask(t) {
    t.messages.forEach(m => { if(m.role==='assistant'&&!m.provider){m.provider=t.provider;m.model=t.model||'Default';} });
    t.handoffs ||= [];
    if(!t.workflow) {
      const done = ['review','completed'].includes(t.status);
      const idx = Math.max(0,t.steps.findIndex(s=>s.state==='current'||s.state==='blocked'));
      t.workflow=workflowNames.map((label,i)=>({id:'stage-'+i,label,provider:i===3&&t.provider!=='Claude Code'?'Claude Code':t.provider,model:t.model||'Default',description:workflowDescriptions[i],status:done||i<idx?'complete':i===idx?(t.status==='needs-input'?'blocked':t.status==='paused'?'paused':'active'):'queued'}));
    } else {
      if(['review','completed'].includes(t.status)) t.workflow.forEach(s=>s.status='complete');
      else {
        const current=t.workflow.find(s=>['active','blocked','paused'].includes(s.status));
        if(current) current.status=t.status==='needs-input'?'blocked':t.status==='paused'?'paused':'active';
        else if(t.status==='running') {const idx=Math.max(0,t.steps.findIndex(s=>s.state==='current'));t.workflow.forEach((s,i)=>s.status=i<idx?'complete':i===idx?'active':'queued');}
      }
    }
  }
  function renderAttributedMessage(t,m) {
    if(m.role==='handoff') return `<article class="message handoff"><div class="handoff-message-title">${icon('arrow')}<strong>${escape(m.text)}</strong></div><details><summary>Task context carried forward</summary><p>${escape(m.contextSummary||'').replace(/\n/g,'<br>')}</p></details></article>`;
    const provider=m.provider||t.provider,model=m.model||t.model;
    return `<article class="message ${m.role}"><div class="message-author"><span class="avatar ${m.role}">${m.role==='user'?'M':providerMark(provider)}</span><strong>${m.role==='user'?'You':escape(provider)}</strong><span>${m.role==='user'?'Task context':escape(model)}</span></div><div class="message-content">${escape(m.text).replace(/\n/g,'<br>')}</div></article>`;
  }
  function activeStage(t) {return t.workflow.findIndex(s=>['active','blocked','paused'].includes(s.status));}
  function baseTaskContext(t) {
    if(t.contextSummary) {const updates=t.messages.slice(t.contextSummaryAt??t.messages.length).filter(m=>m.role==='user');return t.contextSummary+(updates.length?'\n\nNew instructions since this summary:\n'+updates.map(m=>'• '+m.text).join('\n'):'');}
    const decisions=t.messages.filter(m=>m.role==='user').slice(1).slice(-3).map(m=>m.text);
    return `Goal: ${t.prompt}\n\nProgress: ${t.summary}\n\nWorkspace: ${t.repo} / ${t.branch}\nChanges: ${t.files.length} files.\nVerification: ${t.testSummary}\n${decisions.length?'\nDecisions and instructions:\n'+decisions.map(d=>'• '+d).join('\n')+'\n':''}\nNext: ${t.status==='needs-input'?t.question:t.workflow.find(s=>['active','blocked','paused'].includes(s.status))?.description||'Review the result and decide the next step.'}`;
  }
  function continuityBar(t) {
    return `<div class="task-continuity-bar"><button type="button" class="agent-picker" data-action="change-agent" aria-label="Change agent">${providerMark(t.provider)}<strong>${escape(t.provider)}</strong>${icon('down')}</button><button type="button" class="model-picker" data-action="change-agent" aria-label="Change model"><span class="muted">Model</span> ${escape(t.model||'Default')}${icon('down')}</button><span class="continuity-divider"></span>${button(`${icon('check')} Task context`,'task-context','context-link','aria-label="View shared task context"')}<span class="context-count">${t.messages.length} messages · ${t.files.length} files</span><span class="spacer"></span><span class="stage-progress">${t.workflow.filter(s=>s.status==='complete').length}/${t.workflow.length} stages</span></div>`;
  }
  function providerOptions(value) {return demo.providers.map(p=>`<option ${p===value?'selected':''}>${escape(p)}</option>`).join('');}
  function handoffDialog(targetStage = null) {
    const t=selected(); initContinuityTask(t);
    const next=targetStage===null?null:t.workflow[targetStage];
    const summary=taskContext(t)+(next?`\n\nNext stage: ${next.label}. ${next.description}`:'');
    dialog(next?`Hand off to ${next.label.toLowerCase()}`:'Change agent or model',`<form id="handoff-form"><input type="hidden" name="stage" value="${targetStage===null?'':targetStage}"><div class="handoff-route"><span>${providerMark(t.provider)} ${escape(t.provider)} <small>${escape(t.model)}</small></span>${icon('arrow')}<span id="handoff-target">${escape(next?.provider||t.provider)}</span></div><div class="field-grid"><label class="field" for="handoff-provider">Agent<select id="handoff-provider" name="provider">${providerOptions(next?.provider||t.provider)}</select></label><label class="field" for="handoff-model">Model<input id="handoff-model" name="model" value="${escape(next?.model||t.model||'Default')}" placeholder="Default or model name" required></label></div><p class="form-note">Use Default, or the name of a model available to the selected agent. This prototype simulates the change.</p><div class="context-checklist"><div>${icon('check')}<span>Same task and worktree</span><strong>${escape(t.branch)}</strong></div><div>${icon('check')}<span>Conversation and decisions kept</span><strong>${t.messages.length} messages</strong></div><div>${icon('check')}<span>Changes and verification carried forward</span><strong>${t.files.length} files</strong></div><div>${icon('check')}<span>Shell tabs and scrollback stay open</span></div></div><label class="field handoff-context" for="handoff-summary">Context for the next agent<textarea id="handoff-summary" name="summary" rows="7" required>${escape(summary)}</textarea></label><details class="advanced"><summary>What gets carried forward?</summary><p class="form-note">Canopod keeps the full task record and hands over this summary, relevant conversation, file changes, and verification state. Provider-specific internal state is not transferable.</p><p class="form-note">The outgoing agent is checkpointed before the next agent starts editing this worktree.</p></details><p id="handoff-error" class="red" role="alert"></p></form>`,`${button('Cancel','close','secondary')}<button type="submit" form="handoff-form" class="btn primary">${icon('arrow')} ${next?'Start '+next.label.toLowerCase():'Continue with this agent'}</button>`,next?'The next stage picks up the same task, with its context.':'Keep your task moving without starting the conversation over.');
  }
  function commitHandoff(form) {
    const t=selected();const data=new FormData(form),provider=data.get('provider'),model=data.get('model').trim(),summary=data.get('summary').trim();
    const stage=data.get('stage')===''?null:Number(data.get('stage'));
    if(!model||!summary){$('#handoff-error').textContent='Add a model and handoff summary to continue.';return;}
    if(stage===null&&provider===t.provider&&model===t.model){$('#handoff-error').textContent='Choose a different agent or model.';return;}
    const event={id:'handoff-'+Date.now(),fromProvider:t.provider,fromModel:t.model,toProvider:provider,toModel:model,summary,stage:stage===null?t.workflow[activeStage(t)]?.label:t.workflow[stage].label};
    t.handoffs.push(event);t.contextSummary=summary;
    t.messages.push({role:'handoff',provider,model,fromProvider:event.fromProvider,fromModel:event.fromModel,text:`${event.fromProvider} · ${event.fromModel} → ${provider} · ${model}`,contextSummary:summary});
    t.contextSummaryAt=t.messages.length;
    t.provider=provider;t.model=model;
    if(stage!==null){t.workflow.forEach((s,i)=>s.status=i<stage?'complete':i===stage?'active':'queued');t.steps=t.steps.map((s,i)=>({...s,state:i<stage?'complete':i===stage?'current':'pending'}));t.status='running';t.summary=`${provider} is working on ${t.workflow[stage].label.toLowerCase()}.`;t.updated='Just now';}
    const current=stage===null?activeStage(t):stage;if(current>=0){t.workflow[current].provider=provider;t.workflow[current].model=model;}
    window.CanopodTerminal.notifyHandoff(t.id,event);
    state.workflowSelection=current>=0?current:3;closeDialog();render();toast(`Context carried forward to ${provider} · ${model}.`);
  }
  function contextDialog() {
    const t=selected();
    dialog('Context stays with this task',`<div class="context-stats"><div><strong>${t.messages.length}</strong><span>Messages</span></div><div><strong>${t.files.length}</strong><span>Changed files</span></div><div><strong>${t.handoffs.length}</strong><span>Handoffs</span></div></div><label class="field" for="context-summary">Shared task summary<textarea id="context-summary" rows="9">${escape(taskContext(t))}</textarea></label><p class="form-note">This task record is shared across terminal, chat, and workflow. Updating the summary changes what the next agent receives.</p><div class="context-history"><h3>Agent history</h3><div class="context-event">${providerMark(t.messages.find(m=>m.role==='assistant')?.provider||t.provider)}<span>Task started with ${escape(t.messages.find(m=>m.role==='assistant')?.provider||t.provider)}</span></div>${t.handoffs.map(e=>`<div class="context-event">${icon('arrow')}<span>${escape(e.fromProvider)} · ${escape(e.fromModel)} → <strong>${escape(e.toProvider)} · ${escape(e.toModel)}</strong><small>${escape(e.stage||'Current stage')} · task context carried forward</small></span></div>`).join('')}</div>`,`${button('Close','close','secondary')}${button('Save task summary','save-context','primary')}`,'The task keeps its history while agents and models change.');
  }
  function workflowDialog() {
    const t=selected();
    dialog('Configure the workflow',`<form id="workflow-form"><div class="workflow-stage-fields">${t.workflow.map((s,i)=>`<fieldset class="workflow-stage-field"><legend><span>${i+1}</span>${s.label}<small>${s.status==='complete'?'Completed':i===activeStage(t)?'Current stage':'Upcoming'}</small></legend><div class="field-grid"><label class="field">Agent<select name="provider-${i}" ${s.status==='complete'||i===activeStage(t)?'disabled':''}>${providerOptions(s.provider)}</select></label><label class="field">Model<input name="model-${i}" value="${escape(s.model)}" ${s.status==='complete'||i===activeStage(t)?'disabled':''} required></label></div></fieldset>`).join('')}</div><p class="form-note">Configure upcoming stages here. Use Change agent on the current stage to make a handoff with context. Completed stages keep their original attribution.</p></form>`,`${button('Cancel','close','secondary')}<button type="submit" form="workflow-form" class="btn primary">Save workflow</button>`,'Assign the agent and model that fits each stage.');
  }
  function stageLabel(s) {return ({complete:'Complete',active:'Working',blocked:'Needs input',paused:'Paused',queued:'Up next'})[s.status];}
  function workflowDetails(t) {
    const idx=state.workflowSelection===null?Math.max(0,activeStage(t)):Math.min(3,state.workflowSelection);
    const s=t.workflow[idx];const current=activeStage(t);const active=idx===current;
    return `<div class="flow-inspector-title"><span class="eyebrow">Stage ${idx+1} of ${t.workflow.length}</span><h2>${s.label}</h2><span class="status ${s.status==='complete'?'completed':s.status==='blocked'?'needs-input':s.status==='active'?'running':'paused'}">${stageLabel(s)}</span></div><p class="flow-description">${s.description}</p><dl class="flow-facts"><dt>Agent</dt><dd>${providerMark(s.provider)} ${escape(s.provider)}</dd><dt>Model</dt><dd>${escape(s.model)}</dd><dt>Worktree</dt><dd class="mono">${escape(t.branch)}</dd><dt>Receives</dt><dd>Task brief, decisions, conversation, code changes, and verification state.</dd></dl><div class="flow-context-note">${icon('check')}<span>${idx?'Picks up the context from '+t.workflow[idx-1].label.toLowerCase()+'.':'Starts from your task brief and workspace context.'}</span></div><div class="flow-actions">${active?button(`${icon('spark')} Change agent or model`,'change-agent','secondary'):s.status==='queued'?button('Configure upcoming stages','configure-workflow','secondary'):button('View task context','task-context','secondary')}${active&&s.status==='blocked'?button('Answer question','jump-question','primary'):active&&s.status==='paused'?button('Resume stage','resume','primary'):active&&idx<3?button(`Hand off to ${t.workflow[idx+1].label} ${icon('arrow')}`,'next-stage','primary',`data-stage="${idx+1}"`):active?button('Finish agent review','finish-workflow','primary'):''}${s.status==='complete'?button('Open changes','show-changes','ghost small'):''}</div><p class="form-note">Stage transitions are simulated. The task keeps the same worktree and shell sessions.</p>`;
  }
  function renderWorkflow(t) {
    initContinuityTask(t);if(state.workflowSelection===null)state.workflowSelection=Math.max(0,activeStage(t));
    $('#main').innerHTML=`<section class="flow-workspace"><header class="flow-header"><div><div class="breadcrumb">${button(`${icon('back')} All tasks`,'home','ghost small')}<span>/</span><span>${escape(t.repo)}</span></div><h1>${escape(t.title)}</h1><p>Agents work through stages. The task keeps its context.</p></div>${presentationSwitch()}</header>${continuityBar(t)}<div class="flow-toolbar"><strong>Agent workflow</strong><span class="muted">One worktree · ${t.workflow.filter(s=>s.status==='complete').length} stages complete</span><span class="spacer"></span>${button('Configure workflow','configure-workflow','secondary small')}</div><div class="flow-layout"><section class="flow-canvas" aria-label="Workflow stages"><div class="flow-track">${t.workflow.map((s,i)=>`<div class="flow-column"><div class="flow-column-label">Stage ${i+1}</div><button class="flow-node ${state.workflowSelection===i?'selected':''} ${s.status}" data-action="select-stage" data-stage="${i}" aria-pressed="${state.workflowSelection===i}"><span class="flow-node-top"><span class="flow-node-type">${icon(s.status==='complete'?'check':s.status==='blocked'?'alert':s.status==='active'?'clock':'spark')}</span><span class="flow-node-status">${stageLabel(s)}</span></span><strong class="flow-node-title">${s.label}</strong><span class="flow-node-description">${s.description}</span><span class="flow-node-agent">${providerMark(s.provider)}${escape(s.provider)}</span><span class="flow-node-meta">${escape(s.model)}</span></button>${i<3?`<span class="flow-connector" aria-label="Context passes to ${t.workflow[i+1].label}">${icon('arrow')}</span>`:''}</div>`).join('')}</div><div class="flow-continuity"><span>${icon('branch')}</span><div><h3>One continuous task</h3><p>Messages, decisions, code changes, and verification follow the work through every stage.</p><button class="text-link" data-action="task-context">Inspect shared context ${icon('arrow')}</button></div></div>${t.handoffs.length?`<div class="flow-recent-handoff"><span class="eyebrow">Latest handoff</span><p>${escape(t.handoffs.at(-1).fromProvider)} ${icon('arrow')} ${escape(t.handoffs.at(-1).toProvider)} · ${escape(t.handoffs.at(-1).stage||'Current stage')}</p><span class="muted">Same worktree. Task context carried forward.</span></div>`:''}</section><aside class="flow-inspector" aria-label="Selected stage details">${workflowDetails(t)}</aside></div></section>`;
  }
  Object.assign(actions, {
    'change-agent'(){handoffDialog();},
    'task-context':contextDialog,
    'save-context'(){selected().contextSummary=$('#context-summary').value.trim();selected().contextSummaryAt=selected().messages.length;closeDialog();toast('Task summary saved for the next handoff.');},
    'view-workflow'(){state.presentation='workflow';state.workflowSelection=Math.max(0,activeStage(selected()));render();},
    'select-stage'(b){state.workflowSelection=Number(b.dataset.stage);renderWorkflow(selected());},
    'configure-workflow':workflowDialog,
    'next-stage'(b){const t=selected();const next=Number(b.dataset.stage);if(next!==activeStage(t)+1||next>=t.workflow.length)return;handoffDialog(next);},
    'finish-workflow'(){const t=selected();t.workflow.forEach(s=>s.status='complete');t.steps.forEach(s=>s.state='complete');t.status='review';t.summary='Agent workflow complete. Ready for your review.';t.messages.push({role:'assistant',provider:t.provider,model:t.model,text:'The demo workflow is complete. The changes are ready for your review.'});window.CanopodTerminal.appendConversation(t.id,{provider:t.provider,model:t.model,text:'The demo workflow is complete. The changes are ready for your review.',kind:'assistant'});render();toast('Workflow complete. Review the changes when ready.');}
  });
  document.addEventListener('submit',e=>{
    if(e.target.id==='handoff-form'){e.preventDefault();commitHandoff(e.target);}
    if(e.target.id==='workflow-form'){e.preventDefault();const t=selected(),data=new FormData(e.target);t.workflow.forEach((s,i)=>{if(s.status==='queued'){s.provider=data.get('provider-'+i);s.model=data.get('model-'+i).trim()||'Default';}});closeDialog();render();toast('Upcoming stages updated.');}
  });
  document.addEventListener('change',e=>{if(e.target.id==='handoff-provider')$('#handoff-target').textContent=e.target.value;});

    function taskContext(t) {
    const context=baseTaskContext(t);
    if(!t.parentId||t.contextSummary)return context;
    const root=tasks.find(r=>r.id===t.parentId);
    return `Parent task: ${root.title}\nParent brief: ${root.prompt}\n\nSession: ${t.sessionName}\nScope: ${t.scope}\nDelivers: ${t.deliverable}\nDependencies: ${dependencyNames(root,t)||'None — runs independently'}\nAccess: ${t.accessMode==='write'?'Isolated editing worktree':'Read-only integration snapshot'}\n\n${context}`;
  }
  function workerCounts(root) {
    const values={running:0,'needs-input':0,waiting:0,completed:0,paused:0};
    root.sessions.forEach(s=>values[s.status]=(values[s.status]||0)+1);
    return values;
  }
  function workerCountText(root) {
    const c=workerCounts(root);
    return `${root.sessions.length} sessions`+[['running','running'],['needs-input','needs input'],['waiting','waiting'],['paused','paused'],['completed','done']].filter(([key])=>c[key]).map(([key,label])=>` · ${c[key]} ${label}`).join('');
  }
  function parallelMessage(t,text) {
    t.messages.push({role:'assistant',provider:t.provider,model:t.model,text});
    window.CanopodTerminal?.appendConversation(t.id,{kind:'assistant',provider:t.provider,model:t.model,text});
  }
  function dependencyNames(root,t,unfinishedOnly=false) {
    return (t.dependencies||[]).map(id=>root.sessions.find(s=>s.id===id)).filter(s=>s&&(!unfinishedOnly||s.status!=='completed')).map(s=>s.sessionName).join(' + ');
  }
  function reconcileParallel(root) {
    root.sessions.forEach(t=>{
      const dependencies=(t.dependencies||[]).map(id=>root.sessions.find(s=>s.id===id));
      const ready=dependencies.every(s=>s?.status==='completed');
      if(dependencies.length&&!ready) {
        if(t.status!=='waiting') {
          t.status='waiting';t.resultDelivered=false;t.files=[];
          if(t.contextSummary)t.contextSummary+='\n\nVerification invalidated: a prerequisite was reopened. Keep these instructions and wait for fresh inputs.';
          t.testSummary='Previous result is stale. Waiting for fresh inputs.';
          t.steps.forEach(s=>s.state='pending');t.workflow=undefined;
          parallelMessage(t,'A prerequisite changed. This session is waiting for fresh results before continuing.');
        }
        t.summary=`Waiting for ${dependencyNames(root,t,true)} results.`;
      } else if(dependencies.length&&t.status==='waiting') {
        t.status='running';t.summary=`Checking the combined ${dependencyNames(root,t)} results.`;
        t.steps[0].state='complete';t.steps[1].state='current';t.workflow=undefined;
        t.files=clone(dependencies.flatMap(s=>s.files));t.inputSnapshot=true;
        const inputs=dependencies.map(s=>`${s.sessionName}: ${s.resultSummary}`).join('\n');
        if(t.contextSummary)t.contextSummary+='\n\nFresh dependency results:\n'+inputs;
        parallelMessage(t,`Dependencies are ready. Starting this demo session on the coordinator’s integration snapshot.\n\n${inputs}`);
        parallelMessage(root,`${t.sessionName} started after ${dependencyNames(root,t)} finished. Their result summaries and changes are now available to this session.`);
      }
      initContinuityTask(t);
      if(t.status==='waiting')t.workflow.forEach(s=>s.status='queued');
    });
    const allDone=root.sessions.every(s=>s.status==='completed');
    if(!allDone){root.humanReviewed=false;state.reviewed[root.id]=[];root.status=root.coordinatorPaused?'paused':'running';root.readyAnnounced=false;}
    else if(root.revisionPending){root.status='running';root.humanReviewed=false;root.readyAnnounced=false;}
    else {
      root.status=root.humanReviewed?'completed':'review';
      if(!root.readyAnnounced){parallelMessage(root,'All five demo sessions have finished. API, UI, and Docs changes are collected; Tests and code review results are attached. The task is ready for your review.');root.readyAnnounced=true;}
    }
    root.files=root.sessions.filter(s=>s.status==='completed'&&s.accessMode==='write').flatMap(s=>clone(s.files));
    root.summary=root.revisionPending?'New instructions received. Reopen an affected session to revise its result.':allDone?(root.humanReviewed?'Reviewed and marked done. Worktrees kept.':'All five sessions finished. Ready for your review.'):workerCountText(root)+'. Independent sessions keep moving.';
    root.testSummary=root.sessions.find(s=>s.sessionName==='Tests')?.status==='completed'?'Demo verification complete · simulated':'Waiting for verification';
  }
  function sessionNavigation(root,t) {
    return `<div class="session-navigation"><div class="session-parent-link">${button(`${icon('back')} Workflow`,'parallel-overview','ghost small')}<strong>${escape(root.title)}</strong><span class="spacer"></span><span>${escape(workerCountText(root))}</span></div><div class="session-tabs" role="group" aria-label="Agent sessions">${[root,...root.sessions].map(s=>`<button type="button" class="session-tab ${t.id===s.id?'active':''}" data-action="open-session" data-session="${s.id}" aria-pressed="${t.id===s.id}"><span class="session-tab-dot ${s.status}"></span><span>${s.id===root.id?'Coordinator':escape(s.sessionName)}</span><small>${s.id===root.id?'Parent':statusNames[s.status]}</small></button>`).join('')}</div><div class="session-scope-line">${icon('branch')}<strong>${t.id===root.id?'Coordinator context':escape(t.sessionName)+' session context'}</strong><span>${escape(t.id===root.id?'Delegates work and gathers results. Each session keeps its own history.':t.scope)}</span></div></div>`;
  }
  function renderTask() {
    const root=selectedRoot();
    if(state.immersive&&state.presentation==='terminal')return renderFocusTerminal(selected());
    if(root?.sessions&&state.presentation==='workflow') {
      window.CanopodTerminal?.unmount();return renderParallelWorkflow(root);
    }
    renderSingleTask();
    if(!root?.sessions)return;
    const t=selected();
    const continuity=$('#main .task-continuity-bar');
    continuity.insertAdjacentHTML('beforebegin',sessionNavigation(root,t));
    const contextButton=continuity.querySelector('[data-action="task-context"]');
    contextButton.innerHTML=`${icon('check')} ${t===root?'Coordinator':'Session'} context`;
    contextButton.setAttribute('aria-label',`View ${t===root?'coordinator':t.sessionName} context`);
    continuity.querySelector('.stage-progress').textContent=t===root?`${root.sessions.filter(s=>s.status==='completed').length}/5 sessions done`:`Session ${t.sessionNumber} of 5`;
    $('#main .stepper')?.remove();
    if(t.status==='waiting') {
      continuity.insertAdjacentHTML('afterend',`<div class="session-wait-notice">${icon('clock')}<span><strong>${escape(t.summary)}</strong> You can inspect this session or queue instructions. It starts when its dependencies finish.</span></div>`);
      const input=$('#reply');if(input)input.placeholder='Queue an instruction for this session…';
    }
    const pauseButton=$('#main [data-action="pause"]');
    if(pauseButton)pauseButton.innerHTML=`${icon('pause')} Pause ${t===root?'coordinator':t.sessionName}`;
    const resumeButton=$('#main [data-action="resume"]');
    if(resumeButton)resumeButton.innerHTML=`${icon('play')} Resume ${t===root?'coordinator':t.sessionName}`;
    if(t.parentId) {
      $('#main .terminal-title h1')?.setAttribute('title',root.title+' / '+t.sessionName);
      const hint=$('#main .live-activity div span');if(hint)hint.textContent=t.accessMode==='write'?'Working in its own worktree':'Reading the combined integration snapshot';
      const done=$('#main .review-summary h3');if(done&&t.status==='completed')done.textContent='Session result delivered';
    }
  }
  function sessionCard(root,t) {
    return `<button type="button" class="session-node ${t.status} ${state.sessionId===t.id?'selected':''}" data-action="select-session" data-session="${t.id}" aria-pressed="${state.sessionId===t.id}" aria-label="${escape(t.sessionName)} session, ${statusNames[t.status]}"><span class="session-node-top"><span class="session-number">S${t.sessionNumber}</span><span class="session-state"><i></i>${statusNames[t.status]}</span></span><strong class="session-node-title">${escape(t.sessionName==='Review'?'Code review':t.sessionName)}</strong><span class="session-node-summary">${escape(t.status==='completed'?'Result delivered to coordinator':t.status==='waiting'?t.summary:t.scope)}</span><span class="session-node-agent">${providerMark(t.provider)}${escape(t.provider)}<small>${escape(t.model)}</small></span><span class="session-node-deps">${icon(t.dependencies.length?'branch':'code')}${t.dependencies.length?`After ${escape(dependencyNames(root,t))}`:'Own worktree'}</span></button>`;
  }
  function sessionInspector(root,t) {
    if(!t||t===root)return `<div class="session-inspector-head"><span class="eyebrow">Parent session</span><h2>Coordinator</h2>${status(root)}</div><p class="session-scope">Keeps the task brief, delegates scopes, collects results, and prepares the final review.</p><dl class="session-facts"><dt>Agent</dt><dd>${providerMark(root.provider)}${escape(root.provider)} · ${escape(root.model)}</dd><dt>Integration branch</dt><dd class="mono">${escape(root.branch)}</dd><dt>Worker sessions</dt><dd>${escape(workerCountText(root))}</dd></dl><div class="session-actions">${button(`${icon('terminal')} Open coordinator`,'open-session','primary',`data-session="${root.id}" data-view="terminal"`)}${button('Change coordinator agent','change-agent','secondary')}${button('Coordinator context','task-context','ghost')}</div>`;
    return `<div class="session-inspector-head"><span class="eyebrow">Session ${t.sessionNumber} of ${root.sessions.length}</span><h2>${escape(t.sessionName==='Review'?'Code review':t.sessionName)}</h2>${status(t)}</div><p class="session-scope">${escape(t.scope)}</p>${t.status==='needs-input'?`<div class="session-question"><strong>${icon('alert')} Your input is needed</strong><p>${escape(t.question)}</p>${button('Answer in chat '+icon('arrow'),'session-chat','primary small',`data-session="${t.id}"`)}</div>`:''}${t.status==='waiting'?`<div class="session-wait-notice">${icon('clock')}<span>${escape(t.summary)}<small>Starts automatically when these results are ready.</small></span></div>`:''}${t.status==='completed'?`<div class="session-result">${icon('check')}<span>${escape(t.resultSummary)}<small>Simulated result · delivered to coordinator</small></span></div>`:''}<dl class="session-facts"><dt>Agent / model</dt><dd>${providerMark(t.provider)}${escape(t.provider)}<small>${escape(t.model)}</small></dd><dt>Worktree</dt><dd class="mono">${escape(t.branch)}<small>${t.accessMode==='write'?'Isolated editing workspace':'Integration snapshot · read access'}</small></dd><dt>Delivers</dt><dd>${escape(t.deliverable)}</dd>${t.dependencies.length?`<dt>Depends on</dt><dd class="session-dependencies">${t.dependencies.map(id=>{const d=root.sessions.find(s=>s.id===id);return button(`${icon(d.status==='completed'?'check':'clock')}${escape(d.sessionName)}`,'select-session','ghost small',`data-session="${d.id}"`);}).join('')}</dd>`:''}</dl><div class="session-actions">${button(`${icon('terminal')} Open terminal`,'open-session','primary',`data-session="${t.id}" data-view="terminal"`)}${button(`${icon('spark')} Open chat`,'session-chat','secondary',`data-session="${t.id}"`)}${button('Change agent or model','change-agent','ghost')}${button('View session context','task-context','ghost')}</div><div class="parallel-demo-controls"><span>Try the workflow</span>${t.status==='running'?button('Simulate session finishing '+icon('arrow'),'finish-session','secondary small',`data-session="${t.id}"`):t.status==='completed'?button('Reopen session','reopen-session','secondary small',`data-session="${t.id}"`):t.status==='paused'?button('Resume session','resume','secondary small'):button(t.status==='needs-input'?'Answer the question first':'Waiting for dependencies','finish-session','secondary small','disabled')}<small>Demo controls only. No agent is running.</small></div>`;
  }
  function renderParallelWorkflow(root) {
    const t=selected();const c=workerCounts(root);const buildDone=root.sessions.slice(0,3).every(s=>s.status==='completed');const testsDone=root.sessions[3].status==='completed';const reviewDone=root.sessions[4].status==='completed';
    $('#main').innerHTML=`<section class="parallel-workspace"><header class="parallel-header"><div><div class="breadcrumb">${button(`${icon('back')} All tasks`,'home','ghost small')}<span>/</span><span>${escape(root.repo)}</span><span>/</span><span>Agent mode</span></div><h1>${escape(root.title)}</h1><p>One task. Five sessions, each with a clear scope.</p></div>${presentationSwitch()}</header><div class="parallel-summary"><strong>5 worker sessions</strong>${[['running','running'],['needs-input','needs input'],['waiting','waiting'],['paused','paused'],['completed','done']].filter(([k])=>c[k]).map(([k,label])=>`<span class="summary-count ${k}"><i></i>${c[k]} ${label}</span>`).join('')}<span class="spacer"></span>${button('Reset this example','reset-parallel','ghost small')}</div><div class="parallel-stages" aria-label="Parent task progress">${[['Plan',true],['Build',buildDone],['Verify',testsDone],['Review',reviewDone]].map(([label,done],i)=>`<span class="${done?'done':i===1||i===2&&root.sessions[3].status==='running'||i===3&&root.sessions[4].status==='running'?'current':'queued'}">${icon(done?'check':'clock')}${label}<small>${done?'Complete':i===1?'In parallel':i===2?'After API + UI':'After Tests + Docs'}</small></span>${i<3?icon('arrow'):''}`).join('')}</div><div class="parallel-coordinator"><span class="coordinator-icon">${icon('spark')}</span><div class="coordinator-copy"><strong>Coordinator <span>· ${escape(root.provider)}</span></strong><small>${root.status==='review'||root.status==='completed'?'All results collected. Your review is the final step.':'Delegated 5 sessions. Collecting results as they finish.'}</small></div>${button(`${icon('terminal')} Open coordinator`,'open-session','secondary small',`data-session="${root.id}" data-view="terminal"`)}</div><div class="parallel-layout"><section class="parallel-canvas" aria-label="Session dependency graph"><div class="parallel-graph"><svg class="dependency-lines" aria-hidden="true"></svg><div class="parallel-columns"><div class="session-column"><h3><span>01</span> Build in parallel</h3>${root.sessions.slice(0,3).map(s=>sessionCard(root,s)).join('')}</div><div class="session-column"><h3><span>02</span> Verify together</h3>${sessionCard(root,root.sessions[3])}</div><div class="session-column"><h3><span>03</span> Review the result</h3>${sessionCard(root,root.sessions[4])}</div></div></div><div class="human-review-gate ${root.status==='review'||root.status==='completed'?'ready':''}">${icon(root.status==='completed'?'check':'diff')}<div><strong>${root.status==='completed'?'Reviewed by you':'Your review'}</strong><small>${root.status==='review'?'All five results are ready. Inspect the combined changes.':root.status==='completed'?'Task complete. All worktrees are kept.':root.revisionPending?'New instructions received. Reopen a session to revise its result.':'The coordinator brings all five results back here.'}</small></div>${button(root.status==='completed'?'View changes':'Review changes','review-parallel','primary small',root.status==='review'||root.status==='completed'?'':'disabled')}</div><p class="parallel-caption">${icon('info')} Lines show dependencies. A session waiting for you does not stop independent work.</p></section><aside class="session-inspector" aria-label="Selected session details">${sessionInspector(root,t)}</aside></div></section>`;
    requestAnimationFrame(drawSessionEdges);
  }
  function drawSessionEdges() {
    const graph=$('.parallel-graph');if(!graph)return;
    const svg=graph.querySelector('svg');const rect=graph.getBoundingClientRect();
    const root=selectedRoot();if(!root?.sessions)return;
    const paths=[];
    root.sessions.forEach(t=>(t.dependencies||[]).forEach(id=>{
      const from=graph.querySelector(`[data-session="${id}"]`),to=graph.querySelector(`[data-session="${t.id}"]`);if(!from||!to)return;
      const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();const x1=a.right-rect.left,y1=a.top+a.height/2-rect.top,x2=b.left-rect.left,y2=b.top+b.height/2-rect.top;
      const bend=id==='export-docs'?x2-22:(x1+x2)/2;
      const ready=root.sessions.find(s=>s.id===id).status==='completed';
      paths.push(`<path class="${ready?'ready':'pending'}" d="M${x1},${y1} H${bend} V${y2} H${x2-5}" marker-end="url(#session-arrow${ready?'-ready':''})"/>`);
    }));
    svg.setAttribute('viewBox',`0 0 ${rect.width} ${rect.height}`);
    svg.innerHTML=`<defs><marker id="session-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0 0L6 3.5L0 7" fill="none" stroke="currentColor"/></marker><marker id="session-arrow-ready" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0 0L6 3.5L0 7" fill="none" stroke="var(--accent)"/></marker></defs>${paths.join('')}`;
  }
  window.addEventListener('resize',()=>requestAnimationFrame(drawSessionEdges));
  function openParallelSession(id,view) {
    const root=selectedRoot();if(!root?.sessions)return;
    state.sessionId=id===root.id?null:id;
    state.presentation=view||(state.presentation==='workflow'?'terminal':state.presentation);
    state.file=0;state.workflowSelection=null;state.inspector=false;state.focus=false;
    render();
  }
  Object.assign(actions,{
    'select-session'(b){state.sessionId=b.dataset.session;renderParallelWorkflow(selectedRoot());if(innerWidth<1290)$('.session-inspector').scrollIntoView({block:'start',behavior:'smooth'});},
    'open-session'(b){openParallelSession(b.dataset.session,b.dataset.view);},
    'session-chat'(b){openParallelSession(b.dataset.session,'conversation');$('.question-card')?.scrollIntoView({block:'center'});},
    'parallel-overview'(){state.presentation='workflow';state.immersive=false;render();},
    'finish-session'(b){
      const root=selectedRoot(),t=root.sessions.find(s=>s.id===b.dataset.session);if(!t||t.status!=='running')return;
      t.status='completed';t.resultDelivered=true;t.summary=t.resultSummary;t.steps.forEach(s=>s.state='complete');
      t.testSummary=t.sessionName==='Tests'?'Demo verification complete · simulated':'Result prepared for coordinator · simulated';
      parallelMessage(t,`Simulated result: ${t.resultSummary}`);
      parallelMessage(root,`${t.sessionName} delivered a demo result: ${t.resultSummary}`);
      render();toast(`${t.sessionName} result delivered. Eligible sessions can continue.`);
    },
    'reopen-session'(b){
      const root=selectedRoot(),t=root.sessions.find(s=>s.id===b.dataset.session);if(t?.status!=='completed')return;
      root.revisionPending=false;t.status='running';t.resultDelivered=false;t.summary='Revising the previous result.';t.workflow=undefined;
      t.steps.forEach((s,i)=>s.state=i===0?'complete':i===1?'current':'pending');
      parallelMessage(t,'This session was reopened. Its dependent results need to be checked again.');render();toast('Session reopened. Dependent results are waiting for an updated result.');
    },
    'reset-parallel'(){
      const index=tasks.findIndex(t=>t.id===selectedRoot()?.id);if(index<0)return;
      const ids=[tasks[index].id,...tasks[index].sessions.map(s=>s.id)];
      window.CanopodTerminal.reset(ids);ids.forEach(id=>{delete state.drafts[id];delete state.choices[id];delete state.reviewed[id];});
      tasks[index]=clone(window.CANOPOD_PARALLEL_TASK);openTask(tasks[index].id);toast('Five-session example reset.');
    },
    'review-parallel'(){const root=selectedRoot();state.sessionId=null;state.presentation='terminal';state.inspector=true;state.tool='changes';state.file=0;render();}
  });
  for(const key of ['change-agent','task-context']) {
    const original=actions[key];actions[key]=function(...args){original(...args);const root=selectedRoot();if(!root?.sessions)return;const t=selected();const subtitle=$('#dialog .modal-header p');const scope=t===root?'Coordinator':`${t.sessionName} session`;if(subtitle)subtitle.textContent=`${scope} only. Other sessions keep their own agents, history, and worktrees.`;else $('#dialog .modal-header h2').insertAdjacentHTML('afterend',`<p>${escape(scope)} only. Other sessions keep their own context.</p>`);};
  }
  const originalAnswer=actions.answer;
  actions.answer=function(...args){const t=selected(),start=t.messages.length;originalAnswer(...args);if(t.parentId)t.messages.slice(start).forEach(m=>window.CanopodTerminal.appendConversation(t.id,{kind:m.role,text:m.text,provider:m.provider||t.provider,model:m.model||t.model}));};
  const originalComplete=actions.complete;
  actions.complete=function(...args){const root=selectedRoot();if(root?.sessions){if(selected()!==root||!root.sessions.every(s=>s.status==='completed'))return;root.humanReviewed=true;}originalComplete(...args);};
  for(const name of ['pause','resume']) {
    const original=actions[name];actions[name]=function(...args){const root=selectedRoot(),t=selected();if(root?.sessions&&t===root)root.coordinatorPaused=name==='pause';original(...args);};
  }
  document.addEventListener('submit',e=>{
    if(e.target.id!=='reply-form'||!selectedRoot()?.sessions)return;
    const t=selected();
    if(t.sessions&&t.sessions.every(s=>s.status==='completed')&&$('#reply').value.trim()){t.revisionPending=true;t.humanReviewed=false;}
    if(t.status!=='waiting')return;
    e.preventDefault();e.stopImmediatePropagation();const message=$('#reply').value.trim();if(!message)return;
    t.messages.push({role:'user',text:message});window.CanopodTerminal.appendConversation(t.id,{kind:'user',text:message,provider:'You',model:t.model});
    parallelMessage(t,'Instruction saved. This session will start when its dependencies finish.');
    state.drafts[t.id]='';refreshTask(true);toast('Instruction queued. Dependencies still need to finish.');
  },true);

    const focusDockNames={agents:'Agents',chat:'Chat',workflow:'Workflow',changes:'Files & changes',context:'Context'};
  const focusDockScroll={};
  const inTerminalFocus=()=>state.screen==='task'&&state.presentation==='terminal'&&state.immersive;
  function rememberDockScroll() {
    const scroller=$('.focus-dock .messages')||$('.focus-dock-content > :first-child');
    const dock=$('.focus-dock');
    if(scroller&&dock?.dataset.panel)focusDockScroll[dock.dataset.sessionId+':'+dock.dataset.panel]=scroller.scrollTop;
  }
  function focusScope(t){return t.sessionName|| (t.sessions?'Coordinator':t.title);}
  function focusSessionTabs(root,t) {
    const items=root.sessions?[root,...root.sessions]:[root];
    return `<div class="focus-session-tabs" role="group" aria-label="Agent sessions">${items.map(s=>`<button type="button" class="focus-session-tab ${t.id===s.id?'active':''}" data-action="focus-session" data-session="${s.id}" aria-pressed="${t.id===s.id}" title="${escape(s.sessions?'Coordinator':s.title)} · ${statusNames[s.status]}"><span class="session-tab-dot ${s.status}"></span><span>${escape(focusScope(s))}</span>${s.status==='needs-input'?'<span class="focus-session-alert">!</span>':''}</button>`).join('')}</div>`;
  }
  function renderFocusTerminal(t) {
    if(state.layout)return renderCombinedWorkspace(t);
    rememberDockScroll();
    const root=selectedRoot(),needs=root.sessions?.filter(s=>s.status==='needs-input')|| (t.status==='needs-input'?[t]:[]);
    const hadReplyFocus=document.activeElement?.id==='reply'||document.activeElement?.closest('#reply-form button');
    $('#main').innerHTML=`<section class="focus-terminal-workspace" style="--dock-width:${state.dockWidth}px"><header class="focus-commandbar">${button(icon('back'),'terminal-focus','icon-btn','aria-label="Exit focus mode" title="Exit terminal focus (⌘Enter)"')}<div class="focus-task-title"><strong>${escape(root.title)}</strong><small>${escape(t.repo)} / ${escape(t.branch)}</small></div><span class="spacer"></span>${button(`${providerMark(t.provider)}${escape(t.provider)}<small>${escape(t.model)}</small>${icon('down')}`,'change-agent','focus-agent-button',`aria-label="Change agent or model for ${escape(focusScope(t))}"`)}${needs.length?button(`${icon('alert')} ${needs.length} needs input`,'focus-attention','focus-attention-btn',`data-session="${needs[0].id}" title="Open the waiting session when you are ready"`):''}${button(`${icon('search')}<kbd>⌘⇧P</kbd>`,'command-palette','focus-command-search','aria-label="Find agent or command" title="Find agent or command (⌘⇧P)"')}${button(`${icon('menu')} Panel`,'focus-toggle','focus-panel-toggle',`aria-label="Toggle side panel" aria-expanded="${!!state.dockPanel}" aria-controls="focus-side-panel" title="Toggle side panel (⌘\\)"`)}</header>${focusSessionTabs(root,t)}<div class="focus-terminal-body"><div id="terminal-host" class="terminal-host"></div><aside id="focus-side-panel" class="focus-dock" aria-label="Session side panel" ${state.dockPanel?'':'hidden'}><div class="focus-dock-resizer" role="separator" aria-orientation="vertical" aria-label="Resize side panel" aria-valuemin="300" aria-valuemax="640" aria-valuenow="${state.dockWidth}" tabindex="0" title="Drag to resize · arrow keys adjust width"></div><header class="focus-dock-header"><div><h2 id="focus-dock-title" tabindex="-1"></h2><small id="focus-dock-scope"></small></div>${button(icon('close'),'focus-close','icon-btn','aria-label="Collapse side panel" title="Collapse side panel"')}</header><div class="focus-dock-content"></div></aside><nav class="focus-rail" aria-label="Side panel tools">${[['agents','grid','Agents'],['chat','spark','Chat'],['workflow','branch','Workflow'],['changes','diff','Changes'],['context','info','Context']].map(([id,i,label])=>`<button type="button" class="focus-rail-button ${state.dockPanel===id?'active':''}" data-action="focus-dock" data-panel="${id}" aria-label="${label} side panel" aria-pressed="${state.dockPanel===id}" aria-controls="focus-side-panel" title="${label}">${icon(i)}${id==='agents'&&allAgentEntries().some(e=>e.task.status==='needs-input')||id==='chat'&&t.status==='needs-input'?'<span class="focus-rail-badge"></span>':''}</button>`).join('')}<span class="spacer"></span>${button(icon('help'),'terminal-shortcuts','focus-rail-button','aria-label="Keyboard shortcuts" title="Terminal shortcuts"')}</nav></div><footer class="focus-terminal-footer"><span>${icon('branch')}${escape(t.branch)}</span><span class="focus-footer-status ${t.status}">${statusNames[t.status]}</span><span class="spacer"></span><span class="focus-footer-hint">⌘\\ side panel · ⌘Enter exit focus</span><span>Local demo</span></footer></section>`;
    updateFocusDock(false);
    mountTerminalTask(t);
    if(hadReplyFocus&&state.dockPanel==='chat')requestAnimationFrame(()=>requestAnimationFrame(()=>$('#reply')?.focus()));
  }
  function dockChat(t) {
    return `<section class="focus-chat" aria-label="${escape(focusScope(t))} chat">${t.status==='waiting'?`<div class="focus-chat-notice">${icon('clock')}${escape(t.summary)} Instructions will queue.</div>`:''}<div class="messages" id="messages">${renderMessages(t)}</div><form id="reply-form" class="composer"><label class="sr-only" for="reply">Message the agent</label><textarea id="reply" placeholder="${t.status==='waiting'?'Queue an instruction…':'Message '+escape(focusScope(t))+'…'}" rows="3">${escape(state.drafts[t.id]||'')}</textarea><div class="composer-footer"><span>${providerMark(t.provider)}${escape(t.provider)}</span><button class="btn primary icon-btn" aria-label="Send message" type="submit" ${state.drafts[t.id]?.trim()?'':'disabled'}>${icon('send')}</button></div></form><div class="composer-hint">Enter to send · Shift + Enter for a new line</div></section>`;
  }
  function dockWorkflow(t) {
    const root=selectedRoot();
    if(!root.sessions)return `<section class="dock-workflow"><div class="dock-workflow-summary"><strong>${escape(t.title)}</strong><span>Progress in this task</span></div>${t.workflow.map((s,i)=>`<div class="dock-worker"><span class="session-number">${i+1}</span><div class="dock-worker-copy"><strong>${s.label}</strong><small>${escape(s.description)}</small></div><span class="dock-worker-status">${stageLabel(s)}</span></div>`).join('')}<div class="dock-workflow-footer">${button('Open full workflow '+icon('arrow'),'focus-full-workflow','secondary')}</div></section>`;
    const groups=[['Build in parallel',root.sessions.slice(0,3)],['Verify together',[root.sessions[3]]],['Review the result',[root.sessions[4]]]];
    return `<section class="dock-workflow"><div class="dock-workflow-summary"><strong>${escape(root.title)}</strong><span>${escape(workerCountText(root))}</span></div>${groups.map(([label,items])=>`<h3 class="dock-flow-label">${label}</h3>${items.map(s=>`<button type="button" class="dock-worker ${s.id===t.id?'active':''} ${s.status}" data-action="focus-session" data-session="${s.id}" aria-pressed="${s.id===t.id}"><span class="session-number">S${s.sessionNumber}</span><span class="dock-worker-copy"><strong>${escape(s.sessionName)}</strong><small>${s.dependencies.length?'After '+escape(dependencyNames(root,s)):escape(s.scope)}</small></span><span class="dock-worker-status">${statusNames[s.status]}</span></button>`).join('')}`).join('')}<p class="form-note">Selecting a session switches the terminal and this panel together. Independent sessions keep running.</p><div class="dock-workflow-footer">${button('Open full workflow '+icon('arrow'),'focus-full-workflow','secondary')}</div></section>`;
  }
  function dockContext(t) {
    return `<section class="dock-context"><dl class="dock-context-facts"><dt>Session</dt><dd>${escape(focusScope(t))}</dd><dt>Agent</dt><dd>${escape(t.provider)} · ${escape(t.model)}</dd><dt>Worktree</dt><dd class="mono">${escape(t.branch)}</dd><dt>Record</dt><dd>${t.messages.length} messages · ${t.files.length} files · ${t.handoffs.length} handoffs</dd></dl><p>Context stays with this session across terminal, chat, and agent changes.</p><pre class="dock-context-summary">${escape(taskContext(t))}</pre><div class="dock-context-actions">${button('Edit session context','task-context','secondary')}${button('Change agent or model','change-agent','ghost')}</div></section>`;
  }
  function updateFocusDock(moveFocus=true) {
    if(state.layout&&$('.combined-workspace'))return updateCombinedDock(moveFocus);
    const dock=$('.focus-dock');if(!dock)return;
    const panel=state.dockPanel,t=selected();dock.hidden=!panel;dock.dataset.sessionId=t.id;dock.dataset.panel=panel||'';
    $('.focus-terminal-workspace').classList.toggle('dock-open',!!panel);
    const toggle=$('[data-action="focus-toggle"]');toggle?.setAttribute('aria-expanded',String(!!panel));
    document.querySelectorAll('.focus-rail [data-panel]').forEach(b=>{const active=panel===b.dataset.panel;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    if(!panel){$('.focus-dock-content').replaceChildren();if(moveFocus)window.CanopodTerminal.focus();return;}
    $('#focus-dock-title').textContent=focusDockNames[panel];$('#focus-dock-scope').textContent=panel==='agents'?'Across tasks and worktrees':focusScope(t)+' · '+t.branch;
    $('.focus-dock-content').innerHTML=panel==='agents'?dockAgents():panel==='chat'?dockChat(t):panel==='workflow'?dockWorkflow(t):panel==='changes'?`<section class="focus-changes workbench" aria-label="Session files and changes">${renderTools(t)}</section>`:dockContext(t);
    const scroller=$('.focus-dock .messages')||$('.focus-dock-content > :first-child');
    if(scroller)scroller.scrollTop=focusDockScroll[t.id+':'+panel]??(panel==='chat'?scroller.scrollHeight:0);
    if(moveFocus)$('#focus-dock-title').focus({preventScroll:true});
  }
  function setFocusDock(panel) {
    if(state.layout&&$('.combined-workspace'))return setCombinedDock(panel);
    rememberDockScroll();state.dockPanel=panel;if(panel)state.dockLast=panel;updateFocusDock();
  }
  function setDockWidth(width) {
    const max=Math.max(300,Math.min(640,innerWidth-420-(state.layout&&state.navigatorOpen&&innerWidth>=1250?248:0)));state.dockWidth=Math.round(Math.min(max,Math.max(300,width)));
    ($('.focus-terminal-workspace')||$('.combined-workspace'))?.style.setProperty('--dock-width',state.dockWidth+'px');
    $('.focus-dock-resizer')?.setAttribute('aria-valuenow',String(state.dockWidth));
    $('.focus-dock-resizer')?.setAttribute('aria-valuemax',String(max));
  }
  Object.assign(actions,{
    'focus-toggle'(){setFocusDock(state.dockPanel?null:state.dockLast);},
    'focus-close'(){setFocusDock(null);},
    'focus-dock'(b){const panel=b.dataset.panel;if(panel==='changes')state.tool='changes';setFocusDock(state.dockPanel===panel?null:panel);},
    'focus-session'(b){rememberDockScroll();const root=selectedRoot();if(root.sessions)openParallelSession(b.dataset.session,'terminal');},
    'focus-attention'(b){rememberDockScroll();const root=selectedRoot();state.dockPanel='chat';state.dockLast='chat';if(root.sessions){openParallelSession(b.dataset.session,'terminal');}else renderTask();requestAnimationFrame(()=>$('.question-card')?.scrollIntoView({block:'center'}));},
    'focus-full-workflow'(){rememberDockScroll();state.presentation='workflow';state.immersive=false;render();}
  });
  for(const name of ['show-changes','terminal-preview','jump-question','focus']) {
    const original=actions[name];actions[name]=function(...args){
      if(!inTerminalFocus())return original(...args);
      if(name==='focus'){setFocusDock(null);return;}
      if(name==='jump-question'){setFocusDock('chat');$('.question-card')?.scrollIntoView({block:'center'});return;}
      state.tool=name==='terminal-preview'?'preview':'changes';setFocusDock('changes');
    };
  }
  const originalShowTerminal=actions['show-terminal'];
  actions['show-terminal']=function(...args){if(inTerminalFocus()){window.CanopodTerminal.focus();return;}originalShowTerminal(...args);};
  const originalReset=actions.reset;
  actions.reset=function(...args){state.layout=null;state.navigatorOpen=true;state.layoutRestore=null;state.dockPanel=null;state.dockLast='chat';state.dockWidth=392;state.agentPeek=null;state.agentNavQuery='';state.agentNavRepo='all';state.agentGroups={};Object.keys(focusDockScroll).forEach(k=>delete focusDockScroll[k]);originalReset(...args);};
  document.addEventListener('keydown',e=>{
    if(!inTerminalFocus()||$('#dialog').open)return;
    if(e.metaKey&&!e.altKey&&e.key==='\\'){e.preventDefault();e.stopImmediatePropagation();actions['focus-toggle']();return;}
    if(e.key==='Escape'&&state.dockPanel&&e.target.closest('.focus-dock,.focus-rail,[data-action="focus-toggle"]')){e.preventDefault();e.stopImmediatePropagation();setFocusDock(null);return;}
    if(e.target.closest('.focus-dock-resizer')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
      e.preventDefault();e.stopImmediatePropagation();setDockWidth(e.key==='Home'?300:e.key==='End'?640:state.dockWidth+(e.key==='ArrowLeft'?20:-20));
    }
  },true);
  document.addEventListener('pointerdown',e=>{
    const handle=e.target.closest('.focus-dock-resizer');if(!handle)return;
    e.preventDefault();handle.focus();handle.setPointerCapture(e.pointerId);
    const startX=e.clientX,startWidth=state.dockWidth;
    const move=event=>setDockWidth(startWidth+startX-event.clientX);
    const stop=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',stop);handle.removeEventListener('pointercancel',stop);};
    handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',stop);handle.addEventListener('pointercancel',stop);
  });
  window.addEventListener('resize',()=>{if(inTerminalFocus()&&innerWidth>760)setDockWidth(state.dockWidth);});

  /* AGENT_NAVIGATOR_IMPLEMENTATION */
  /* COMBINED_WORKBENCH_IMPLEMENTATION */
  /* WORKTREE_MANAGEMENT_IMPLEMENTATION */
  /* WORKSPACE_SHELL_IMPLEMENTATION */
  /* COMPACT_TERMINAL_IMPLEMENTATION */
  /* RUN_WORKFLOW_IMPLEMENTATION */

  // Every terminal preview entry opens the same session-owned web tab.
  // Conversation-only views retain their existing preview tool.
  const toolsBeforePreviewTabs=actions.tool;
  actions.tool=function(b){
    if(b.dataset.tool==='preview'&&document.querySelector('.iterm-surface')){
      if(state.layout==='workflow')setCombinedLayout('workbench');
      window.CanopodTerminal.openPreview('preview');return;
    }
    toolsBeforePreviewTabs(b);
  };
  actions['terminal-preview']=()=>{
    if(state.layout==='workflow')setCombinedLayout('workbench');
    window.CanopodTerminal.openPreview('split');
  };

  render();
  if(location.hash === '#workflow'){openTask('worktree-search');state.presentation='workflow';render();}
  if(location.hash === '#terminal') openTask('worktree-search');
  if(location.hash === '#sessions') openTask('parallel-export');
  if(!location.hash||location.hash === '#worktrees')actions.worktrees();
  if(location.hash === '#combined'){openTask('parallel-export');state.sessionId='export-api';enterCombinedWorkspace();}
  if(location.hash === '#herdr'){openTask('parallel-export');state.layout=null;state.agentGroups={};state.agentNavMode='priority';state.sessionId='export-api';state.presentation='terminal';state.immersive=true;state.dockPanel='agents';state.dockLast='agents';render();}
  if(location.hash === '#focus'){openTask('parallel-export');state.sessionId='export-api';enterCombinedWorkspace('terminal');}
  if(location.hash === '#preview'){openTask('parallel-export');state.sessionId='export-api';enterCombinedWorkspace('terminal');window.CanopodTerminal.openPreview('split');}
  if(location.hash === '#run'){openTask('worktree-search');enterCombinedWorkspace('workflow');state.navigatorOpen=false;updateCombinedVisibility();}
})();
