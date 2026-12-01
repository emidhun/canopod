  // One workbench: agent navigation, terminal / workflow center, and session context.
  const lastCombinedSessions={};
  function enterCombinedWorkspace(layout='workbench') {
    if(!selected()){state.selected='parallel-export';state.sessionId='export-api';}
    state.layout=layout;state.screen='task';state.presentation='terminal';state.immersive=true;
    state.navigatorOpen=layout!=='terminal'&&innerWidth>=1250;state.dockPanel=layout==='terminal'?null:layout==='workflow'?'workflow':'chat';state.dockLast='chat';state.dockWidth=360;
    state.agentNavMode='task';state.agentPeek=null;state.agentGroups={};
    tasks.forEach(t=>{if(t.id!==selectedRoot().id)state.agentGroups['task-'+t.id]=true;});
    render();
  }
  function combinedTitlebar() {
    const root=selectedRoot(),needs=allAgentEntries().filter(e=>e.task.status==='needs-input').length;
    return `${button(`${icon('branch')}<span>canopod<span class="brand-period">.</span></span>`,'home','combined-brand','aria-label="All tasks" title="All tasks"')}${button(icon('menu'),'combined-navigator','icon-btn',`aria-label="Toggle agents navigation" aria-expanded="${state.navigatorOpen}" title="Agents (⌘⇧B)"`)}<div class="combined-task-crumb"><strong>${escape(root.title)}</strong><small>${escape(root.repo)} <span> / Agent mode</span></small></div><div class="combined-layout-switch" role="group" aria-label="Workspace layout">${[['terminal','Terminal','terminal'],['workbench','Workbench','grid'],['workflow','Workflow','branch']].map(([value,label,glyph])=>button(`${icon(glyph)}<span>${label}</span>`,'combined-layout',state.layout===value?'active':'ghost',`data-layout="${value}" aria-pressed="${state.layout===value}"`)).join('')}</div><span class="spacer"></span>${needs?button(`${icon('alert')}<span>${needs} need you</span>`,'combined-attention','combined-attention-button','aria-label="Show agents needing input"'):''}${button(`${icon('search')}<kbd>⌘⇧P</kbd>`,'command-palette','focus-command-search','aria-label="Find agent or command" title="Find agent or command (⌘⇧P)"')}${button(icon(state.theme==='dark'?'sun':'moon'),'theme','icon-btn','aria-label="Toggle color theme"')}`;
  }
  function combinedSessionContext(t) {
    return `<div class="combined-session-title"><span class="session-tab-dot ${t.status}"></span><div><h2>${escape(focusScope(t))}<small>${t.parentId?' / '+escape(t.title):''}</small></h2><span>${icon('branch')}<span class="mono">${escape(t.branch)}</span></span></div></div><span class="spacer"></span><span class="combined-session-status">${status(t)}</span>${button(`${providerMark(t.provider)}${escape(t.provider)}<small>${escape(t.model)}</small>${icon('down')}`,'change-agent','focus-agent-button',`aria-label="Change agent or model for ${escape(focusScope(t))}"`)}`;
  }
  function combinedTaskProgress(root) {
    if(!root.sessions)return `${icon('branch')}<span>${root.workflow.filter(s=>s.status==='complete').length} of 4 stages complete</span><span class="spacer"></span>${button('View workflow','combined-layout','ghost small','data-layout="workflow"')}`;
    const c=workerCounts(root);
    const stages=[['Plan',true],['Build',root.sessions.slice(0,3).every(s=>s.status==='completed')],['Verify',root.sessions[3].status==='completed'],['Review',root.sessions[4].status==='completed']],current=stages.findIndex(([,done])=>!done);
    return `<span class="combined-progress-label">Task progress</span>${stages.map(([label,done],i)=>`<span class="combined-progress-step ${done?'done':i===current?'active':''}">${icon(done?'check':'clock')}${label}</span>${i<3?icon('arrow'):''}`).join('')}<span class="spacer"></span><span class="combined-progress-count">${c.completed}/5 results</span>`;
  }
  function combinedDockTabs() {
    return `<div class="combined-dock-tabs" role="group" aria-label="Session context views">${[['chat','Chat','spark'],['workflow',state.layout==='workflow'?'Details':'Workflow','branch'],['changes','Changes','diff'],['context','Context','info']].map(([panel,label,glyph])=>button(`${icon(glyph)}<span>${label}</span>`,'combined-panel',state.dockPanel===panel?'active':'ghost',`data-panel="${panel}" aria-pressed="${state.dockPanel===panel}"`)).join('')}</div>`;
  }
  function renderCombinedWorkspace(t) {
    rememberDockScroll();
    const wasChat=document.activeElement?.id==='reply'||document.activeElement?.closest('#reply-form button');
    const root=selectedRoot();
    lastCombinedSessions[root.id]=state.sessionId;
    $('#main').innerHTML=`<section class="combined-workspace layout-${state.layout} ${state.navigatorOpen?'nav-open':''}" style="--navigator-width:248px;--dock-width:${state.dockWidth}px"><header class="combined-titlebar">${combinedTitlebar()}</header><div class="combined-body"><button class="combined-nav-scrim" data-action="combined-navigator" aria-label="Close agents navigation" ${state.navigatorOpen?'':'hidden'}></button><aside class="combined-navigator" aria-label="Agents navigation" ${state.navigatorOpen?'':'hidden'}><header class="combined-nav-heading"><h2>Agents</h2><span>${allAgentEntries().length}</span><span class="spacer"></span>${button(icon('close'),'combined-navigator','icon-btn','aria-label="Hide agents navigation"')}</header><div id="combined-agent-host"></div></aside><section class="combined-center" aria-label="Active session workspace"><div class="combined-session-bar">${focusSessionTabs(root,t)}</div><header class="combined-session-context">${combinedSessionContext(t)}</header><div class="combined-task-progress">${combinedTaskProgress(root)}</div><div class="combined-center-content"><div id="terminal-host" class="terminal-host" ${state.layout==='workflow'?'hidden':''}></div><section id="combined-flow" class="combined-flow" aria-label="Task workflow" ${state.layout==='workflow'?'':'hidden'}></section></div></section><aside id="focus-side-panel" class="combined-dock focus-dock" aria-label="Session side panel" ${state.dockPanel?'':'hidden'}><div class="focus-dock-resizer" role="separator" aria-orientation="vertical" aria-label="Resize side panel" aria-valuemin="300" aria-valuemax="640" aria-valuenow="${state.dockWidth}" tabindex="0"></div><div id="combined-dock-tabs"></div><header class="focus-dock-header"><div><h2 id="focus-dock-title" tabindex="-1"></h2><small id="focus-dock-scope"></small></div>${button(icon('close'),'focus-close','icon-btn','aria-label="Collapse side panel" title="Hide context panel (⌘\\)"')}</header><div class="focus-dock-content"></div></aside><nav class="combined-context-rail focus-rail" aria-label="Context panel tools">${[['chat','Chat','spark'],['workflow','Workflow','branch'],['changes','Changes','diff'],['context','Context','info']].map(([panel,label,glyph])=>button(icon(glyph),'combined-panel','focus-rail-button',`data-panel="${panel}" aria-label="${label} side panel" title="${label}"`)).join('')}<span class="spacer"></span>${button(icon('help'),'terminal-shortcuts','focus-rail-button','aria-label="Keyboard shortcuts"')}</nav></div><footer class="combined-statusbar"><span>${icon('folder')}${escape(root.repo)}</span><span>${icon('branch')}${escape(t.branch)}</span><span>${statusNames[t.status]}</span><span class="spacer"></span><span>${root.sessions?escape(workerCountText(root)):'One task · one worktree'}</span><span class="combined-demo-label">Demo · simulated agents</span></footer></section>`;
    updateCombinedNavigator();updateCombinedDock(false);
    if(state.layout==='workflow')renderCombinedFlow();else mountTerminalTask(t);
    if(wasChat&&state.dockPanel==='chat')requestAnimationFrame(()=>requestAnimationFrame(()=>$('#reply')?.focus()));
  }
  function updateCombinedNavigator() {
    const host=$('#combined-agent-host');if(!host)return;
    const active=document.activeElement,wasSearch=active?.id==='agent-nav-search',selection=wasSearch?[active.selectionStart,active.selectionEnd]:null;
    const top=host.querySelector('.agent-nav-list')?.scrollTop||0;
    host.innerHTML=dockAgents(true);
    host.querySelector('.agent-nav-list').scrollTop=top;
    if(wasSearch){const input=$('#agent-nav-search');input.focus({preventScroll:true});try{input.setSelectionRange(...selection);}catch{}}
  }
  function renderCombinedFlow() {
    const root=selectedRoot(),target=$('#combined-flow');if(!target)return;
    if(root.sessions){
      target.innerHTML=`<header class="combined-flow-heading"><div><span class="eyebrow">One task · five worker sessions</span><h2>See how the work connects</h2><p>Select a session to inspect it. Lines show what it waits for.</p></div><span class="combined-flow-count">${root.sessions.filter(s=>s.status==='completed').length}/5 done</span></header><div class="parallel-graph"><svg class="dependency-lines" aria-hidden="true"></svg><div class="parallel-columns"><div class="session-column"><h3><span>01</span> Build</h3>${root.sessions.slice(0,3).map(s=>sessionCard(root,s)).join('')}</div><div class="session-column"><h3><span>02</span> Verify</h3>${sessionCard(root,root.sessions[3])}</div><div class="session-column"><h3><span>03</span> Review</h3>${sessionCard(root,root.sessions[4])}</div></div></div><div class="human-review-gate ${['review','completed'].includes(root.status)?'ready':''}">${icon('diff')}<div><strong>${root.status==='completed'?'Reviewed by you':'Your review'}</strong><small>${root.status==='review'?'All results collected. Inspect the combined changes.':root.status==='completed'?'Task complete. Worktrees kept.':'The coordinator collects the results for your review.'}</small></div>${button('Review changes','review-parallel','primary small',['review','completed'].includes(root.status)?'':'disabled')}</div><p class="parallel-caption">${icon('info')} Independent sessions keep working while another waits for you.</p>`;
      requestAnimationFrame(drawSessionEdges);
    } else {
      initContinuityTask(root);
      const active=state.workflowSelection??Math.max(0,activeStage(root));
      target.innerHTML=`<header class="combined-flow-heading"><div><span class="eyebrow">One continuous task</span><h2>From plan to review</h2><p>The task keeps its worktree, decisions, and conversation.</p></div></header><div class="flow-track">${root.workflow.map((s,i)=>`<div class="flow-column"><button class="flow-node ${s.status} ${active===i?'selected':''}" data-action="select-stage" data-stage="${i}" aria-pressed="${active===i}"><span class="flow-node-top"><span class="flow-node-status">${stageLabel(s)}</span></span><strong class="flow-node-title">${s.label}</strong><span class="flow-node-description">${s.description}</span><span class="flow-node-agent">${providerMark(s.provider)}${escape(s.provider)}</span></button></div>`).join('')}</div>`;
    }
  }
  function updateCombinedDock(moveFocus=true) {
    const dock=$('.combined-dock');if(!dock)return;
    const t=selected(),root=selectedRoot(),panel=state.dockPanel;
    dock.hidden=!panel;dock.dataset.sessionId=t.id;dock.dataset.panel=panel||'';
    $('.combined-workspace').classList.toggle('dock-open',!!panel);
    $('#combined-dock-tabs').innerHTML=combinedDockTabs();
    document.querySelectorAll('.combined-context-rail [data-panel]').forEach(b=>{b.classList.toggle('active',panel===b.dataset.panel);b.setAttribute('aria-pressed',String(panel===b.dataset.panel));});
    if(!panel){$('.focus-dock-content').replaceChildren();if(moveFocus&&state.layout!=='workflow')window.CanopodTerminal.focus();return;}
    const peek=panel==='peek'&&agentEntry(state.agentPeek);
    $('#focus-dock-title').textContent=peek?'Peeking · '+agentTitle(peek):panel==='workflow'&&state.layout==='workflow'?'Session details':focusDockNames[panel]||'Context';
    $('#focus-dock-scope').textContent=peek?'Active terminal: '+focusScope(t):focusScope(t)+' · '+t.branch;
    dock.classList.toggle('is-peeking',!!peek);
    $('.focus-dock-content').innerHTML=peek?agentPeekView(peek):panel==='chat'?dockChat(t):panel==='workflow'?(state.layout==='workflow'?`<section class="session-inspector">${root.sessions?sessionInspector(root,t):workflowDetails(t)}</section>`:dockWorkflow(t)):panel==='changes'?`<section class="focus-changes workbench" aria-label="Session files and changes">${renderTools(t)}</section>`:dockContext(t);
    const scroller=$('.focus-dock .messages')||$('.focus-dock-content > :first-child');
    if(scroller)scroller.scrollTop=focusDockScroll[t.id+':'+panel]??(panel==='chat'?scroller.scrollHeight:0);
    updateCombinedNavigator();
    if(moveFocus)$('#focus-dock-title').focus({preventScroll:true});
  }
  function setCombinedDock(panel) {
    if(panel==='agents'){state.navigatorOpen=true;updateCombinedVisibility();updateCombinedNavigator();$('#agent-nav-search')?.focus();return;}
    rememberDockScroll();
    if(panel!=='peek'){state.agentPeek=null;if(panel)state.dockLast=panel;}
    state.dockPanel=panel;updateCombinedDock();
  }
  function updateCombinedVisibility() {
    const workspace=$('.combined-workspace');if(!workspace)return;
    workspace.className=`combined-workspace layout-${state.layout} ${state.navigatorOpen?'nav-open':''} ${state.dockPanel?'dock-open':''}`;
    $('.combined-titlebar').innerHTML=combinedTitlebar();
    setDockWidth(state.dockWidth);
    $('.combined-navigator').hidden=!state.navigatorOpen;$('.combined-nav-scrim').hidden=!state.navigatorOpen;
    $('#terminal-host').hidden=state.layout==='workflow';$('#combined-flow').hidden=state.layout!=='workflow';
    if(state.layout==='workflow')renderCombinedFlow();
    else if(!$('#terminal-host .iterm-surface'))mountTerminalTask(selected());
    else window.CanopodTerminal.layout?.({focus:false});
  }
  function setCombinedLayout(layout) {
    if(!['terminal','workbench','workflow'].includes(layout))return;
    if(layout===state.layout&&layout!=='terminal')return;
    rememberDockScroll();
    const previous=state.layout;
    if(previous==='workbench'&&layout!=='workbench')state.layoutRestore={navigator:state.navigatorOpen,panel:state.dockPanel==='peek'?state.peekReturnPanel:state.dockPanel};
    if(layout==='terminal') {
      if(previous!=='terminal')state.terminalReturn=previous;
      state.navigatorOpen=false;state.dockPanel=null;state.agentPeek=null;
    } else if(layout==='workbench') {
      state.navigatorOpen=state.layoutRestore?state.layoutRestore.navigator:innerWidth>=1250;
      state.dockPanel=state.layoutRestore?state.layoutRestore.panel:'chat';state.agentPeek=null;
    } else {
      state.navigatorOpen=previous==='terminal'?(state.layoutRestore?state.layoutRestore.navigator:innerWidth>=1250):state.navigatorOpen;
      state.dockPanel='workflow';state.agentPeek=null;
    }
    state.layout=layout;updateCombinedVisibility();updateCombinedDock(false);updateCombinedNavigator();
    requestAnimationFrame(()=>{if(layout==='terminal')window.CanopodTerminal.focus();else $(`[data-action="combined-layout"][data-layout="${layout}"]`)?.focus({preventScroll:true});});
  }
  function prepareCombinedSession(view) {
    rememberDockScroll();
    if(state.layout==='workflow')state.layout='workbench';
    if(state.dockPanel==='peek')state.dockPanel=state.peekReturnPanel||'chat';
    if(view==='chat'){state.dockPanel='chat';state.dockLast='chat';}
    if(innerWidth<1250)state.navigatorOpen=false;
  }
  function selectCombinedSession(id) {
    const root=selectedRoot(),t=root.sessions?.find(s=>s.id===id)||root;if(t.id!==id)return;
    rememberDockScroll();state.sessionId=t===root?null:t.id;state.file=0;state.agentPeek=null;
    if(state.dockPanel==='peek')state.dockPanel=state.peekReturnPanel||'chat';
    if(state.layout==='workflow')state.dockPanel='workflow';
    render();
  }
  Object.assign(actions,{
    'combined-layout'(b){setCombinedLayout(b.dataset.layout);},
    'combined-navigator'(){state.navigatorOpen=!state.navigatorOpen;updateCombinedVisibility();if(state.navigatorOpen){updateCombinedNavigator();$('#agent-nav-search')?.focus();}},
    'combined-panel'(b){const panel=b.dataset.panel;if(panel==='changes')state.tool='changes';setCombinedDock(state.dockPanel===panel?null:panel);},
    'combined-attention'(){state.agentNavMode='priority';state.agentNavQuery='';state.agentNavRepo='all';state.agentGroups['needs-input']=false;state.agentPeek=null;state.navigatorOpen=true;if(state.dockPanel==='peek')state.dockPanel=state.peekReturnPanel;updateCombinedVisibility();updateCombinedDock(false);updateCombinedNavigator();$('.agent-group.needs-input')?.scrollIntoView({block:'nearest'});},
    'combined-enter'(){enterCombinedWorkspace();}
  });
  const combinedOriginals={};
  for(const key of ['peek-agent','close-agent-peek','agent-mode','clear-agent-search','select-session','select-stage','focus-session','session-chat','open-session','focus-full-workflow','parallel-overview','review-parallel','terminal-focus']){
    combinedOriginals[key]=actions[key];
    actions[key]=function(b,...rest){
      if(!state.layout)return combinedOriginals[key]?.(b,...rest);
      if(key==='peek-agent'){
        if(state.dockPanel!=='peek')state.peekReturnPanel=state.dockPanel;
        state.agentPeek=b.dataset.agent;if(innerWidth<1250)state.navigatorOpen=false;
        updateCombinedVisibility();setCombinedDock('peek');return;
      }
      if(key==='close-agent-peek'){state.agentPeek=null;setCombinedDock(state.peekReturnPanel);return;}
      if(key==='agent-mode'){state.agentNavMode=b.dataset.mode;updateCombinedNavigator();$(`[data-action="agent-mode"][data-mode="${state.agentNavMode}"]`)?.focus();return;}
      if(key==='clear-agent-search'){state.agentNavQuery='';state.agentNavRepo='all';updateCombinedNavigator();$('#agent-nav-search')?.focus();return;}
      if(key==='select-session'||key==='focus-session'){selectCombinedSession(b.dataset.session);return;}
      if(key==='select-stage'){state.workflowSelection=Number(b.dataset.stage);renderCombinedFlow();state.dockPanel='workflow';updateCombinedDock();return;}
      if(key==='session-chat'){openAgent(b.dataset.session,'chat');return;}
      if(key==='open-session'){openAgent(b.dataset.session,b.dataset.view==='conversation'?'chat':'terminal');return;}
      if(key==='focus-full-workflow'||key==='parallel-overview'){setCombinedLayout('workflow');return;}
      if(key==='review-parallel'){state.layout='workbench';state.dockPanel='changes';state.dockLast='changes';return combinedOriginals[key](b,...rest);}
      if(key==='terminal-focus'){setCombinedLayout(state.layout==='terminal'?(state.terminalReturn||'workbench'):'terminal');return;}
    };
  }
  const priorPaletteCommands=paletteCommands;
  paletteCommands=function(){const commands=priorPaletteCommands();if(state.screen==='task'&&selected())commands.unshift({id:'combined',label:state.layout?'Workbench layout':'Open combined workbench',detail:'Agents, terminal, and chat together',icon:'grid',run:()=>state.layout?setCombinedLayout('workbench'):enterCombinedWorkspace()});return commands;};
  document.addEventListener('keydown',e=>{
    if(!state.layout||state.screen!=='task'||$('#dialog').open||e.isComposing)return;
    if(e.metaKey&&e.shiftKey&&e.key.toLowerCase()==='b'){e.preventDefault();e.stopImmediatePropagation();actions['combined-navigator']();return;}
    if(e.metaKey&&!e.shiftKey&&e.key==='Enter'&&(!e.target.closest('input,textarea,select,[contenteditable="true"]')||e.target.closest('.xterm'))){e.preventDefault();e.stopImmediatePropagation();actions['terminal-focus']();}
  },true);

  const combinedShowTerminal=actions['show-terminal'];
  actions['show-terminal']=function(...args){if(state.layout==='workflow'){setCombinedLayout('workbench');return;}combinedShowTerminal(...args);};
  const combinedReset=actions.reset;
  actions.reset=function(...args){Object.keys(lastCombinedSessions).forEach(id=>delete lastCombinedSessions[id]);combinedReset(...args);};
  let combinedWasWide=innerWidth>=1250;
  window.addEventListener('resize',()=>{const wide=innerWidth>=1250;if(state.layout&&combinedWasWide&&!wide){state.navigatorOpen=false;updateCombinedVisibility();}combinedWasWide=wide;});
