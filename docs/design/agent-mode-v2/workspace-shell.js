  // App-level navigation stays separate from layouts inside Agent mode.
  let lastAgentScreen='task';
  icons.settings='<path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h6l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3Z"/><circle cx="12" cy="12" r="3"/>';
  icons.bell='<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>';

  function productModeSwitch(active) {
    return `<nav class="workspace-mode-switch" aria-label="Canopod workspace views">${button(`${icon('branch')}<span>Worktrees</span>`,'worktrees',active==='worktrees'?'active':'ghost',`aria-current="${active==='worktrees'?'page':'false'}"`)}${button(`${icon('spark')}<span>Agent mode</span>`,'workspace-agents',active==='agents'?'active':'ghost',`aria-current="${active==='agents'?'page':'false'}"`)}</nav>`;
  }
  function workspaceUtilityButtons() {
    return `${button(icon('bell'),'workspace-activity','icon-btn workspace-activity','aria-label="Activity and notifications" title="Services, setup, background operations, and notifications"')}${button(icon('refresh'),'workspace-sync','icon-btn workspace-sync','aria-label="Sync worktrees" title="Rescan worktrees and reconcile missing directories"')}${button(icon('settings'),'workspace-settings','icon-btn workspace-settings','aria-label="Settings" title="Application and repository settings (⌘,)"')}`;
  }
  function refreshWorkspaceChrome() {
    const management=state.screen==='worktrees',app=$('.app');
    app.classList.add('workspace-shell-enabled');app.classList.toggle('management-active',management);
    if(state.screen==='task'&&state.layout)return;
    $('#topbar').innerHTML=`<div class="workspace-global-header"><div class="workspace-brand">${icon('branch')}<strong>canopod<span class="brand-period">.</span></strong></div>${productModeSwitch(management?'worktrees':'agents')}${button(`${icon('search')}<span>Search or run command</span><kbd>⌘K</kbd>`,'command-palette','workspace-global-search','aria-label="Search all worktrees and commands"')}<span class="spacer"></span>${workspaceUtilityButtons()}${button(icon(state.theme==='dark'?'sun':'moon'),'theme','icon-btn workspace-theme','aria-label="Toggle color theme"')}</div>`;
  }
  const originalWorkspaceRender=render;
  render=function(){originalWorkspaceRender();refreshWorkspaceChrome();};
  renderWorktrees=function(){renderManagementWorkspace();};
  const agentTitlebarWithLayouts=combinedTitlebar;
  combinedTitlebar=function(){
    return agentTitlebarWithLayouts().replace('</button>','</button>'+productModeSwitch('agents')).replace(/(\d+) need you<\/span>/,'$1 agents need you</span>')+workspaceUtilityButtons();
  };
  const agentSessionContext=combinedSessionContext;
  combinedSessionContext=function(t){return agentSessionContext(t)+button(icon('folder'),'workspace-manage-current','icon-btn workspace-manage-branch','aria-label="Manage this worktree" title="Open this branch in Worktrees"');};

  Object.assign(actions,{
    worktrees(){
      if(state.screen!=='worktrees'){lastAgentScreen=state.screen;rememberDockScroll();}
      state.screen='worktrees';state.sidebar=false;render();
    },
    'workspace-agents'(){
      if(state.screen!=='worktrees')return;
      if(!selected()){enterCombinedWorkspace();return;}
      state.screen=lastAgentScreen;
      if(state.screen==='task'&&!state.layout){enterCombinedWorkspace();return;}
      render();
    },
    'workspace-manage-current'(){const t=selected();if(t)openManagedWorktree(t.repo,t.branch);},
    'workspace-sync'(){actions['wm-sync']();},
    'workspace-settings'(){actions['wm-settings']({dataset:{repo:state.screen==='task'?selected()?.repo:wmCurrent()?.repo}});}
  });
  actions['workspace-activity']=()=>actions['wm-activity']();
  const agentAndTaskCommands=paletteCommands;
  paletteCommands=function(){
    const items=agentAndTaskCommands();
    return [
      {id:'worktrees',label:'Open Worktrees',detail:'Services, terminals, Git, setup, and database tools',icon:'branch',run:()=>actions.worktrees()},
      {id:'agent-mode',label:'Open Agent mode',detail:'Return to your agent workspace',icon:'spark',run:()=>actions['workspace-agents']()},
      {id:'new-worktree',label:'New worktree',detail:'Existing worktree creation flow',icon:'plus',run:()=>actions['wm-new']()},
      {id:'add-repository',label:'Add repository',detail:'Track an existing repository',icon:'folder',run:()=>actions['wm-add-repo']()},
      {id:'sync-worktrees',label:'Sync worktrees',detail:'Rescan and review missing directories',icon:'refresh',run:()=>actions['workspace-sync']()},
      {id:'workspace-settings',label:'Application and repository settings',detail:'All existing configuration sections',icon:'settings',run:()=>actions['workspace-settings']()},
      ...managementPaletteCommands(),
      ...items
    ];
  };
  // Existing Worktrees shortcuts retain their meanings in that view.
  document.addEventListener('keydown',e=>{
    if($('#dialog').open||e.isComposing)return;
    if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==='k'){e.preventDefault();e.stopImmediatePropagation();actions['command-palette']();return;}
    if((e.metaKey||e.ctrlKey)&&e.key===','){e.preventDefault();e.stopImmediatePropagation();actions['workspace-settings']();return;}
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='n'){e.preventDefault();e.stopImmediatePropagation();actions[e.shiftKey?'wm-add-repo':'wm-new']();return;}
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='o'){e.preventDefault();e.stopImmediatePropagation();actions.worktrees();actions['wm-overview']();return;}
    if(state.screen!=='worktrees')return;
    if(managementHandleShortcut(e)){e.preventDefault();e.stopImmediatePropagation();return;}
    if(!(e.metaKey||e.ctrlKey)){
      // Agent-mode single-key shortcuts must not take over worktree navigation.
      if(!e.target.closest('input,textarea,select,[contenteditable="true"]')&&['n','/'].includes(e.key)){e.stopImmediatePropagation();if(e.key==='/'){e.preventDefault();$('#wm-search')?.focus();}}
      return;
    }
    const key=e.key.toLowerCase();
    const action=key==='k'?'command-palette':key==='n'?(e.shiftKey?'wm-add-repo':'wm-new'):key==='o'?'wm-overview':null;
    if(action){e.preventDefault();e.stopImmediatePropagation();actions[action]?.();}
  },true);
