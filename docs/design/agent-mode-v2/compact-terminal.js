  // Compact chrome relocates existing actions without changing task or process state.
  function compactItem(label,action,glyph='grid',attrs='') {
    return button(`${icon(glyph)}<span>${label}</span>`,action,'compact-menu-item',attrs);
  }
  function compactAppMenu(mode='agents',focus=false) {
    return `<details class="compact-app-menu"><summary aria-label="Open workspace menu" title="Workspace, navigation, and settings">${icon('branch')}<span>canopod</span>${icon('down')}</summary><div class="compact-menu-panel" role="group" aria-label="Workspace actions">${productModeSwitch(mode)}<div class="compact-menu-divider"></div>${compactItem(mode==='agents'?'All tasks':'All worktrees',mode==='agents'?'home':'wm-overview','grid')}${compactItem('New agent task','compact-new-agent','spark')}${compactItem('New worktree','wm-new','plus')}${compactItem('Add repository','wm-add-repo','folder')}<div class="compact-menu-divider"></div>${compactItem('Find agent or command','command-palette','search')}${compactItem('Activity and notifications','workspace-activity','bell')}${compactItem('Sync worktrees','workspace-sync','refresh')}${compactItem('Settings','workspace-settings','settings')}${compactItem('Toggle color theme','theme',state.theme==='dark'?'sun':'moon')}${compactItem('Keyboard shortcuts','terminal-shortcuts','help')}${focus?`<div class="compact-menu-divider"></div>${compactItem('Exit terminal focus','terminal-focus','expand')}`:''}</div></details>`;
  }
  function compactSessionMenu(focus=false) {
    const root=selectedRoot(),t=selected(),items=root.sessions?[root,...root.sessions]:[root];
    return `<details class="compact-session-menu"><summary class="compact-task-button" aria-label="Choose agent session" title="${escape(root.title+' · '+focusScope(t)+' · '+t.branch)}"><span class="session-tab-dot ${t.status}"></span><span class="compact-task-name">${escape(root.title)}</span>${root.sessions?`<span class="compact-session-separator">/</span><strong>${escape(focusScope(t))}</strong>`:''}${icon('down')}</summary><div class="compact-menu-panel" role="group" aria-label="Agent session selection"><div class="compact-menu-heading"><strong>${escape(root.title)}</strong><small>${escape(root.repo)} · ${escape(t.branch)}</small></div><div class="compact-session-list">${items.map(s=>button(`<span class="session-tab-dot ${s.status}"></span><span>${escape(focusScope(s))}<small>${escape(s.branch)}</small></span><small>${statusNames[s.status]}</small>`,'focus-session','compact-menu-item compact-session-choice '+(s.id===t.id?'active':''),`data-session="${s.id}" aria-pressed="${s.id===t.id}"`)).join('')}</div><div class="compact-progress">${combinedTaskProgress(root)}</div><div class="compact-menu-divider"></div>${compactItem(`${escape(t.provider)} · ${escape(t.model)} — change agent/model`,'change-agent','spark')}${compactItem('Manage this worktree','workspace-manage-current','folder')}${compactItem('Session context','compact-context','info')}${compactItem('View workflow','compact-workflow','branch')}${focus?compactItem('Show agents navigation','compact-show-agents','menu'):''}</div></details>`;
  }
  function compactPanelButton() {
    return button(icon('menu'),'focus-toggle','icon-btn compact-panel-toggle',`aria-label="Toggle side panel" aria-expanded="${!!state.dockPanel}" title="Chat, workflow, changes, and context (⌘\\)"`);
  }
  combinedTitlebar=function(){
    const t=selected(),needs=allAgentEntries().filter(e=>e.task.status==='needs-input').length;
    return `${compactAppMenu()}${button(icon('menu'),'combined-navigator','icon-btn compact-nav-toggle',`aria-label="Toggle agents navigation" aria-expanded="${state.navigatorOpen}" title="Agents navigation (⌘⇧B)"`)}${compactSessionMenu()}${button(`${providerMark(t.provider)}<span>${escape(t.provider)}</span><small>${escape(t.model)}</small>${icon('down')}`,'change-agent','focus-agent-button compact-agent-switch',`aria-label="Change agent or model for ${escape(focusScope(t))}" title="${escape(t.provider+' · '+t.model)}"`)}<span class="spacer"></span><select id="compact-layout" class="compact-layout-select" aria-label="Workspace layout">${[['workbench','Workbench'],['terminal','Terminal focus'],['workflow','Workflow']].map(([value,label])=>`<option value="${value}" ${state.layout===value?'selected':''}>${label}</option>`).join('')}</select>${needs?button(`${icon('alert')}<span>${needs}</span>`,'combined-attention','compact-attention',`aria-label="Show agents needing input" title="${needs} agents need you"`):''}${button(icon('search'),'command-palette','icon-btn compact-command','aria-label="Find agent or command" title="Find agent or command (⌘K)"')}${compactPanelButton()}`;
  };
  function applyCompactWorkspace() {
    const workspace=$('.combined-workspace');if(!workspace)return;
    workspace.classList.add('compact-workspace');
    $('.combined-titlebar')?.classList.add('compact-titlebar');
    // These actions and facts now live in the session picker and context panel.
    workspace.querySelectorAll('.combined-session-bar,.combined-session-context,.combined-task-progress').forEach(el=>el.remove());
    const slots=window.CanopodTerminal.setCompact(true);
    if(slots){
      slots.leading.innerHTML=state.layout==='terminal'?`<div class="compact-focus-tools">${compactAppMenu('agents',true)}${compactSessionMenu(true)}</div>`:'';
      slots.trailing.innerHTML=state.layout==='terminal'?`${button(icon('expand'),'terminal-focus','icon-btn compact-exit-focus','aria-label="Exit terminal focus" title="Return to previous layout (⌘Enter)"')}${compactPanelButton()}`:'';
    }
    workspace.querySelectorAll('[data-action="focus-toggle"]').forEach(b=>b.setAttribute('aria-expanded',String(!!state.dockPanel)));
    window.CanopodTerminal.layout({focus:false});
  }
  const expandedCombinedWorkspace=renderCombinedWorkspace;
  renderCombinedWorkspace=function(...args){expandedCombinedWorkspace(...args);applyCompactWorkspace();};
  const expandedCombinedVisibility=updateCombinedVisibility;
  updateCombinedVisibility=function(...args){expandedCombinedVisibility(...args);applyCompactWorkspace();};
  const expandedCombinedDock=updateCombinedDock;
  updateCombinedDock=function(...args){expandedCombinedDock(...args);applyCompactWorkspace();};
  const expandedLayoutSetter=setCombinedLayout;
  setCombinedLayout=function(layout){expandedLayoutSetter(layout);requestAnimationFrame(()=>{if(layout!=='terminal')$('#compact-layout')?.focus({preventScroll:true});});};
  Object.assign(actions,{
    'compact-new-agent'(){if(!state.layout)state.layout='workbench';actions.new();},
    'compact-context'(){setCombinedDock('context');},
    'compact-workflow'(){setCombinedLayout('workflow');},
    'compact-show-agents'(){state.navigatorOpen=true;updateCombinedVisibility();updateCombinedNavigator();$('#agent-nav-search')?.focus();}
  });

  // The Worktrees terminal uses the same two-row chrome; all management tools stay reachable.
  function compactWorktreeMenu(w) {
    return `<details class="compact-session-menu compact-worktree-menu"><summary class="compact-task-button" aria-label="Worktree actions" title="${escape(w.path)}">${icon('branch')}<span class="compact-task-name">${escape(w.repo)}</span><span class="compact-session-separator">/</span><strong>${escape(w.branch)}</strong>${icon('down')}</summary><div class="compact-menu-panel" role="group" aria-label="Worktree and terminal actions"><div class="compact-menu-heading"><strong>${escape(w.repo+' / '+w.branch)}</strong><small>${escape(w.path)}</small></div>${wmStatus(w)}<div class="compact-menu-divider"></div>${compactItem('Open terminal','wm-terminal-add','terminal')}${compactItem('Start agent','wm-agent','spark')}${compactItem('Pop out terminal','wm-popout','expand')}${compactItem(wm.terminalLayout==='split'?'Hide alongside logs':'Logs alongside','wm-terminal-logs','file')}${compactItem('Task context','wm-context','info')}<div class="compact-menu-divider"></div>${compactItem('Open editor','wm-external','code','data-kind="editor"')}${compactItem('Pull from origin','wm-pull','refresh')}${compactItem('Commands','wm-commands','terminal')}${compactItem('More worktree actions','wm-more','menu',wmAttrs(w))}${compactItem('All worktrees','wm-overview','grid')}</div></details>`;
  }
  function compactWorktreeTitlebar(w) {
    return `${compactAppMenu('worktrees')}${button(icon('menu'),'compact-worktree-nav','icon-btn compact-nav-toggle',`aria-label="Toggle worktree navigation" aria-expanded="${!wm.sidebarHidden}"`)}${compactWorktreeMenu(w)}<span class="spacer"></span><select id="compact-worktree-view" class="compact-layout-select" aria-label="Worktree view">${[['runtime','Runtime & logs'],['terminal','Terminal'],['changes','Files & changes'],['database','Database'],['setup','Setup']].map(([value,label])=>`<option value="${value}" ${wm.tab===value?'selected':''}>${label}</option>`).join('')}</select>${button(icon('search'),'command-palette','icon-btn compact-command','aria-label="Find agent or command" title="Search or run command (⌘K)"')}${button(icon('bell'),'workspace-activity','icon-btn compact-command','aria-label="Activity and notifications"')}`;
  }
  const managementWithFullChrome=renderManagementWorkspace;
  renderManagementWorkspace=function(...args){
    managementWithFullChrome(...args);
    if(wmCurrent()&&wm.tab==='terminal'){
      $('.management-workspace')?.classList.add('compact-worktree-terminal');
      window.CanopodTerminal.setCompact(true);
      // Controls are relocated to Worktree actions and the view selector.
      document.querySelectorAll('.wm-header,.wm-context-strip,.wm-detail-tabs,.wm-terminal-controls').forEach(el=>el.remove());
    }
    refreshWorkspaceChrome();
  };
  const fullWorkspaceChrome=refreshWorkspaceChrome;
  refreshWorkspaceChrome=function(){
    const compact=state.screen==='worktrees'&&wmCurrent()&&wm.tab==='terminal';
    $('.app').classList.toggle('compact-management-terminal',!!compact);
    fullWorkspaceChrome();
    if(compact)$('#topbar').innerHTML=`<div class="compact-titlebar">${compactWorktreeTitlebar(wmCurrent())}</div>`;
  };
  actions['compact-worktree-nav']=()=>{wm.sidebarHidden=!wm.sidebarHidden;wmRender();};
  document.addEventListener('change',e=>{
    if(e.target.id==='compact-layout')setCombinedLayout(e.target.value);
    if(e.target.id==='compact-worktree-view')actions['wm-tab']({dataset:{tab:e.target.value}});
  });
  // Native details keeps the menus keyboard-accessible without intercepting terminal input.
  const compactMenuSelector='.compact-app-menu,.compact-session-menu,.iterm-more';
  document.addEventListener('toggle',e=>{
    if(!e.target.matches(compactMenuSelector)||!e.target.open)return;
    document.querySelectorAll(compactMenuSelector).forEach(menu=>{if(menu!==e.target)menu.open=false;});
    const panel=e.target.querySelector(':scope > .compact-menu-panel');
    if(panel){
      panel.style.left='0px';const box=panel.getBoundingClientRect();
      panel.style.left=Math.max(8-box.left,Math.min(0,innerWidth-8-box.right))+'px';
    }
  },true);
  document.addEventListener('click',e=>{
    document.querySelectorAll(compactMenuSelector).forEach(menu=>{
      if(menu.open&&(!menu.contains(e.target)||e.target.closest('[data-action],[data-terminal-action]')))menu.open=false;
    });
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||$('#dialog').open)return;
    const open=[...document.querySelectorAll(compactMenuSelector)].find(menu=>menu.open);
    if(open){e.preventDefault();e.stopImmediatePropagation();open.open=false;open.querySelector('summary')?.focus({preventScroll:true});}
  },true);
  window.addEventListener('resize',()=>document.querySelectorAll(compactMenuSelector).forEach(menu=>{
    if(!menu.open)return;const focused=menu.contains(document.activeElement);menu.open=false;
    if(focused)menu.querySelector('summary')?.focus({preventScroll:true});
  }));
