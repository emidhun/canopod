  // Observational workflow: views consume reported events; they never schedule work.
  const runViews=new Map(),runReplays=new Map();
  const runStatusNames={running:'Working','needs-input':'Needs you',finished:'Turn finished',failed:'Failed',unconnected:'Terminal only'};
  const runScenarios=[['parallel','Parallel investigation'],['solo','Single-agent run'],['unconnected','Terminal only']];
  const runState=t=>window.CanopodRunEvents.get(t);
  function runView(t){if(!runViews.has(t.id))runViews.set(t.id,{agent:null,event:null,filter:'all'});return runViews.get(t.id);}
  function runLabel(status){return runStatusNames[status]||status||'Observed';}
  function runBadge(status,label){return `<span class="run-status ${escape(status)}"><i></i>${escape(label||runLabel(status))}</span>`;}
  function runEventIcon(e){return e.type.includes('subagent')?'spark':e.type.includes('input')||e.type.includes('permission')?'alert':e.type.includes('file')?'file':e.type.includes('finished')||e.type.includes('completed')?'check':e.command?'terminal':'clock';}
  function runEventRows(t,events,compact=false){
    const view=runView(t),run=runState(t);
    return events.map(e=>{const agent=run.agents.find(a=>a.id===e.agentId);return `<button type="button" class="run-event ${view.event===e.id?'selected':''} ${escape(e.status||'')}" data-action="run-event" data-run-event="${escape(e.id)}" aria-pressed="${view.event===e.id}"><time class="run-event-time">${escape(e.time)}</time><span class="run-event-icon">${icon(runEventIcon(e))}</span><span class="run-event-copy"><strong class="run-event-title">${escape(e.title)}</strong>${compact?'':`<span class="run-event-detail">${escape(e.detail||e.command||'')}</span>`}<small class="run-event-agent">${escape(agent?.parentId?agent.name:'Main session')}${e.file?' · '+escape(e.file.split('/').pop()):''}</small></span>${e.status==='failed'?runBadge('failed'):''}</button>`;}).join('');
  }
  function runNode(t,run,agent){
    const view=runView(t),children=run.agents.filter(a=>a.parentId===agent.id),selectedNode=(view.agent||run.agents[0]?.id)===agent.id&&!view.event;
    return `<li class="run-node-branch"><button type="button" class="run-node ${selectedNode?'selected':''} ${escape(agent.status)}" data-action="run-agent" data-run-agent="${escape(agent.id)}" aria-pressed="${selectedNode}"><span class="run-node-top"><span class="run-node-icon">${icon(agent.parentId?'spark':'terminal')}</span><span class="run-node-title">${escape(agent.parentId?agent.name:'Main session')}</span></span><span class="run-node-summary">${escape(agent.summary||agent.name)}</span><span class="run-node-meta"><span>${escape(agent.provider||t.provider)}</span>${runBadge(agent.status,agent.status==='finished'&&agent.parentId?'Finished':undefined)}</span></button>${children.length?`<ul class="run-node-children">${children.map(a=>runNode(t,run,a)).join('')}</ul>`:''}</li>`;
  }
  function runDetail(t){
    const run=runState(t),view=runView(t),event=run.events.find(e=>e.id===view.event),agent=run.agents.find(a=>a.id===(event?.agentId||view.agent))||run.agents[0];
    const child=!!agent?.parentId,parent=run.agents.find(a=>a.id===agent?.parentId);
    const detailLabel=event?.status==='finished'?(event.type==='turn.finished'?'Turn finished':event.type==='subagent.finished'?'Finished':'Succeeded'):agent?.status==='finished'&&child&&!event?'Finished':undefined;
    return `<section class="run-detail"><span class="run-eyebrow">${event?'Observed event':child?'Reported subagent':'Selected terminal run'}</span><h3>${escape(event?.title||(child?agent.name:'Main session'))}</h3>${runBadge(event?.status||agent?.status||run.status,detailLabel)}<p>${escape(event?.detail||agent?.summary||t.title)}</p>${event?.command?`<pre class="run-command">${escape(event.command)}</pre>`:''}${event?.result?`<div class="run-result">${escape(typeof event.result==='string'?event.result:JSON.stringify(event.result))}</div>`:''}<dl class="run-facts"><dt>Agent</dt><dd>${escape(run.scenario==='unconnected'?'Not reported':agent?.provider||t.provider)}</dd><dt>Worktree</dt><dd>${escape(t.repo)}<small>${escape(agent?.worktree||t.branch)}</small></dd>${event?`<dt>Reported at</dt><dd>${escape(event.time)}</dd>`:''}${parent?`<dt>Spawned by</dt><dd>${escape(parent.parentId?parent.name:'Main session')}</dd>`:''}<dt>Terminal</dt><dd>${child?'Uses its parent run':'This session'}<small>${child?'No separate terminal or worktree reported.':'Terminal stays open while you inspect this run.'}</small></dd>${event?.file?`<dt>File</dt><dd class="mono">${escape(event.file)}</dd>`:''}<dt>Source</dt><dd>${run.scenario==='unconnected'?'Terminal lifecycle only':'Simulated agent events'}</dd></dl>${run.status==='finished'?'<div class="run-detail-note">The agent finished responding. Tests, task completion, and your approval are separate outcomes.</div>':''}${run.scenario==='unconnected'?'<div class="run-detail-note">This terminal has no connected run events. Its internal tasks and subagents are unknown.</div>':''}<div class="run-detail-actions">${button(`${icon('terminal')} Open owning terminal`,'run-terminal','secondary')}${button(`${icon('spark')} Open session chat`,'run-chat','ghost')}${button(`${icon('diff')} Review changes`,'run-changes','ghost')}${button('Change agent or model','change-agent','ghost small')}${button('Task context','task-context','ghost small')}</div>${child?'<p class="run-detail-footnote">Inspecting a subagent does not switch your active terminal. Chat and handoff actions apply to its owning session.</p>':''}</section>`;
  }
  function runWorkflowMarkup(t){
    const run=runState(t),view=runView(t),children=run.agents.filter(a=>a.parentId),roots=run.agents.filter(a=>!a.parentId),playing=runReplays.has(t.id);
    const shown=view.filter==='all'?run.events:run.events.filter(e=>e.agentId===view.filter);
    const active=children.filter(a=>a.status==='running').length;
    return `<section class="run-workflow ${children.length?'has-subagents':'is-solo'}" aria-label="Observed agent run" data-run-task="${escape(t.id)}"><header class="run-heading"><div class="run-heading-copy"><span class="run-eyebrow">Workflow <span class="run-demo-badge">Simulated run</span></span><h2>${escape(t.title)}</h2><p>Activity follows the run. Subagents appear when they are reported.</p></div><div class="run-heading-actions">${button(`${icon('terminal')} Terminal`,'run-terminal','secondary small')}</div></header><div class="run-playback"><label class="run-scenario-label">Example<select id="run-scenario" class="run-scenario" aria-label="Run example">${runScenarios.map(([id,label])=>`<option value="${id}" ${run.scenario===id?'selected':''}>${label}</option>`).join('')}</select></label><div class="run-playback-actions">${button(icon(playing?'pause':'play')+' '+(playing?'Pause replay':'Play demo'),'run-play','secondary small',`aria-label="${playing?'Pause replay':'Play demo'}" ${run.cursor>=run.total?'disabled':''}`)}${button('Next event '+icon('arrow'),'run-next','secondary small',`aria-label="Next event" ${run.cursor>=run.total?'disabled':''}`)}${button(icon('refresh'),'run-reset','icon-btn','aria-label="Restart replay" title="Restart event replay; terminal sessions stay intact"')}</div></div><div class="run-summary">${runBadge(run.status)}<span>${run.events.length} observed events</span>${children.length?`<span>${children.length} subagents · ${active} working</span>`:'<span>No subagents reported</span>'}<span class="spacer"></span><span class="run-source">${run.scenario==='unconnected'?'No event connection':'Demo event stream'}</span></div>${run.scenario==='unconnected'?`<div class="run-connection-note">${icon('info')}<div><strong>Only terminal activity is available</strong><p>Connect agent events to see tool calls and subagents. Ordinary terminal use continues normally.</p></div></div>`:''}<div class="run-body">${children.length?`<aside class="run-tree" aria-label="Reported agent tree"><div class="run-section-heading"><h3>Agents in this run</h3><small>${run.agents.length}</small></div><ul class="run-node-list">${roots.map(a=>runNode(t,run,a)).join('')}</ul><p class="run-tree-legend">Lines show who spawned whom. They do not imply task dependencies.</p></aside>`:''}<section class="run-activity" aria-label="Run activity"><header class="run-activity-header"><div><h3>${view.filter==='all'?'Activity':'Subagent activity'}</h3><small>${view.filter==='all'?'Reported in time order':escape(run.agents.find(a=>a.id===view.filter)?.name||'')}</small></div>${view.filter!=='all'?button('All activity','run-all','ghost small'):''}</header><div class="run-event-list">${shown.length?runEventRows(t,shown):'<div class="run-empty">No events reported for this agent yet.</div>'}</div></section></div><footer class="run-footer"><span>${icon('branch')}${escape(t.repo)} / ${escape(t.branch)}</span><span>Replay only · no agent or command is running</span></footer></section>`;
  }
  // Refresh only run UI. No task render, terminal unmount, or preview reload.
  function refreshRunViews(){
    if(state.screen!=='task'||!selected())return;
    const t=selected(),target=$('#combined-flow');
    document.querySelectorAll('.compact-progress').forEach(el=>{el.innerHTML=combinedTaskProgress(selectedRoot());});
    if(target&&!target.hidden){
      const focused=document.activeElement,focusAction=target.contains(focused)?focused.dataset.action:null,focusId=target.contains(focused)?focused.id:null,focusEvent=focused.dataset?.runEvent,focusAgent=focused.dataset?.runAgent;
      const list=target.querySelector('.run-event-list'),scroll=list?.scrollTop||0,atEnd=!list||list.scrollHeight-list.clientHeight-scroll<45;
      const treeScroll=target.querySelector('.run-tree')?.scrollTop||0;
      target.innerHTML=runWorkflowMarkup(t);
      const nextList=target.querySelector('.run-event-list');if(nextList)nextList.scrollTop=atEnd?nextList.scrollHeight:scroll;
      const tree=target.querySelector('.run-tree');if(tree)tree.scrollTop=treeScroll;
      let next=focusEvent?target.querySelector(`[data-run-event="${CSS.escape(focusEvent)}"]`):focusAgent?target.querySelector(`[data-run-agent="${CSS.escape(focusAgent)}"]`):focusId?document.getElementById(focusId):focusAction?target.querySelector(`[data-action="${focusAction}"]`):null;
      if(next?.disabled)next=target.querySelector('[data-action="run-reset"]');next?.focus({preventScroll:true});
    }
    if(state.dockPanel==='workflow'){
      const content=$('.focus-dock-content'),scroll=content?.scrollTop||0;
      if(content){content.innerHTML=state.layout==='workflow'?runDetail(t):dockWorkflow(t);content.scrollTop=scroll;}
      if($('#focus-dock-title'))$('#focus-dock-title').textContent=state.layout==='workflow'?'Run details':'Workflow';
    }
  }
  function stopRunReplay(id){const handle=runReplays.get(id);if(handle)clearInterval(handle);runReplays.delete(id);}
  function fullRunWorkflow(){
    if(state.layout)setCombinedLayout('workflow');else enterCombinedWorkspace('workflow');
  }
  renderCombinedFlow=function(){const target=$('#combined-flow');if(target){target.setAttribute('aria-label','Observed agent run');target.innerHTML=runWorkflowMarkup(selected());}};
  combinedTaskProgress=function(){const run=runState(selected()),children=run.agents.filter(a=>a.parentId);return `<span class="run-menu-summary">${runBadge(run.status)} ${run.events.length} observed events · ${children.length} subagents</span>`;};
  dockWorkflow=function(t){const run=runState(t);return `<section class="run-compact"><header><span class="run-eyebrow">Observed run · demo</span><h3>${escape(t.title)}</h3>${runBadge(run.status)}</header><p>${run.agents.filter(a=>a.parentId).length} subagents reported · ${run.events.length} events</p><div class="run-compact-events">${runEventRows(t,run.events.slice(-5),true)}</div>${button('Open full workflow '+icon('arrow'),'focus-full-workflow','secondary')}<p class="form-note">${run.scenario==='unconnected'?'Terminal activity only; no connected agent events.':'Events are simulated. Your terminal session stays intact.'}</p></section>`;};
  const runOriginalDock=updateCombinedDock;
  updateCombinedDock=function(moveFocus=true){runOriginalDock(moveFocus);if(state.dockPanel==='workflow'&&state.layout==='workflow'){$('.focus-dock-content').innerHTML=runDetail(selected());$('#focus-dock-title').textContent='Run details';}};
  // All workflow entry points use the same observed run, including older links.
  renderWorkflow=function(){fullRunWorkflow();};
  renderParallelWorkflow=function(){fullRunWorkflow();};
  const runLayoutSetter=setCombinedLayout,runWorkspaceEntry=enterCombinedWorkspace;
  function keepNarrowRunVisible(layout){if(layout==='workflow'&&innerWidth<760){state.dockPanel=null;updateCombinedDock(false);}}
  setCombinedLayout=function(layout){runLayoutSetter(layout);keepNarrowRunVisible(layout);};
  enterCombinedWorkspace=function(layout='workbench'){runWorkspaceEntry(layout);keepNarrowRunVisible(layout);};
  actions['view-workflow']=fullRunWorkflow;
  actions['focus-full-workflow']=fullRunWorkflow;
  actions['parallel-overview']=fullRunWorkflow;
  actions['compact-workflow']=fullRunWorkflow;
  const runOriginalPresentation=actions.presentation;
  actions.presentation=function(b){if(b.dataset.view==='workflow'){fullRunWorkflow();return;}runOriginalPresentation(b);};
  // Retain task context/handoffs without presenting an invented stage count.
  const runOriginalContinuity=continuityBar;
  continuityBar=function(t){const run=runState(t);return runOriginalContinuity(t).replace(/<span class="stage-progress">.*?<\/span>/,`<span class="stage-progress">${run.events.length} observed events</span>`);};
  const runOriginalBaseContext=baseTaskContext;
  baseTaskContext=function(t){
    if(t.contextSummary)return runOriginalBaseContext(t);
    const run=runState(t),latest=run.events.at(-1),decisions=t.messages.filter(m=>m.role==='user').slice(1).slice(-3);
    return `Goal: ${t.prompt}\n\nWorkspace: ${t.repo} / ${t.branch}\nTask: ${t.summary}\nChanges: ${t.files.length} files\nVerification: ${t.testSummary}\n\nObserved run (simulated): ${runLabel(run.status)}\n${run.events.length} events; ${run.agents.filter(a=>a.parentId).length} reported subagents.\nLatest: ${latest?.title||'No events reported'}${decisions.length?'\n\nDecisions and instructions:\n'+decisions.map(m=>'• '+m.text).join('\n'):''}`;
  };
  const runOriginalSingleTask=renderSingleTask;
  renderSingleTask=function(...args){runOriginalSingleTask(...args);$('.stepper')?.remove();};
  Object.assign(actions,{
    'run-next'(){const t=selected();stopRunReplay(t.id);window.CanopodRunEvents.next(t);refreshRunViews();},
    'run-play'(){const t=selected();if(runReplays.has(t.id)){stopRunReplay(t.id);refreshRunViews();return;}if(runState(t).cursor>=runState(t).total)return;runReplays.set(t.id,setInterval(()=>{const run=window.CanopodRunEvents.next(t);if(run.cursor>=run.total)stopRunReplay(t.id);if(selected()?.id===t.id)refreshRunViews();},1400));refreshRunViews();},
    'run-reset'(){const t=selected();stopRunReplay(t.id);runViews.delete(t.id);window.CanopodRunEvents.reset(t);refreshRunViews();},
    'run-agent'(b){const t=selected(),view=runView(t),run=runState(t),agent=run.agents.find(a=>a.id===b.dataset.runAgent);if(!agent)return;view.agent=agent.id;view.event=null;view.filter=agent.parentId?agent.id:'all';if(state.layout==='workflow'&&!state.dockPanel)setCombinedDock('workflow');refreshRunViews();},
    'run-event'(b){const t=selected(),view=runView(t),event=runState(t).events.find(e=>e.id===b.dataset.runEvent);if(!event)return;view.event=event.id;view.agent=event.agentId;if(state.layout!=='workflow')fullRunWorkflow();if(state.dockPanel!=='workflow')setCombinedDock('workflow');refreshRunViews();},
    'run-all'(){const t=selected(),view=runView(t);view.filter='all';view.agent=null;view.event=null;refreshRunViews();},
    'run-terminal'(){if(state.layout)setCombinedLayout('workbench');else actions['show-terminal']();window.CanopodTerminal.focus();},
    'run-chat'(){if(state.layout==='workflow')setCombinedLayout('workbench');setFocusDock('chat');$('#reply')?.focus();},
    'run-changes'(){if(state.layout==='workflow')setCombinedLayout('workbench');state.tool='changes';setFocusDock('changes');}
  });
  document.addEventListener('change',e=>{if(e.target.id!=='run-scenario')return;const t=selected();stopRunReplay(t.id);runViews.delete(t.id);window.CanopodRunEvents.configure(t,e.target.value);refreshRunViews();});
  const runResetDemo=actions.reset;
  actions.reset=function(...args){[...runReplays.keys()].forEach(stopRunReplay);runViews.clear();window.CanopodRunEvents.clear();return runResetDemo(...args);};
  const runEmptyDemo=actions['empty-demo'];
  actions['empty-demo']=function(...args){[...runReplays.keys()].forEach(stopRunReplay);runViews.clear();window.CanopodRunEvents.clear();return runEmptyDemo(...args);};
