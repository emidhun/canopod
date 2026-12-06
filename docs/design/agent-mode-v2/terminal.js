(() => {
  'use strict';
  const sessions = new Map();
  let current = null, sequence = 0;
  const initialFontFamily = '"JetBrains Mono", "SFMono-Regular", Consolas, monospace';
  const loadedFontFamily = '"JetBrains Mono", monospace';
  let monoFontReady = false;
  // Start loading without delaying mount/seed. A public font option change below
  // remeasures cells if the first render used a fallback font.
  const monoFontPromise = document.fonts
    ? document.fonts.load('12px "JetBrains Mono"').then(fonts => (monoFontReady = fonts.length > 0)).catch(() => false)
    : Promise.resolve(false);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean = value => String(value ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, '');
  const colors = { reset: '\x1b[0m', faint: '\x1b[38;5;245m', cyan: '\x1b[38;2;92;199;205m', green: '\x1b[38;2;130;200;155m', amber: '\x1b[38;2;230;173;95m', red: '\x1b[38;2;240;131;111m', bold: '\x1b[1m' };
  const color = (value, name) => colors[name] + clean(value) + colors.reset;
  const button = (label, action, title, extra = '') => `<button type="button" class="iterm-action" data-terminal-action="${action}" aria-label="${esc(title || label)}" title="${esc(title || label)}" ${extra}>${label}</button>`;
  const activeTab = s => s.tabs.find(t => t.id === s.activeTab);
  const activePane = s => activeTab(s)?.panes.find(p => p.id === activeTab(s).activePane);
  const path = s => `~/worktrees/${s.task.repo.toLowerCase()}/${s.task.branch}`;
  const agentLabel = (s,p) => `${(p?.agent||s.agent).provider} · ${(p?.agent||s.agent).model}`;
  const allAgentPanes = s => s.tabs.flatMap(t => t.panes).filter(p => p.kind === 'agent');
  function surfaceVisible(s) {
    if (!s?.el.isConnected || s.el.closest('[hidden], [inert]')) return false;
    const style = getComputedStyle(s.el);
    return style.display !== 'none' && style.visibility !== 'hidden'
      && s.el.getClientRects().length > 0 && s.el.clientWidth > 0 && s.el.clientHeight > 0;
  }
  function isVisible(s) {
    const content=s?.el.querySelector('.iterm-terminal-content');
    return surfaceVisible(s) && !content?.hidden;
  }
  function notice(s, text) { s.callbacks.onNotice?.(text); }
  function prompt(p, withPath = true) {
    const s = p.session;
    if (withPath) p.term.writeln(color(p.kind === 'agent' ? `${agentLabel(s,p)} · ${s.task.branch}` : path(s), 'cyan'));
    p.term.write(color(p.kind === 'agent' ? '› ' : '❯ ', p.kind === 'agent' ? 'cyan' : 'green'));
    p.line = ''; p.caret = 0; p.historyIndex = p.history.length; p.savedLine = '';
  }
  function redraw(p) {
    const width = Math.max(p.term.cols, 2);
    const previousRow = Math.floor((2 + p.drawnCaret) / width);
    let out = '\r' + (previousRow ? `\x1b[${previousRow}A` : '') + '\x1b[J';
    out += color(p.kind === 'agent' ? '› ' : '❯ ', p.kind === 'agent' ? 'cyan' : 'green') + p.line;
    const endRow = Math.floor((2 + p.line.length) / width);
    const targetRow = Math.floor((2 + p.caret) / width);
    const targetCol = (2 + p.caret) % width;
    out += '\r' + (endRow > targetRow ? `\x1b[${endRow-targetRow}A` : '') + (targetCol ? `\x1b[${targetCol}C` : '');
    p.term.write(out); p.drawnCaret = p.caret;
  }
  const commands = ['help','pwd','ls','git status','git diff','npm test','clear','echo','history'];
  function output(p, value = '') { p.term.writeln(value); }
  function outputText(p, value) { String(value ?? '').split(/\r?\n/).forEach(line => output(p, clean(line))); }
  function writeConversation(p, message) {
    const s = p.session;
    if (message.kind === 'handoff' || message.role === 'handoff') {
      output(p, color('── Agent handoff ──', 'amber'));
      if (message.fromProvider) output(p, color(`${message.fromProvider} · ${message.fromModel || 'Default'} → ${message.toProvider || message.provider || s.agent.provider} · ${message.toModel || message.model || s.agent.model}`, 'cyan'));
      outputText(p, message.summary || message.contextSummary || message.text);
      output(p, color('Same task · conversation, files, and worktree retained', 'faint'));
    } else {
      const isUser = message.kind === 'user' || message.role === 'user';
      output(p, color(isUser ? 'You' : `${message.provider || s.agent.provider} · ${message.model || s.agent.model}`, isUser ? 'bold' : 'cyan'));
      outputText(p, message.text);
    }
    output(p);
  }
  function appendWithoutLosingInput(p, message) {
    if (!p.opened || p.executing) { p.notifications.push(message); return; }
    const saved = {line:p.line,caret:p.caret,historyIndex:p.historyIndex,savedLine:p.savedLine};
    const row = Math.floor((2 + p.drawnCaret) / Math.max(p.term.cols, 2));
    p.term.write('\r' + (row ? `\x1b[${row}A` : '') + '\x1b[J\r\n');
    writeConversation(p, message);
    prompt(p);
    Object.assign(p, saved); p.drawnCaret = 0; redraw(p);
  }
  function flushNotifications(p) {
    if (!p.opened || p.executing) return;
    const pending = p.notifications.splice(0);
    pending.forEach(message => appendWithoutLosingInput(p, message));
  }
  function updateAgentHeaders(s) {
    allAgentPanes(s).forEach(p => {
      p.el.setAttribute('aria-label', `${agentLabel(s,p)} agent session`);
      p.el.querySelector('.iterm-pane-title').innerHTML = `›_ ${esc(agentLabel(s,p))} <span class="iterm-pane-badge">Agent</span>`;
    });
  }
  function run(p, raw) {
    const s = p.session, task = s.task, input = raw.trim();
    if (input && p.history.at(-1) !== input) p.history.push(input);
    p.drawnCaret = 0;
    if (!input) { prompt(p, false); return; }
    const command = input.split(/\s+/)[0];
    if (input === 'clear') { p.term.clear(); prompt(p); return; }
    if (input === 'help' || input === '?') {
      output(p, color(p.kind === 'agent' ? 'Agent session · local simulation' : 'zsh · local simulation', 'bold'));
      output(p, '  pwd             Show this worktree path');
      output(p, '  ls              List sample workspace files');
      output(p, '  git status      Show task changes');
      output(p, '  git diff        Print the sample diff');
      output(p, '  npm test        Simulate a verification run');
      output(p, '  echo <text>     Print text');
      output(p, '  history         Show this pane’s commands');
      output(p, '  clear           Clear the viewport');
      output(p, color('  ↑/↓ history · Tab complete · Ctrl+C cancel · Ctrl+L clear', 'faint'));
      if (p.kind === 'agent') output(p, '  Or type a message to the simulated agent.');
    } else if (input === 'pwd') output(p, path(s));
    else if (input === 'ls' || input === 'ls -la' || input === 'ls -l') {
      output(p, `${color('src/', 'cyan')}  ${color('docs/', 'cyan')}  ${color('tests/', 'cyan')}  package.json  README.md`);
      output(p, color('Sample directory listing', 'faint'));
    } else if (input === 'git status' || input === 'git status --short') {
      if (input === 'git status') { output(p, `On branch ${clean(task.branch)}`); output(p); }
      if (task.files?.length) task.files.forEach(f => output(p, color(`  ${f.before?.length ? 'modified:' : 'new file:'} ${f.path}`, 'green')));
      else output(p, 'No changed files yet.');
      output(p, color('Sample Git state · no Git command was executed', 'faint'));
    } else if (input === 'git diff' || input === 'git diff --stat') {
      if (!task.files?.length) output(p, 'No changes to show yet.');
      (task.files || []).forEach(f => {
        output(p, color(`diff --git a/${f.path} b/${f.path}`, 'bold'));
        if (input.endsWith('--stat')) output(p, `${clean(f.path)}  +${f.additions} −${f.deletions}`);
        else { (f.before || []).forEach(l => output(p, color('- ' + l, 'red'))); (f.after || []).forEach(l => output(p, color('+ ' + l, 'green'))); }
      });
      output(p, color('Illustrative diff · open Changes to inspect and review', 'faint'));
    } else if (/^(npm|pnpm|yarn) (run )?test\b/.test(input)) {
      output(p, color('> verification · simulated run', 'faint'));
      if(task.status==='waiting'){output(p,color('Verification is queued: '+task.summary,'amber'));output(p,'No checks have run. Dependencies must finish first.');}
      else if (task.retryCommand && task.status === 'needs-input') {
        output(p, color(`ECONNREFUSED 127.0.0.1:${task.port}`, 'red'));
        output(p, 'The preview server is unavailable. Answer the task’s blocker to continue.');
        output(p, color('No tests ran. This is simulated output.', 'amber'));
      } else {
        output(p, color('✓ Workspace configuration', 'green'));
        output(p, color('✓ Targeted behavior checks', 'green'));
        output(p, color('✓ Keyboard and empty-state checks', 'green'));
        output(p); output(p, color('3 demo checks passed · 0.42s', 'green'));
        output(p, color('Simulation only · task status has not changed', 'faint'));
      }
    } else if (command === 'echo') output(p, clean(input.slice(4).trim()).replace(/^(["'])(.*)\1$/, '$2'));
    else if (input === 'history') p.history.forEach((line, index) => output(p, `${String(index + 1).padStart(4)}  ${clean(line)}`));
    else if (input === 'exit') { closePane(s, p.id); return; }
    else if (p.kind === 'agent') {
      output(p); output(p, color(agentLabel(s,p), 'cyan'));
      if(task.status === 'paused') {
        output(p, color('This task is paused. Resume it before sending an instruction.', 'amber'));
        output(p, 'Your command remains in this pane’s history.');
      } else {
        output(p, `I’ve noted: “${clean(input)}”`);
        output(p, task.status==='waiting'?'Instruction queued until dependencies finish.':'This is a local demo response. No model request was sent.');
        s.callbacks.onAnswer?.(input);
      }
    } else {
      output(p, color(`Demo shell: “${clean(input)}” is not simulated.`, 'amber'));
      output(p, 'Type help to see supported commands. Nothing was executed.');
    }
    output(p); prompt(p); p.drawnCaret = 0;
    updateStatus(s);
  }
  function complete(p) {
    const options = commands.filter(c => c.startsWith(p.line));
    if (options.length === 1) { p.line = options[0] + ' '; p.caret = p.line.length; redraw(p); }
    else if (options.length) { p.term.write('\r\n'); output(p, options.join('   ')); const value = p.line; prompt(p, false); p.line = value; p.caret = value.length; p.drawnCaret = 0; redraw(p); }
    else p.term.write('\x07');
  }
  function data(p, value) {
    if (value === '\x1b[A' || value === '\x1bOA') {
      if (p.historyIndex === p.history.length) p.savedLine = p.line;
      p.historyIndex = Math.max(0, p.historyIndex - 1); p.line = p.history[p.historyIndex] || p.line; p.caret = p.line.length; redraw(p); return;
    }
    if (value === '\x1b[B' || value === '\x1bOB') { p.historyIndex = Math.min(p.history.length, p.historyIndex + 1); p.line = p.historyIndex === p.history.length ? p.savedLine : p.history[p.historyIndex]; p.caret = p.line.length; redraw(p); return; }
    if (value === '\x1b[D' || value === '\x1bOD') { p.caret = Math.max(0,p.caret-1); redraw(p); return; }
    if (value === '\x1b[C' || value === '\x1bOC') { p.caret = Math.min(p.line.length,p.caret+1); redraw(p); return; }
    if (value === '\x1b[3~') { p.line=p.line.slice(0,p.caret)+p.line.slice(p.caret+1);redraw(p);return; }
    if (value.startsWith('\x1b')) return;
    for (const char of value.replace(/\r\n/g,'\r')) {
      if (char === '\r' || char === '\n') { p.caret=p.line.length;redraw(p);p.term.write('\r\n');p.executing=true;try{run(p,p.line);}finally{p.executing=false;flushNotifications(p);} }
      else if (char === '\x03') { p.term.write('^C\r\n'); prompt(p);p.drawnCaret=0; }
      else if (char === '\x0c') { const line=p.line;p.term.clear();prompt(p);p.line=line;p.caret=line.length;p.drawnCaret=0;redraw(p); }
      else if (char === '\x7f' || char === '\b') { if(p.caret){p.line=p.line.slice(0,p.caret-1)+p.line.slice(p.caret);p.caret--;redraw(p);} }
      else if (char === '\t') complete(p);
      else if (char === '\x04') { if(!p.line){closePane(p.session,p.id);return;}p.line=p.line.slice(0,p.caret)+p.line.slice(p.caret+1);redraw(p); }
      else if (char === '\x17') {const before=p.line.slice(0,p.caret);const shortened=before.replace(/\S+\s*$|^\s+$/, '');p.line=shortened+p.line.slice(p.caret);p.caret=shortened.length;redraw(p);}
      else if (char === '\x02') {p.caret=Math.max(0,p.caret-1);redraw(p);}
      else if (char === '\x06') {p.caret=Math.min(p.line.length,p.caret+1);redraw(p);}
      else if (char === '\x01') {p.caret=0;redraw(p);}
      else if (char === '\x05') {p.caret=p.line.length;redraw(p);}
      else if (char === '\x15') {p.line=p.line.slice(p.caret);p.caret=0;redraw(p);}
      else if (char.charCodeAt(0)>=32 && p.line.length<2000) {p.line=p.line.slice(0,p.caret)+char+p.line.slice(p.caret);p.caret++;redraw(p);}
    }
  }
  function seed(p) {
    const t=p.session.task;
    if(p.kind==='agent') {
      output(p,color(`${agentLabel(p.session,p)}  /  Agent session`, 'bold'));
      output(p,color('LOCAL SIMULATION · no agent process is connected', 'faint'));output(p);
      output(p,color(`Task  ${t.title}`, 'cyan'));
      output(p,color(`Repo  ${t.repo}  ·  ${t.branch}`, 'faint'));output(p);
      (t.steps||[]).forEach(s=>output(p,color(`${s.state==='complete'?'✓':s.state==='blocked'?'!':s.state==='current'?'›':'·'} ${s.title}`,s.state==='complete'?'green':s.state==='blocked'?'amber':s.state==='current'?'cyan':'faint')));
      output(p);output(p,clean(t.summary));
      if(t.status==='waiting'){output(p,color('WAITING · '+t.summary,'amber'));}
      if(t.status==='needs-input'){output(p);output(p,color(t.question||'Waiting for your input', 'amber'));}
      if(t.messages?.length){output(p);output(p,color('Recent task conversation · shared with Chat', 'faint'));output(p);t.messages.slice(-3).forEach(message=>writeConversation(p,message));}
      output(p);output(p,color('Type a message, or help for demo commands.', 'faint'));output(p);
    } else if(p.kind==='server') {
      output(p,color('$ npm run dev', 'faint'));output(p);
      if(t.status==='waiting'||t.accessMode==='read'){output(p,color('No development server for this session.','faint'));output(p,clean(t.status==='waiting'?t.summary:'This session reads the integration snapshot.'));}
      else if(t.retryCommand&&t.status==='needs-input'){output(p,color('Preview server stopped', 'red'));output(p,`Port ${t.port} is not accepting connections.`);output(p,color('Resolve the blocker from the task conversation.', 'amber'));}
      else{output(p,color('Development server ready · simulated', 'green'));output(p,`  Local:    http://localhost:${t.port}/`);output(p,'  Network:  isolated worktree');output(p);output(p,color('16:42:18  GET /              200    18 ms', 'faint'));output(p,color('16:42:19  GET /src/main.tsx  200     4 ms', 'faint'));}
      output(p);output(p,color('Demo output only. No server is running here.', 'faint'));output(p);
    } else {
      output(p,color('zsh  ·  worktree shell', 'bold'));output(p,color('LOCAL SIMULATION · commands do not reach your computer', 'faint'));output(p);
      output(p,color('❯ pwd', 'green'));output(p,path(p.session));output(p);
      output(p,color('❯ git status --short', 'green'));
      if(t.files?.length)t.files.forEach(f=>output(p,color(` ${f.before?.length?'M':'A'} ${f.path}`, 'green')));else output(p,'No changed files yet.');
      output(p);output(p,color('Type help · select text to copy · ↑ for history', 'faint'));output(p);
      p.history.push('pwd','git status --short');
    }
    prompt(p);p.drawnCaret=0;flushNotifications(p);
  }
  function createPane(s,kind='shell',agent=null) {
    const p={id:'pane-'+(++sequence),session:s,kind,agent,line:'',caret:0,drawnCaret:0,history:[],historyIndex:0,savedLine:'',opened:false,executing:false,notifications:[],fontLoaded:monoFontReady};
    p.el=document.createElement('section');p.el.className='iterm-pane';p.el.dataset.paneId=p.id;
    p.el.setAttribute('aria-label',kind==='agent'?`${agentLabel(s,p)} agent session`:kind==='server'?'Development server terminal':'Worktree shell');
    p.el.innerHTML=`<div class="iterm-pane-header"><span class="iterm-pane-title">${kind==='agent'?'›_ '+esc(agentLabel(s,p)):kind==='server'?'◉ Dev server':'›_ zsh'} <span class="iterm-pane-badge">${kind==='agent'?'Agent':kind==='server'?'Output':'Shell'}</span></span><span class="iterm-pane-actions">${button('⤢','zoom','Maximize pane (⇧⌘Enter)',`data-pane-id="${p.id}"`)}${button('×','close-pane','Close pane (⌘W)',`data-pane-id="${p.id}"`)}</span></div><div class="iterm-terminal"></div>`;
    p.term=new window.Terminal({fontFamily:monoFontReady?loadedFontFamily:initialFontFamily,fontSize:12,lineHeight:1.45,cursorBlink:true,cursorStyle:'bar',cursorInactiveStyle:'outline',scrollback:5000,convertEol:true,screenReaderMode:true,allowProposedApi:false,altClickMovesCursor:false,ignoreBracketedPasteMode:true,theme:{background:'#15171b',foreground:'#d5d8df',cursor:'#76d6d1',cursorAccent:'#15171b',selectionBackground:'#3d6266',selectionInactiveBackground:'#303d46',black:'#1b1c22',red:'#ef8c7e',green:'#92cda4',yellow:'#e8c486',blue:'#94b5ef',magenta:'#c2a0df',cyan:'#79cdd0',white:'#dfe1e6',brightBlack:'#78808e',brightWhite:'#ffffff'}});
    p.fit=new window.FitAddon.FitAddon();p.term.loadAddon(p.fit);
    p.term.onData(value=>data(p,value));
    p.term.onResize(()=>{if(current===s)updateStatus(s);});
    p.term.attachCustomKeyEventHandler(e=>{if(e.type!=='keydown')return !e.__canopodTerminalHandled;return !handleShortcut(e);});
    p.el.addEventListener('pointerdown',e=>{activatePane(s,p.id,false);if(!e.target.closest('button'))updateStatus(s);});
    p.el.addEventListener('focusin',()=>activatePane(s,p.id,false));
    return p;
  }
  function newTab(s,initial=false){
    const tab={id:'tab-'+(++sequence),title:initial?'Agent + shell':`Shell ${s.tabs.filter(t=>t.title.startsWith('Shell')).length+1}`,panes:[],activePane:null,zoom:false};
    const first=createPane(s,initial?'agent':'shell');tab.panes.push(first);tab.activePane=first.id;tab.tree={pane:first.id};
    if(initial){const second=createPane(s);tab.panes.push(second);tab.activePane=second.id;tab.tree={direction:'row',ratio:.54,first:tab.tree,second:{pane:second.id}};}
    s.tabs.push(tab);s.activeTab=tab.id;return tab;
  }
  function renderTabs(s) {
    const previewSelected=s.preview.mode!=='terminal';
    s.el.querySelector('.iterm-tabs').innerHTML=s.tabs.map((t,i)=>`<div class="iterm-tab-wrap ${t.id===s.activeTab&&!previewSelected?'active':''}"><button type="button" class="iterm-tab" role="tab" id="iterm-${t.id}" aria-selected="${t.id===s.activeTab&&!previewSelected}" aria-controls="iterm-panel-${s.task.id}" tabindex="${t.id===s.activeTab&&!previewSelected?'0':'-1'}" data-terminal-action="tab" data-tab-id="${t.id}" title="${esc(t.title)} (⌘${i+1})"><span class="iterm-tab-icon">${t.title==='Dev server'?'◉':'›_'}</span><span class="iterm-tab-label">${esc(t.title)}</span><kbd>⌘${i+1}</kbd></button><button type="button" class="iterm-tab-close" data-terminal-action="close-tab" data-tab-id="${t.id}" aria-label="Close ${esc(t.title)} tab" title="Close tab">×</button></div>`).join('')+`<div class="iterm-tab-wrap iterm-preview-tab-wrap ${previewSelected?'active':''}"><button type="button" class="iterm-tab iterm-preview-tab" role="tab" id="iterm-preview-tab-${s.task.id}" aria-selected="${previewSelected}" aria-controls="iterm-preview-${s.task.id}" tabindex="${previewSelected?'0':'-1'}" data-terminal-action="preview-tab" aria-label="Web preview" title="Web preview · sample app"><span class="iterm-tab-icon" aria-hidden="true">▣</span><span class="iterm-tab-label">Web preview</span></button></div>`;
  }
  function revealSelectedTab(s) {
    const strip=s.el.querySelector('.iterm-tabs'),selected=strip.querySelector('[role="tab"][aria-selected="true"]');
    if(!selected||!strip.clientWidth)return;
    const bounds=strip.getBoundingClientRect(),tab=selected.getBoundingClientRect();
    // Scroll the tab strip itself, never the app/page or terminal viewport.
    if(tab.left<bounds.left)strip.scrollLeft-=bounds.left-tab.left;
    else if(tab.right>bounds.right)strip.scrollLeft+=tab.right-bounds.right;
  }
  function loadPreview(s,reload=false) {
    if(s.preview.loaded&&!reload)return;
    const content=s.el.querySelector('.iterm-preview-content');
    try {
      s.preview.url=String(s.callbacks.previewURL?.(s.task)||`http://localhost:${s.task.port||3000}/`);
      content.innerHTML=s.callbacks.renderPreview?.(s.task)||`<div class="mini-app"><h2>${esc(s.task.repo)} web preview</h2><p>${esc(s.task.title)}</p><p>This sample view is part of the interactive design prototype.</p></div>`;
    } catch {
      content.innerHTML='<div class="iterm-preview-empty"><h2>Sample preview unavailable</h2><p>Reload the preview to try again. Your terminal sessions are retained.</p></div>';
    }
    s.preview.loaded=true;if(reload)s.preview.reloadCount++;
    const url=s.el.querySelector('.iterm-preview-url');url.textContent=s.preview.url;url.title=s.preview.url;
  }
  function updatePreviewDivider(s) {
    const divider=s.el.querySelector('.iterm-preview-divider');
    const stacked=getComputedStyle(s.el.querySelector('.iterm-workspace-content')).flexDirection==='column';
    divider.setAttribute('aria-orientation',stacked?'horizontal':'vertical');
    divider.setAttribute('aria-valuenow',String(Math.round(s.preview.ratio*100)));
    s.el.style.setProperty('--iterm-terminal-ratio',String(s.preview.ratio));
    s.el.style.setProperty('--iterm-preview-ratio',String(1-s.preview.ratio));
  }
  // Preview switches only visibility and flex layout: no terminal node, draft,
  // buffer, or preview content is recreated by changing the workspace view.
  function updatePreviewLayout(s) {
    const p=s.preview,previewVisible=p.mode!=='terminal';
    s.el.classList.toggle('preview-mode',p.mode==='preview');
    s.el.classList.toggle('preview-split',p.mode==='split'&&!p.fullScreen);
    s.el.classList.toggle('preview-fullscreen',p.fullScreen);
    s.el.querySelector('.iterm-terminal-content').hidden=p.mode==='preview'||p.fullScreen;
    s.el.querySelector('.iterm-preview').hidden=!previewVisible;
    s.el.querySelector('.iterm-preview-divider').hidden=p.mode!=='split'||p.fullScreen;
    for(const [action,mode] of [['preview-only','preview'],['preview-split','split']])s.el.querySelector(`[data-terminal-action="${action}"]`).setAttribute('aria-pressed',String(p.mode===mode));
    const full=s.el.querySelector('[data-terminal-action="preview-fullscreen"]');
    full.textContent=p.fullScreen?'Restore':'Full screen';
    full.setAttribute('aria-label',p.fullScreen?'Restore preview layout':'Full-screen preview');
    full.title=p.fullScreen?'Restore preview layout (Escape)':'Full-screen preview';
    full.setAttribute('aria-pressed',String(p.fullScreen));
    updatePreviewDivider(s);scheduleFit(s);updateStatus(s);
  }
  function showPreview(s,mode='preview',focusIt=true) {
    if(!['terminal','preview','split'].includes(mode))mode='preview';
    s.preview.mode=mode;s.preview.fullScreen=false;
    if(mode!=='terminal')loadPreview(s);
    renderTabs(s);renderToolbar(s);updatePreviewLayout(s);
    if(focusIt) {
      if(mode==='terminal')focus();
      else s.el.querySelector('.iterm-preview').focus({preventScroll:true});
    }
  }
  function openPreview(mode='preview') {if(current)showPreview(current,mode);}
  function togglePreviewFullscreen(s) {
    if(s.preview.fullScreen) {
      s.preview.fullScreen=false;s.preview.mode=s.preview.restoreMode||'preview';
    } else {
      s.preview.restoreMode=s.preview.mode==='terminal'?'preview':s.preview.mode;
      s.preview.mode='preview';s.preview.fullScreen=true;loadPreview(s);
    }
    renderTabs(s);renderToolbar(s);updatePreviewLayout(s);
  }
  function selectTerminal(s,id=s.activeTab) {
    s.activeTab=id;
    if(s.el.querySelector('.iterm-panes').dataset.tabId===id)showPreview(s,'terminal',false);
    else {s.preview.mode='terminal';s.preview.fullScreen=false;render(s);}
  }
  function wirePreviewDivider(s) {
    const divider=s.el.querySelector('.iterm-preview-divider'),workspace=s.el.querySelector('.iterm-workspace-content');
    const size=value=>{s.preview.ratio=Math.max(.2,Math.min(.8,value));updatePreviewDivider(s);scheduleFit(s);};
    divider.addEventListener('pointerdown',e=>{
      e.preventDefault();divider.setPointerCapture(e.pointerId);divider.classList.add('dragging');
      const move=event=>{const box=workspace.getBoundingClientRect(),stacked=getComputedStyle(workspace).flexDirection==='column';size(stacked?(event.clientY-box.top)/box.height:(event.clientX-box.left)/box.width);};
      const stop=()=>{divider.classList.remove('dragging');divider.removeEventListener('pointermove',move);divider.removeEventListener('pointerup',stop);divider.removeEventListener('pointercancel',stop);};
      divider.addEventListener('pointermove',move);divider.addEventListener('pointerup',stop);divider.addEventListener('pointercancel',stop);
    });
    divider.addEventListener('keydown',e=>{
      const stacked=getComputedStyle(workspace).flexDirection==='column',keys=stacked?['ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight'];
      if(![...keys,'Home','End'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();size(e.key==='Home'?.2:e.key==='End'?.8:s.preview.ratio+(e.key===keys[0]?-.05:.05));
    });
  }
  function createSession(task,callbacks){
    const s={task,callbacks,compact:false,agent:{provider:task.provider,model:task.model||'Default'},tabs:[],activeTab:null,find:{query:'',index:-1,matches:[]},preview:{mode:'terminal',fullScreen:false,restoreMode:'preview',ratio:.5,loaded:false,reloadCount:0,url:''},frame:0};
    s.el=document.createElement('div');s.el.className='iterm-surface';
    s.el.innerHTML='<div class="iterm-tabbar"><div class="iterm-workspace-tools"></div><div class="iterm-tabs" role="tablist" aria-label="Terminal tabs"></div><button type="button" class="iterm-new-tab" data-terminal-action="new-tab" aria-label="New terminal tab (⌘T)" title="New terminal tab (⌘T)">+</button><div class="iterm-workspace-trailing"></div></div><div class="iterm-toolbar"></div><div class="iterm-workspace-content"><div class="iterm-terminal-content"><div class="iterm-find" hidden><label class="iterm-find-label">Find in terminal <input class="iterm-find-input" type="search" aria-label="Find in active terminal" placeholder="Find in this pane…"></label><span class="iterm-find-count" role="status"></span><button type="button" class="iterm-action" data-terminal-action="find-prev" aria-label="Previous match">↑</button><button type="button" class="iterm-action" data-terminal-action="find-next" aria-label="Next match">↓</button><button type="button" class="iterm-action" data-terminal-action="find-close" aria-label="Close terminal search">×</button></div><div class="iterm-panes"></div></div><div class="iterm-preview-divider" role="separator" tabindex="0" aria-label="Resize terminal and web preview" aria-orientation="vertical" aria-valuemin="20" aria-valuemax="80" aria-valuenow="50" hidden></div><section class="iterm-preview" role="tabpanel" aria-label="Web preview" tabindex="-1" hidden><div class="iterm-preview-toolbar"><div class="iterm-preview-address"><span class="iterm-preview-url"></span><span class="iterm-preview-demo">Demo</span></div><div class="iterm-preview-controls"></div></div><div class="iterm-preview-content"></div><div class="iterm-preview-status">Sample app · Terminal sessions retained · No live server connection</div></section></div><div class="iterm-statusbar"></div>';
    newTab(s,!task.shellOnly);
    if(!task.shellOnly){const dev={id:'tab-'+(++sequence),title:'Dev server',panes:[createPane(s,'server')],zoom:false};dev.activePane=dev.panes[0].id;dev.tree={pane:dev.activePane};s.tabs.push(dev);}
    const preview=s.el.querySelector('.iterm-preview');preview.id=`iterm-preview-${task.id}`;preview.setAttribute('aria-labelledby',`iterm-preview-tab-${task.id}`);
    s.el.querySelector('.iterm-preview-controls').innerHTML=button('Preview only','preview-only','Preview only')+button('Split with terminal','preview-split','Split with terminal')+button('Full screen','preview-fullscreen','Full-screen preview')+button('Reload','preview-reload','Reload preview')+button('× Close','preview-close','Close web preview');
    wirePreviewDivider(s);
    s.el.addEventListener('keydown',e=>{if(s.preview.fullScreen&&(e.key==='Tab'||e.key==='Escape'))handleShortcut(e);});
    s.el.addEventListener('click',e=>{
      const b=e.target.closest('[data-terminal-action]');if(!b||b.disabled)return;
      const a=b.dataset.terminalAction;b.closest('.iterm-more')?.removeAttribute('open');
      if(b.dataset.paneId)activatePane(s,b.dataset.paneId,false);
      switch(a){
        case'new-tab':newTab(s);selectTerminal(s);break;
        case'tab':selectTerminal(s,b.dataset.tabId);break;
        case'close-tab':closeTab(s,b.dataset.tabId);break;
        case'split-row':split(s,'row');break;
        case'split-column':split(s,'column');break;
        case'close-pane':closePane(s,b.dataset.paneId);break;
        case'zoom':zoom(s);break;
        case'workspace-focus':if(s.preview.fullScreen)togglePreviewFullscreen(s);s.callbacks.onFocus?.();break;
        case'find':openFind(s);return;
        case'find-next':search(s,1);return;
        case'find-prev':search(s,-1);return;
        case'find-close':closeFind(s);break;
        case'preview':case'preview-tab':case'preview-only':showPreview(s);return;
        case'preview-split':showPreview(s,'split');return;
        case'preview-fullscreen':togglePreviewFullscreen(s);return;
        case'preview-close':showPreview(s,'terminal');return;
        case'preview-reload':loadPreview(s,true);return;
        case'changes':if(s.preview.fullScreen)togglePreviewFullscreen(s);s.callbacks.onInspect?.('changes');return;
      }
      focus();
    });
    s.el.querySelector('.iterm-find-input').addEventListener('input',e=>{s.find.query=e.target.value;s.find.index=-1;search(s,1);});
    s.el.querySelector('.iterm-find-input').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search(s,e.shiftKey?-1:1);}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeFind(s);focus();}});
    s.observer=new ResizeObserver(()=>{updatePreviewDivider(s);scheduleFit(s);});
    return s;
  }
  function replaceLeaf(node,id,replacement){if(node.pane===id)return replacement;if(node.pane)return node;return {...node,first:replaceLeaf(node.first,id,replacement),second:replaceLeaf(node.second,id,replacement)};}
  function removeLeaf(node,id){if(node.pane)return node.pane===id?null:node;const first=removeLeaf(node.first,id),second=removeLeaf(node.second,id);return !first?second:!second?first:{...node,first,second};}
  function split(s,direction){const t=activeTab(s);if(t.panes.length>=3){notice(s,'The demo supports up to three panes per tab. Open another tab for more.');return;}const p=createPane(s);t.tree=replaceLeaf(t.tree,t.activePane,{direction,ratio:.5,first:{pane:t.activePane},second:{pane:p.id}});t.panes.push(p);t.activePane=p.id;t.zoom=false;render(s);}
  function closePane(s,id){const t=activeTab(s),index=t.panes.findIndex(p=>p.id===(id||t.activePane));if(index<0)return;const [p]=t.panes.splice(index,1);p.term.dispose();t.tree=removeLeaf(t.tree,p.id);if(!t.panes.length){closeTab(s,t.id);return;}if(t.activePane===p.id)t.activePane=t.panes[Math.min(index,t.panes.length-1)].id;t.zoom=false;render(s);}
  function closeTab(s,id){const index=s.tabs.findIndex(t=>t.id===(id||s.activeTab));if(index<0)return;const [tab]=s.tabs.splice(index,1);tab.panes.forEach(p=>p.term.dispose());if(!s.tabs.length)newTab(s);else if(s.activeTab===tab.id)s.activeTab=s.tabs[Math.min(index,s.tabs.length-1)].id;render(s);}
  function zoom(s){const t=activeTab(s);if(t.panes.length<2){notice(s,'Split this terminal first to maximize a pane.');return;}t.zoom=!t.zoom;render(s);}
  function activatePane(s,id,focusIt=true){const t=activeTab(s);if(!t?.panes.some(p=>p.id===id))return;t.activePane=id;t.panes.forEach(p=>p.el.classList.toggle('active',p.id===id));updateStatus(s);if(focusIt)activePane(s)?.term.focus();}
  function treeElement(s,node){
    const t=activeTab(s);
    if(node.pane){const p=t.panes.find(p=>p.id===node.pane);p.el.classList.toggle('active',p.id===t.activePane);p.el.classList.toggle('zoomed',t.zoom);p.el.style.flex='1 1 0';return p.el;}
    const el=document.createElement('div');el.className='iterm-split-'+node.direction;
    const first=treeElement(s,node.first),second=treeElement(s,node.second),divider=document.createElement('div');
    divider.className='iterm-divider '+(node.direction==='row'?'vertical':'horizontal');divider.tabIndex=0;divider.setAttribute('role','separator');divider.setAttribute('aria-label','Resize terminal panes');divider.setAttribute('aria-orientation',node.direction==='row'?'vertical':'horizontal');divider.setAttribute('aria-valuemin','15');divider.setAttribute('aria-valuemax','85');
    const size=()=>{first.style.flex=`${node.ratio} 1 0`;second.style.flex=`${1-node.ratio} 1 0`;divider.setAttribute('aria-valuenow',String(Math.round(node.ratio*100)));scheduleFit(s);};
    divider.addEventListener('pointerdown',e=>{e.preventDefault();divider.setPointerCapture(e.pointerId);divider.classList.add('dragging');const move=ev=>{const box=el.getBoundingClientRect();const offset=node.direction==='row'?ev.clientX-box.left:ev.clientY-box.top;const extent=node.direction==='row'?box.width:box.height;node.ratio=Math.max(.15,Math.min(.85,offset/extent));size();};const stop=()=>{divider.classList.remove('dragging');divider.removeEventListener('pointermove',move);divider.removeEventListener('pointerup',stop);divider.removeEventListener('pointercancel',stop);};divider.addEventListener('pointermove',move);divider.addEventListener('pointerup',stop);divider.addEventListener('pointercancel',stop);});
    divider.addEventListener('keydown',e=>{const relevant=node.direction==='row'?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown'];if(!relevant.includes(e.key))return;e.preventDefault();node.ratio=Math.max(.15,Math.min(.85,node.ratio+(e.key===relevant[1]?.05:-.05)));size();});
    el.append(first,divider,second);size();return el;
  }
  function updateTerminalTools(s) {
    const unavailable=s.preview.mode==='preview'||s.preview.fullScreen;
    for(const item of s.el.querySelectorAll('.iterm-toolbar [data-terminal-action],.iterm-compact-actions [data-terminal-action]')){
      const action=item.dataset.terminalAction;
      if(['split-row','split-column','find','close-pane','close-tab','zoom'].includes(action))item.disabled=unavailable||(action==='zoom'&&activeTab(s).panes.length<2);
    }
  }
  function renderToolbar(s) {
    const tab=activeTab(s),tabbar=s.el.querySelector('.iterm-tabbar');
    s.el.classList.toggle('compact-terminal',s.compact);
    s.el.classList.toggle('single-pane',tab.panes.length===1);
    s.el.classList.toggle('has-splits',tab.panes.length>1);
    // Only controller-owned tools are replaced. The host's leading/trailing
    // slots and all xterm pane elements remain untouched across renders.
    tabbar.querySelector(':scope > .iterm-compact-actions')?.remove();
    const toolbar=s.el.querySelector('.iterm-toolbar');
    toolbar.innerHTML=`<span class="iterm-path" title="${esc(path(s))}">⑂ <strong>${esc(s.task.repo)}</strong><span class="iterm-toolbar-divider">/</span><span>${esc(s.task.branch)}</span></span><span class="iterm-split-menu">${button('◫','split-row','Split side-by-side (⌘D)')}${button('⊟','split-column','Split top and bottom (⇧⌘D)')}${button('⌕','find','Find in terminal (⌘F)')}${button('↗ Preview','preview','Inspect app preview')}${button('± Changes','changes','Inspect changes')}</span>`;
    if(!s.compact){updateTerminalTools(s);return;}
    const menu=toolbar.querySelector('.iterm-split-menu');
    menu.classList.add('iterm-compact-actions');
    const overflow=document.createElement('details');
    overflow.className='iterm-more';
    overflow.innerHTML='<summary aria-label="Terminal actions" title="Terminal actions">⋯</summary><div class="iterm-more-menu" aria-label="Terminal actions"></div>';
    const items=overflow.querySelector('.iterm-more-menu');
    for(const action of ['split-column','preview','changes']) {
      const item=menu.querySelector(`[data-terminal-action="${action}"]`);
      if(action==='split-column')item.textContent='Split top and bottom';
      items.append(item);
    }
    items.insertAdjacentHTML('beforeend',button(tab.zoom?'Restore split panes':'Maximize active pane','zoom',tab.zoom?'Restore split panes (⇧⌘Enter)':'Maximize active pane (⇧⌘Enter)',tab.panes.length<2?'disabled':''));
    if(s.callbacks.onFocus)items.insertAdjacentHTML('beforeend',button('Focus workspace','workspace-focus','Toggle workspace focus (⌘Enter)'));
    items.insertAdjacentHTML('beforeend',button('Close active pane','close-pane','Close active pane (⌘W)')+button('Close active tab','close-tab','Close active terminal tab',`data-tab-id="${tab.id}"`));
    menu.append(overflow);
    tabbar.insertBefore(menu,tabbar.querySelector('.iterm-workspace-trailing'));
    updateTerminalTools(s);
    overflow.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||!overflow.open)return;
      e.preventDefault();e.stopPropagation();e.__canopodTerminalHandled=true;
      overflow.open=false;overflow.querySelector('summary').focus();
    });
  }
  function setCompact(flag=true) {
    const s=current;if(!s)return null;
    if(s.compact!==Boolean(flag)) {
      s.compact=Boolean(flag);renderToolbar(s);updateStatus(s);scheduleFit(s);
    }
    return {leading:s.el.querySelector('.iterm-workspace-tools'),trailing:s.el.querySelector('.iterm-workspace-trailing')};
  }
  function render(s){
    const tab=activeTab(s);if(!tab)return;
    s.el.classList.toggle('zoomed',tab.zoom);
    renderTabs(s);
    renderToolbar(s);
    const panes=s.el.querySelector('.iterm-panes');panes.dataset.tabId=tab.id;panes.id=`iterm-panel-${s.task.id}`;panes.setAttribute('role','tabpanel');panes.setAttribute('aria-labelledby','iterm-'+tab.id);panes.replaceChildren(tab.zoom?treeElement(s,{pane:tab.activePane}):treeElement(s,tab.tree));
    for(const p of tab.panes){if(!p.opened&&p.el.isConnected){p.term.open(p.el.querySelector('.iterm-terminal'));p.opened=true;if(isVisible(s)){try{p.fit.fit();}catch{}}seed(p);}}
    updatePreviewLayout(s);
    revealSelectedTab(s);
  }
  function scheduleFit(s){cancelAnimationFrame(s.frame);s.frame=requestAnimationFrame(()=>{if(!surfaceVisible(s))return;revealSelectedTab(s);if(!isVisible(s))return;const tab=activeTab(s);for(const p of tab.panes){if(p.opened&&p.el.isConnected&&p.el.clientWidth&&p.el.clientHeight){try{p.fit.fit();p.term.refresh(0,p.term.rows-1);}catch{}}}updateStatus(s);});}
  function updateStatus(s){const p=activePane(s);if(!p)return;const node=s.el.querySelector('.iterm-statusbar');node.innerHTML=`<span class="iterm-status-left"><span class="iterm-status-path" title="${esc(path(s))}">⑂ ${esc(s.task.repo)} / ${esc(s.task.branch)}</span><span class="iterm-demo-dot"></span><span class="iterm-demo-label">Local demo · Commands simulated</span></span><span class="iterm-status-right"><span title="${p.kind==='agent'?esc(agentLabel(s,p)):'zsh worktree shell'}">${p.kind==='agent'?esc(agentLabel(s,p)):'zsh'}</span><span>${p.term.cols} × ${p.term.rows}</span><span>${activeTab(s).panes.length} ${activeTab(s).panes.length===1?'pane':'panes'}</span></span>`;}
  function search(s,direction=1){const p=activePane(s);if(!p)return;const query=s.find.query.toLocaleLowerCase();const matches=[];if(query){const buffer=p.term.buffer.active;for(let row=0;row<buffer.length;row++){const value=buffer.getLine(row)?.translateToString(true).toLocaleLowerCase()||'';let from=0,index;while((index=value.indexOf(query,from))>=0){matches.push({row,col:index});from=index+Math.max(1,query.length);}}}s.find.matches=matches;s.find.index=matches.length?(s.find.index+direction+matches.length)%matches.length:-1;const count=s.el.querySelector('.iterm-find-count');count.textContent=!query?'':matches.length?`${s.find.index+1} of ${matches.length}`:'No matches';if(matches.length){const match=matches[s.find.index];p.term.select(match.col,match.row,query.length);p.term.scrollToLine(Math.max(0,match.row-3));}else p.term.clearSelection();}
  function openFind(s){const box=s.el.querySelector('.iterm-find');box.hidden=false;const input=box.querySelector('input');input.focus();input.select();scheduleFit(s);}
  function closeFind(s){s.el.querySelector('.iterm-find').hidden=true;activePane(s)?.term.clearSelection();scheduleFit(s);}
  function focus(){if(isVisible(current))activePane(current)?.term.focus();}
  // Layout-only updates keep pane DOM, scrollback, command history, and drafts.
  function layout({focus:shouldFocus=false}={}) {
    const s=current;if(!surfaceVisible(s))return;
    updatePreviewDivider(s);scheduleFit(s);
    if(shouldFocus)requestAnimationFrame(()=>{if(current===s)focus();});
  }
  function handleShortcut(e){
    if(e.__canopodTerminalHandled)return true;
    const s=current;if(!surfaceVisible(s)||e.type&&e.type!=='keydown')return false;
    const key=String(e.key||'').toLowerCase(),modifier=e.metaKey;
    const inSurface=s.el.contains(e.target),field=e.target?.closest?.('input,textarea,select,[contenteditable="true"]');
    if((field&&!inSurface)||e.target?.closest?.('.focus-dock,.focus-rail,.combined-navigator')||document.querySelector('dialog[open]'))return false;
    const inPreview=!!e.target?.closest?.('.iterm-preview'),terminalAvailable=isVisible(s)&&!inPreview;
    let action=null,keepFocus=false;
    if(s.preview.fullScreen&&key==='tab'&&!modifier&&!e.ctrlKey&&!e.altKey){
      action=()=>{
        const items=[...s.el.querySelectorAll('button:not([disabled]),summary,a[href],input,select,textarea,[tabindex="0"]')].filter(node=>!node.closest('[hidden],[inert]')&&node.getClientRects().length>0);
        const index=items.indexOf(document.activeElement),next=e.shiftKey?(index<=0?items.length-1:index-1):(index+1)%items.length;
        items[next]?.focus();
      };keepFocus=true;
    } else if(s.preview.fullScreen&&key==='escape'&&!field){
      action=()=>{togglePreviewFullscreen(s);s.el.querySelector('[data-terminal-action="preview-fullscreen"]').focus();};keepFocus=true;
    } else if(inSurface&&e.target.closest('[role="tab"]')&&['arrowleft','arrowright','home','end'].includes(key)&&!modifier&&!e.altKey){
      action=()=>{
        const count=s.tabs.length+1,index=s.preview.mode==='terminal'?s.tabs.findIndex(t=>t.id===s.activeTab):s.tabs.length;
        const next=key==='home'?0:key==='end'?count-1:(index+(key==='arrowright'?1:count-1))%count;
        if(next===s.tabs.length)showPreview(s,'preview',false);else selectTerminal(s,s.tabs[next].id);
        s.el.querySelector('[role="tab"][aria-selected="true"]').focus();
      };keepFocus=true;
    } else if(modifier&&!e.altKey&&/^[1-9]$/.test(key)){
      action=()=>{const index=Number(key)-1,t=s.tabs[index];if(t)selectTerminal(s,t.id);else if(index===s.tabs.length)showPreview(s);};
    } else if(modifier&&!e.altKey&&key==='t')action=()=>{newTab(s);selectTerminal(s);};
    else if(modifier&&!e.shiftKey&&key==='enter')action=()=>{if(s.preview.fullScreen)togglePreviewFullscreen(s);s.callbacks.onFocus?.();};
    else if(modifier&&!e.altKey&&['w','d','f'].includes(key)||modifier&&e.shiftKey&&key==='enter'||modifier&&e.altKey&&['arrowleft','arrowright','arrowup','arrowdown'].includes(key)||modifier&&!e.altKey&&['[',']'].includes(key)){
      // A preview control must never close/split/search an invisible terminal.
      // Consume terminal-specific shortcuts here so the browser does not close
      // the prototype tab when the focused peer is Web preview.
      if(!terminalAvailable){action=()=>{};keepFocus=true;}
      else if(key==='w')action=()=>closePane(s);
      else if(key==='d')action=()=>split(s,e.shiftKey?'column':'row');
      else if(key==='f'){action=()=>openFind(s);keepFocus=true;}
      else if(key==='enter')action=()=>zoom(s);
      else action=()=>{const t=activeTab(s),index=t.panes.findIndex(p=>p.id===t.activePane);t.activePane=t.panes[(index+(['arrowleft','arrowup','['].includes(key)?t.panes.length-1:1))%t.panes.length].id;if(t.zoom)render(s);else activatePane(s,t.activePane);};
    } else if(terminalAvailable&&key==='escape'&&!s.el.querySelector('.iterm-find').hidden)action=()=>closeFind(s);
    if(!action)return false;
    e.preventDefault();e.stopPropagation();e.__canopodTerminalHandled=true;action();
    if(!keepFocus&&!e.target.closest?.('[role="tab"]'))focus();return true;
  }
  function unmount(){if(!current)return;current.observer.disconnect();cancelAnimationFrame(current.frame);current.el.remove();current=null;}
  function mount(host,task,callbacks={}){
    if(!host||!task)return;
    if(typeof window.Terminal!=='function'||!window.FitAddon?.FitAddon){host.textContent='Terminal renderer is unavailable. Reload the prototype to try again.';return;}
    if(current)unmount();let s=sessions.get(task.id);if(!s){s=createSession(task,callbacks);sessions.set(task.id,s);}s.task=task;s.callbacks=callbacks;s.agent={provider:task.provider,model:task.model||'Default'};updateAgentHeaders(s);current=s;host.replaceChildren(s.el);render(s);s.observer.observe(host);requestAnimationFrame(()=>{if(current===s&&isVisible(s))focus();});
  }
  function reset(ids){if(!ids||ids.includes(current?.task.id))unmount();for(const [id,s] of sessions){if(ids&&!ids.includes(id))continue;s.observer.disconnect();cancelAnimationFrame(s.frame);s.tabs.forEach(t=>t.panes.forEach(p=>p.term.dispose()));sessions.delete(id);}}
  function getSnapshot(taskId){
    const s=taskId ? sessions.get(taskId) : current;
    if(!s)return {taskId:null,tabs:[]};
    return {taskId:s.task.id,provider:s.agent.provider,model:s.agent.model,compact:s.compact,preview:{...s.preview},tabs:s.tabs.map(t=>({id:t.id,title:t.title,active:t.id===s.activeTab,zoomed:t.zoom,panes:t.panes.map(p=>{
      const buffer=p.term.buffer.active,lines=[];
      for(let i=0;i<buffer.length;i++)lines.push(buffer.getLine(i)?.translateToString(true)||'');
      return {id:p.id,active:p.id===t.activePane,kind:p.kind,cols:p.term.cols,rows:p.term.rows,buffer:lines.join('\n'),input:p.line,caret:p.caret,history:[...p.history],pendingNotifications:p.notifications.length};
    })}))};
  }
  // Host-owned task context is canonical. These methods only mirror it to
  // existing agent panes; shell/server output and all input histories stay intact.
  function notifyHandoff(taskId, details={}) {
    const s=sessions.get(taskId);
    if(!s)return {found:false,panes:0};
    const message={kind:'handoff',fromProvider:details.fromProvider||s.agent.provider,fromModel:details.fromModel||s.agent.model,toProvider:details.toProvider||s.task.provider,toModel:details.toModel||s.task.model||'Default',summary:details.summary||'Continue with the existing task context.'};
    s.agent={provider:message.toProvider,model:message.toModel};
    const panes=allAgentPanes(s);
    panes.forEach(p=>appendWithoutLosingInput(p,message));
    updateAgentHeaders(s);updateStatus(s);
    return {found:true,panes:panes.length};
  }
  function appendConversation(taskId, details={}) {
    const s=sessions.get(taskId);
    if(!s)return {found:false,panes:0};
    const message={kind:details.kind||'assistant',provider:details.provider||s.agent.provider,model:details.model||s.agent.model,text:String(details.text??'')};
    const panes=allAgentPanes(s);
    panes.forEach(p=>appendWithoutLosingInput(p,message));
    return {found:true,panes:panes.length};
  }
  monoFontPromise.then(loaded=>{
    if(!loaded)return;
    for(const s of sessions.values()) {
      for(const tab of s.tabs)for(const p of tab.panes)if(!p.fontLoaded){
        p.fontLoaded=true;
        // Changing this public option refreshes xterm's cached font metrics.
        p.term.options.fontFamily=loadedFontFamily;
      }
      scheduleFit(s);
    }
  });
  function addShellTab(){if(!current)return;newTab(current);selectTerminal(current);focus();}
  function addAgentTab(provider,model='Default'){
    const s=current;if(!s)return;
    const pane=createPane(s,'agent',{provider:provider||s.agent.provider,model});
    const tab={id:'tab-'+(++sequence),title:provider||s.agent.provider,panes:[pane],activePane:pane.id,tree:{pane:pane.id},zoom:false};
    s.tabs.push(tab);selectTerminal(s,tab.id);focus();
  }
  document.addEventListener('pointerdown',e=>{
    const menu=current?.el.querySelector('.iterm-more[open]');
    if(menu&&!menu.contains(e.target))menu.open=false;
  });
  window.CanopodTerminal={mount,unmount,reset,focus,layout,setCompact,openPreview,handleShortcut,getSnapshot,notifyHandoff,appendConversation,addShellTab,addAgentTab};
})();
