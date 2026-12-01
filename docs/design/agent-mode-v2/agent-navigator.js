  // Herdr-inspired navigation, adapted to Canopod's task and worktree model.
  // Original implementation; reference links live in README.md.
  function allAgentEntries() {
    return tasks.flatMap(root=>[{root,task:root},...(root.sessions||[]).map(task=>({root,task}))]);
  }
  function agentEntry(id){return allAgentEntries().find(e=>e.task.id===id);}
  function agentTitle(entry){return entry.task===entry.root?(entry.root.sessions?'Coordinator':entry.task.title):entry.task.sessionName;}
  function agentSearchText(e){return `${agentTitle(e)} ${e.task.title} ${e.root.title} ${e.task.repo} ${e.task.branch} ${e.task.provider} ${statusNames[e.task.status]}`.toLowerCase();}
  function filteredAgents(){return allAgentEntries().filter(e=>(state.agentNavRepo==='all'||e.task.repo===state.agentNavRepo)&&agentSearchText(e).includes(state.agentNavQuery.trim().toLowerCase()));}
  function agentRow(entry,child=false) {
    const {root,task:t}=entry,current=t.id===selected()?.id;
    return `<button type="button" class="agent-nav-row ${child?'child':''} ${current?'current':''} ${state.layout&&state.agentPeek===t.id?'peeking':''}" data-action="peek-agent" data-agent="${t.id}" aria-label="Peek at ${escape(agentTitle(entry))}, ${escape(root.title)}, ${statusNames[t.status]}" ${current?'aria-current="true"':''}><span class="agent-row-mark">${providerMark(t.provider)}</span><span class="agent-row-copy"><strong>${escape(agentTitle(entry))}${current?'<span class="agent-current-label">Active</span>':''}</strong><small>${escape(t===root?t.repo+' · '+t.branch:child?t.branch:root.title+' · '+t.repo)}</small>${t.status==='waiting'?`<span class="agent-row-context">${escape(t.summary)}</span>`:''}</span><span class="agent-row-status ${t.status}">${statusNames[t.status]}</span></button>`;
  }
  function agentNavList() {
    const entries=filteredAgents();
    if(!entries.length)return `<div class="agent-nav-empty">${icon('search')}<strong>No matching agents</strong><p>Try a task, worktree, or agent name.</p>${button('Clear filters','clear-agent-search','ghost small')}</div>`;
    if(state.agentNavMode==='task')return tasks.map(root=>{
      const group=entries.filter(e=>e.root.id===root.id);if(!group.length)return '';
      const key='task-'+root.id,closed=state.agentGroups[key],need=Number(root.status==='needs-input')+(root.sessions||[]).filter(s=>s.status==='needs-input').length;
      return `<section class="agent-group"><button type="button" class="agent-group-heading ${need?'needs-input':''}" data-action="agent-group" data-group="${key}" aria-expanded="${!closed}">${icon('down')}<strong>${escape(root.title)}</strong><span>${need?need+' needs input':group.length+(group.length===1?' session':' sessions')}</span></button>${closed?'':group.map(e=>agentRow(e,e.task!==root)).join('')}</section>`;
    }).join('');
    const groups=[['needs-input','Needs you'],['running','Working'],['waiting','Waiting on dependencies'],['review','Ready for review'],['paused','Paused'],['completed','Completed']];
    return groups.map(([key,label])=>{const group=entries.filter(e=>e.task.status===key);if(!group.length)return '';const closed=state.agentGroups[key];return `<section class="agent-group ${key}"><button type="button" class="agent-group-heading ${key}" data-action="agent-group" data-group="${key}" aria-expanded="${!closed}">${icon('down')}<strong>${label}</strong><span>${group.length}</span></button>${closed?'':group.map(e=>agentRow(e)).join('')}</section>`;}).join('');
  }
  function dockAgents(ignorePeek=false) {
    const peek=state.agentPeek&&agentEntry(state.agentPeek);
    if(peek&&!ignorePeek)return agentPeekView(peek);
    if(!ignorePeek)state.agentPeek=null;
    const entries=allAgentEntries(),need=entries.filter(e=>e.task.status==='needs-input').length;
    return `<section class="agent-navigator" aria-label="All coding agents"><div class="agent-nav-summary"><strong>Across your worktrees</strong><small>${entries.length} agent sessions <span class="agent-summary-badge">${need} need you</span></small></div><label class="agent-nav-search">${icon('search')}<input id="agent-nav-search" type="search" value="${escape(state.agentNavQuery)}" placeholder="Find an agent or worktree…" aria-label="Search agents"></label><div class="agent-nav-controls"><div class="agent-nav-mode" role="group" aria-label="Group agents">${button('Priority','agent-mode',state.agentNavMode==='priority'?'active':'ghost',`data-mode="priority" aria-pressed="${state.agentNavMode==='priority'}"`)}${button('By task','agent-mode',state.agentNavMode==='task'?'active':'ghost',`data-mode="task" aria-pressed="${state.agentNavMode==='task'}"`)}</div><select id="agent-nav-repo" aria-label="Filter agents by repository"><option value="all">All repositories</option>${demo.repos.map(r=>`<option ${state.agentNavRepo===r?'selected':''}>${escape(r)}</option>`).join('')}</select></div><div class="agent-nav-list">${agentNavList()}</div><footer class="agent-nav-footer">Select to peek. Your current terminal stays in place.</footer></section>`;
  }
  function agentPeekView(entry) {
    const {root,task:t}=entry;
    const snapshot=window.CanopodTerminal.getSnapshot(t.id);
    const agentPane=snapshot.tabs.flatMap(tab=>tab.panes).find(p=>p.kind==='agent');
    const transcript=agentPane?.buffer?.trim()||t.messages.map(m=>`${m.role==='user'?'You':m.role==='handoff'?'Handoff':(m.provider||t.provider)+' · '+(m.model||t.model)}\n${m.text}`).join('\n\n');
    return `<section class="agent-peek" aria-label="Agent peek"><div class="agent-peek-breadcrumb">${button(`${icon('back')} ${state.layout?'Back to '+escape(focusScope(selected())):'All agents'}`,'close-agent-peek','ghost small')}<span>Peek</span></div><div class="agent-peek-heading"><h3>${escape(agentTitle(entry))}</h3><span class="agent-row-status ${t.status}">${statusNames[t.status]}</span><p>${escape(root.title)}${t!==root?' · Worker '+t.sessionNumber:''}</p></div><div class="agent-peek-scope"><span>${providerMark(t.provider)}${escape(t.provider)} · ${escape(t.model)}</span><span class="mono">${icon('branch')}${escape(t.branch)}</span></div><div class="agent-peek-note ${t.status==='needs-input'?'needs-input':''}"><strong>${t.status==='needs-input'?'Your input is needed':t.status==='waiting'?'Waiting for other sessions':'Latest update'}</strong><p>${escape(t.status==='needs-input'?t.question:t.summary)}</p></div><div class="agent-peek-output-label">${agentPane?'Terminal scrollback':'Session record'} <span>Read-only preview</span></div><pre class="agent-peek-output" tabindex="0">${escape(transcript.split('\n').slice(-180).join('\n'))}</pre><footer class="agent-peek-actions">${button(`${icon('terminal')} Open terminal`,'open-agent','primary',`data-agent="${t.id}" data-view="terminal"`)}${button(t.status==='needs-input'?'Open chat & answer':'Open chat','open-agent','secondary',`data-agent="${t.id}" data-view="chat"`)}<p class="agent-peek-help">${escape(focusScope(selected()))} remains active. Closing this peek keeps both sessions.</p></footer></section>`;
  }
  function openAgent(id,view='terminal') {
    if(state.layout)prepareCombinedSession(view);
    const entry=agentEntry(id);if(!entry)return;
    rememberDockScroll();
    state.selected=entry.root.id;state.sessionId=entry.task===entry.root?null:entry.task.id;
    state.screen='task';state.presentation='terminal';state.immersive=true;state.sidebar=false;state.inspector=false;state.file=0;state.focus=false;state.workflowSelection=null;state.agentPeek=null;
    if(view==='chat'){state.dockPanel='chat';state.dockLast='chat';}
    render();
    if(view==='chat')requestAnimationFrame(()=>requestAnimationFrame(()=>{if(entry.task.status==='needs-input')$('.question-card')?.scrollIntoView({block:'center'});else $('#reply')?.focus();}));
  }
  Object.assign(actions,{
    'peek-agent'(b){state.agentPeek=b.dataset.agent;updateFocusDock();},
    'close-agent-peek'(){state.agentPeek=null;updateFocusDock();$('#agent-nav-search')?.focus();},
    'agent-mode'(b){state.agentNavMode=b.dataset.mode;updateFocusDock();$(`[data-action="agent-mode"][data-mode="${state.agentNavMode}"]`)?.focus();},
    'agent-group'(b){const key=b.dataset.group;state.agentGroups[key]=!state.agentGroups[key];$('.agent-nav-list').innerHTML=agentNavList();$(`[data-group="${key}"]`)?.focus();},
    'clear-agent-search'(){state.agentNavQuery='';state.agentNavRepo='all';updateFocusDock();$('#agent-nav-search')?.focus();},
    'open-agent'(b){openAgent(b.dataset.agent,b.dataset.view);},
    'command-palette'(){openCommandPalette();}
  });
  document.addEventListener('input',e=>{if(e.target.id==='agent-nav-search'){state.agentNavQuery=e.target.value;$('.agent-nav-list').innerHTML=agentNavList();}});
  document.addEventListener('change',e=>{if(e.target.id==='agent-nav-repo'){state.agentNavRepo=e.target.value;$('.agent-nav-list').innerHTML=agentNavList();}});

  let paletteItems=[],paletteIndex=0,paletteOrigin=null;
  function paletteCommands() {
    const scoped=state.screen==='task'&&!!selected();
    const commands=[{id:'all-tasks',label:'Open all tasks',detail:'Workspace overview',icon:'grid',run:()=>actions.home()},{id:'new-task',label:'Start a new task',detail:'Choose a repository and agent',icon:'plus',run:()=>newTask()}];
    if(!scoped)return commands;
    const focus=()=>{if(state.layout){if(state.layout==='workflow')setCombinedLayout('workbench');return;}if(!inTerminalFocus()){state.presentation='terminal';state.immersive=true;render();}};
    const openPanel=panel=>{focus();if(panel==='changes')state.tool='changes';setFocusDock(panel);requestAnimationFrame(()=>requestAnimationFrame(()=>{if(inTerminalFocus()&&state.dockPanel===panel)$('#focus-dock-title')?.focus({preventScroll:true});}));};
    return [
      {id:'agents',label:'Browse all agents',detail:'Priority and parent / worker views',icon:'grid',run:()=>{state.agentPeek=null;openPanel('agents');}},
      {id:'chat',label:'Show chat beside terminal',detail:'Chat with '+focusScope(selected()),icon:'spark',run:()=>openPanel('chat')},
      {id:'changes',label:'Review session changes',detail:selected().branch,icon:'diff',run:()=>openPanel('changes')},
      {id:'workflow',label:'Show workflow beside terminal',detail:'Observed activity and reported subagents',icon:'branch',run:()=>openPanel('workflow')},
      {id:'focus',label:'Terminal only',detail:'Hide navigation and side panel',icon:'terminal',key:'⌘\\',run:()=>{if(state.layout){setCombinedLayout('terminal');return;}state.dockPanel=null;focus();if(inTerminalFocus())setFocusDock(null);}},
      {id:'change-agent',label:'Change agent or model',detail:'Keep this session’s context',icon:'refresh',run:()=>actions['change-agent']()},
      {id:'split',label:'Split terminal side by side',detail:'Keep the current terminal pane',icon:'terminal',key:'⌘D',run:()=>{focus();window.CanopodTerminal.focus();window.CanopodTerminal.handleShortcut({type:'keydown',key:'d',metaKey:true,altKey:false,shiftKey:false,target:document.activeElement,preventDefault(){},stopPropagation(){}});}},
      ...commands
    ];
  }
  function openCommandPalette() {
    if($('#dialog').open)return;
    paletteOrigin=document.activeElement;
    dialog('Find agent or command','','');
    const modal=$('#dialog');modal.classList.add('command-palette');modal.setAttribute('aria-label','Find agent or command');modal.removeAttribute('aria-labelledby');
    modal.innerHTML=`<label class="palette-search">${icon('search')}<input id="command-search" type="text" placeholder="Find an agent, worktree, or action…" aria-label="Find agent or command" role="combobox" aria-expanded="true" aria-controls="command-results" aria-autocomplete="list" autocomplete="off"><kbd>Esc</kbd></label><div id="command-results" class="palette-results" role="listbox" aria-label="Matching agents and commands"></div><footer class="palette-footer"><span>↑ ↓ navigate · Enter open · Esc dismiss</span><small id="palette-count"></small></footer>`;
    renderPaletteResults();$('#command-search').focus();
  }
  function renderPaletteResults() {
    const q=$('#command-search').value.trim().toLowerCase();
    const entries=allAgentEntries().sort((a,b)=>(({'needs-input':0,running:1,waiting:2,review:3,paused:4,completed:5})[a.task.status])-(({'needs-input':0,running:1,waiting:2,review:3,paused:4,completed:5})[b.task.status]));
    const sessions=entries.filter(e=>agentSearchText(e).includes(q)).map(e=>({id:'agent-'+e.task.id,label:agentTitle(e)+(e.task===e.root?'':' · '+e.root.title),detail:`${statusNames[e.task.status]} · ${e.task.repo} / ${e.task.branch}`,icon:e.task.status==='needs-input'?'alert':'terminal',group:'Sessions',run:()=>openAgent(e.task.id)}));
    const commands=paletteCommands().filter(c=>`${c.label} ${c.detail}`.toLowerCase().includes(q)).map(c=>({...c,group:'Actions'}));
    paletteItems=[...sessions,...commands];paletteIndex=0;
    let previous='';
    $('#command-results').innerHTML=paletteItems.map((c,i)=>{const heading=previous!==c.group?`<div class="palette-group" role="presentation">${c.group}</div>`:'';previous=c.group;return `${heading}<button type="button" id="palette-option-${i}" class="palette-option ${i===0?'selected':''}" data-action="palette-run" data-option="${i}" role="option" aria-selected="${i===0}" tabindex="-1">${icon(c.icon)}<span class="palette-option-copy"><strong>${escape(c.label)}</strong><small>${escape(c.detail)}</small></span>${c.key?`<kbd class="palette-key">${escape(c.key)}</kbd>`:''}</button>`;}).join('')||'<div class="agent-nav-empty"><strong>No matching agents or actions</strong><p>Try a repository, branch, or command.</p></div>';
    $('#palette-count').textContent=paletteItems.length+(paletteItems.length===1?' result':' results');
    if(paletteItems.length)$('#command-search').setAttribute('aria-activedescendant','palette-option-0');else $('#command-search').removeAttribute('aria-activedescendant');
  }
  function choosePalette(index) {
    const item=paletteItems[index];if(!item)return;
    $('#dialog').close();$('#dialog').classList.remove('command-palette');
    if(paletteOrigin?.isConnected)paletteOrigin.focus({preventScroll:true});
    item.run();
  }
  actions['palette-run']=b=>choosePalette(Number(b.dataset.option));
  document.addEventListener('input',e=>{if(e.target.id==='command-search')renderPaletteResults();});
  document.addEventListener('keydown',e=>{
    if(e.metaKey&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='p'&&!$('#dialog').open){e.preventDefault();e.stopImmediatePropagation();openCommandPalette();return;}
    if(!$('#dialog').classList.contains('command-palette')||!$('#dialog').open)return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();$('#dialog').close();$('#dialog').classList.remove('command-palette');if(paletteOrigin?.isConnected)paletteOrigin.focus({preventScroll:true});return;}
    if(e.isComposing)return;
    if(['ArrowDown','ArrowUp','Enter'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();if(e.key==='Enter'){choosePalette(paletteIndex);return;}if(!paletteItems.length)return;paletteIndex=(paletteIndex+(e.key==='ArrowDown'?1:paletteItems.length-1))%paletteItems.length;document.querySelectorAll('.palette-option').forEach((b,i)=>{b.classList.toggle('selected',i===paletteIndex);b.setAttribute('aria-selected',String(i===paletteIndex));});$('#command-search').setAttribute('aria-activedescendant','palette-option-'+paletteIndex);$('#palette-option-'+paletteIndex)?.scrollIntoView({block:'nearest'});}
  },true);
