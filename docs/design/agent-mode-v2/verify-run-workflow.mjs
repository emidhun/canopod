import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({headless:true});
const p=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
p.on('pageerror',e=>errors.push(e.message));
const taskId='worktree-search';
const terminal=()=>p.evaluate(()=>CanopodTerminal.getSnapshot());
const run=(id=taskId)=>p.evaluate(id=>CanopodRunEvents.snapshot(id),id);
const workflow=()=>p.locator('#combined-flow .run-workflow');
const button=name=>p.getByRole('button',{name,exact:true});
const layout=name=>p.locator('#compact-layout').selectOption(name);
const scenario=name=>p.locator('#run-scenario:visible').selectOption(name);
const next=()=>button('Next event').click();
const restart=()=>button('Restart replay').click();
const openTask=async query=>{await p.keyboard.press('Meta+k');await p.locator('#command-search').fill(query);assert.ok(await p.locator('.palette-option').count(),'No palette match for '+query);await p.keyboard.press('Enter');};
const terminalState=s=>s.tabs.map(t=>({id:t.id,title:t.title,active:t.active,zoomed:t.zoomed,panes:t.panes.map(pane=>({id:pane.id,active:pane.active,kind:pane.kind,input:pane.input,caret:pane.caret,history:pane.history,buffer:pane.buffer.replace(/\s+/g,'')}))}));
const dir=process.env.CANOPOD_SCREENSHOTS;

try{
 await p.goto(new URL('../canopod-agent-mode-v2.html#run',import.meta.url).href);await workflow().waitFor();
 assert.equal((await run()).taskId,taskId);assert.equal(await p.locator('.flow-node,.session-node,.combined-progress-step').count(),0);
 assert.match(await workflow().innerText(),/simulat|demo|sample/i);
 // Seed real view state before observing events. Replay must never write into or restart it.
 await layout('workbench');await p.waitForSelector('.xterm');
 if(!await p.locator('#reply').isVisible())await p.locator('.combined-context-rail [data-panel="chat"]').click();
 await p.locator('#reply').fill('Keep this conversation draft while inspecting the run');
 await p.locator('.iterm-pane').last().locator('textarea').focus();await p.keyboard.type('echo retained-run-output');await p.keyboard.press('Enter');await p.keyboard.type('git status');await p.keyboard.press('ArrowLeft');
 await p.waitForFunction(()=>CanopodTerminal.getSnapshot().tabs[0].panes.some(x=>x.kind==='shell'&&x.input==='git status'&&x.caret===9&&x.buffer.replace(/\s+/g,'').endsWith('❯gitstatus')));
 const baseline=terminalState(await terminal()),tabCount=(await terminal()).tabs.length;
 await p.getByRole('tab',{name:'Web preview',exact:true}).click();await p.locator('.iterm-preview-content #sample-search').fill('service');await button('Split with terminal').click();
 const previewRatio=(await terminal()).preview.ratio;
 await p.evaluate(()=>{window.runTerminal=document.querySelector('.iterm-surface');window.runPreview=document.querySelector('.iterm-preview-content');window.runPreviewApp=document.querySelector('.iterm-preview-content .mini-app');});
 const preserved=async()=>{
  assert.deepEqual(terminalState(await terminal()),baseline);
  assert.equal((await terminal()).preview.mode,'split');assert.equal((await terminal()).preview.ratio,previewRatio);
  assert.equal(await p.evaluate(()=>window.runTerminal===document.querySelector('.iterm-surface')&&window.runPreview===document.querySelector('.iterm-preview-content')&&window.runPreviewApp===document.querySelector('.iterm-preview-content .mini-app')),true);
  assert.equal(await p.locator('.iterm-preview-content #sample-search').inputValue(),'service');
 };
 await layout('workflow');await scenario('parallel');await restart();await preserved();
 let state=await run();assert.equal(state.cursor,1);assert.equal(state.agents.length,1);assert.equal(await workflow().locator('.run-node').count(),0);assert.match(await workflow().innerText(),/No subagents reported/);assert.equal(state.taskCompleted,false);
 const initialId=state.id;
 // Future children are absent. Each node appears only after its own start event.
 const observedTypes=new Set();let childInspected=false,nestedSeen=false,inputSeen=false,failureSeen=false,toolSuccessInspected=false;
 for(let safety=0;safety<80;safety++){
  state=await run();
  const nodeIds=await workflow().locator('.run-node[data-run-agent]').evaluateAll(nodes=>nodes.map(n=>n.dataset.runAgent));
  assert.deepEqual([...nodeIds].sort(),state.agents.some(agent=>agent.parentId)?state.agents.map(agent=>agent.id).sort():[]);
  assert.equal(nodeIds.length,state.cursor<5?0:state.cursor<6?2:state.cursor<9?3:4,'A tree is needed only once a reported subagent has started');
  const reportedIds=new Set(state.events.map(event=>event.id));
  const renderedIds=await workflow().locator('.run-event[data-run-event]').evaluateAll(nodes=>nodes.map(n=>n.dataset.runEvent));
  assert.ok(renderedIds.every(id=>reportedIds.has(id)),'The timeline must not reveal future events');
  assert.equal(state.id,initialId);assert.equal(state.taskCompleted,false);assert.notEqual(state.status,'completed');
  assert.match(await p.locator('.compact-titlebar .run-menu-summary').textContent(),new RegExp(`\\b${state.events.length} observed events\\b`));
  assert.equal((await terminal()).taskId,taskId);assert.equal((await terminal()).tabs.length,tabCount);
  for(const event of state.events)observedTypes.add(event.type);
  const children=state.agents.filter(agent=>agent.parentId);
  for(const child of children){assert.equal(child.terminalTaskId,null);assert.ok(state.agents.some(parent=>parent.id===child.parentId));}
  if(children.length&&!childInspected){
   await workflow().locator(`.run-node[data-run-agent="${children[0].id}"]`).click();
   assert.equal((await terminal()).taskId,taskId);assert.equal((await run()).cursor,state.cursor);await preserved();
   await workflow().locator(`.run-node[data-run-agent="${state.agents.find(agent=>!agent.parentId).id}"]`).click();childInspected=true;
  }
  nestedSeen ||= children.some(child=>state.agents.find(parent=>parent.id===child.parentId)?.parentId);
  const latest=state.events.at(-1);
  if(latest?.type==='tool.finished'&&!toolSuccessInspected){
   await workflow().locator(`[data-run-event="${latest.id}"]`).click();assert.match(await p.locator('.run-detail .run-status').innerText(),/Succeeded/);assert.equal(state.status,'running');await preserved();toolSuccessInspected=true;
  }
  if(latest?.type==='input.requested'){inputSeen=true;assert.equal(state.status,'needs-input');assert.match(await workflow().innerText(),/input|decision|permission/i);await preserved();}
  if(latest?.type==='input.received')assert.equal(state.status,'running');
  if(latest?.type==='tool.failed'){
   failureSeen=true;assert.equal(state.status,'running');assert.match(await workflow().innerText(),/fail/i);
   await workflow().locator(`[data-run-event="${latest.id}"]`).click();assert.match(await p.locator('.run-detail').innerText(),/npm test|empty.input|Exit 1/i);assert.equal((await run()).cursor,state.cursor);await preserved();
  }
  if(state.cursor===state.total)break;
  await next();
 }
 state=await run();assert.equal(state.cursor,state.total);assert.equal(state.events.at(-1).type,'turn.finished');assert.equal(state.taskCompleted,false);assert.notEqual(state.status,'completed');
 assert.equal(childInspected,true);assert.equal(nestedSeen,true);assert.equal(inputSeen,true);assert.equal(failureSeen,true);assert.equal(toolSuccessInspected,true);assert.ok(observedTypes.has('input.received'));
 assert.match(await workflow().innerText(),/turn.*finished|finished.*turn/i);assert.equal(await button('Next event').isDisabled(),true);await preserved();
 if(dir)await p.screenshot({path:dir+'/canopod-run-workflow-events.png'});
 // Reset and automatic replay affect only this recorded stream, not task/process state.
 await restart();assert.equal((await run()).cursor,1);assert.equal(await workflow().locator('.run-node').count(),0);await preserved();
 await button('Play demo').click();await p.waitForFunction(()=>CanopodRunEvents.snapshot('worktree-search').cursor>1);await button('Pause replay').click();
 const pausedCursor=(await run()).cursor;await p.waitForTimeout(1400);assert.equal((await run()).cursor,pausedCursor);await preserved();
 await layout('workbench');assert.equal(await p.locator('#reply').inputValue(),'Keep this conversation draft while inspecting the run');await preserved();
 // Selecting another terminal session cannot inherit or advance this stream.
 await openTask('settings-dark-mode');assert.equal((await terminal()).taskId,'settings-theme');await layout('workflow');await scenario('solo');await restart();await next();
 assert.equal((await run('settings-theme')).scenario,'solo');assert.equal((await run('settings-theme')).agents.length,1);assert.equal((await run()).cursor,pausedCursor);
 await openTask('worktree-search');await layout('workflow');assert.equal((await run()).scenario,'parallel');assert.equal((await run()).cursor,pausedCursor);await preserved();
 // A solo run never invents worker branches or fixed process stages.
 await scenario('solo');await restart();
 for(let safety=0;safety<60;safety++){state=await run();assert.equal(state.agents.length,1);assert.equal(await workflow().locator('.run-node').count(),0);if(state.cursor===state.total)break;await next();}
 state=await run();assert.equal(state.cursor,state.total);assert.equal(state.events.some(event=>event.type==='subagent.started'),false);assert.equal(state.taskCompleted,false);await preserved();
 // An ordinary shell without instrumentation presents only what can be observed.
 await scenario('unconnected');state=await run();assert.equal(state.status,'unconnected');assert.equal(state.agents.length,0);assert.equal(await workflow().locator('.run-node').count(),0);assert.match(await workflow().innerText(),/not connected|unconnected|terminal.only|no.*events|without.*events/i);
 assert.equal(state.events.some(event=>event.type==='subagent.started'),false);assert.equal(state.taskCompleted,false);await preserved();
 // The timeline/inspector remains usable on narrower screens.
 await scenario('parallel');
 for(const width of [800,390]){
  await p.setViewportSize({width,height:844});await workflow().waitFor();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(await p.locator('.combined-dock').isVisible())await button('Collapse side panel').click();
  const box=await workflow().boundingBox();assert.ok(box&&box.width>100&&box.height>100);await next();await preserved();
 }
 if(dir)await p.screenshot({path:dir+'/canopod-run-workflow-mobile.png'});
 await p.setViewportSize({width:1440,height:960});await layout('workbench');await preserved();if(!await p.locator('#reply').isVisible())await p.locator('.combined-context-rail [data-panel="chat"]').click();assert.equal(await p.locator('#reply').inputValue(),'Keep this conversation draft while inspecting the run');
 assert.deepEqual(errors,[]);
 console.log('PASS observed run workflow: reported child hierarchy, no invented stages/terminals, input/failure/turn-end semantics, replay controls, terminal/preview preservation, per-session isolation, solo/unconnected fallbacks, and responsive layout.');
}finally{await browser.close();}
