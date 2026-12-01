import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({headless:true});
const p=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
p.on('pageerror',e=>errors.push(e.message));
const snap=()=>p.evaluate(()=>CanopodTerminal.getSnapshot());
const button=name=>p.getByRole('button',{name,exact:true});
const previewTab=()=>p.getByRole('tab',{name:'Web preview',exact:true});
const terminalTab=()=>p.locator('.iterm-tab[data-tab-id]').first();
const previewInput=()=>p.locator('.iterm-preview-content #sample-search');
const summary=name=>p.locator(`summary[aria-label="${name}"]:visible`);
const session=async id=>{await summary('Choose agent session').click();await p.locator(`.compact-session-choice[data-session="${id}"]:visible`).click();};
const mode=async name=>{await summary('Open workspace menu').click();await p.locator('.workspace-mode-switch').getByRole('button',{name,exact:true}).click();};
const openTask=async query=>{await p.keyboard.press('Meta+k');await p.locator('#command-search').fill(query);await p.keyboard.press('Enter');};
const dir=process.env.CANOPOD_SCREENSHOTS;
// Resizing may reflow xterm lines; preserve their text, identities, and editing state.
const terminals=s=>s.tabs.map(t=>({id:t.id,title:t.title,active:t.active,zoomed:t.zoomed,panes:t.panes.map(pane=>({id:pane.id,active:pane.active,kind:pane.kind,input:pane.input,caret:pane.caret,history:pane.history,buffer:pane.buffer.replace(/\s+/g,'')}))}));
const preserved=async baseline=>assert.deepEqual(terminals(await snap()),baseline);
const hasArea=async locator=>{const box=await locator.boundingBox();assert.ok(box&&box.width>80&&box.height>80,'Visible workspace content must have usable dimensions');return box;};

try{
 await p.goto(new URL('../canopod-agent-mode-v2.html#focus',import.meta.url).href);
 await p.waitForSelector('.compact-terminal');await openTask('worktree-search');
 assert.equal((await snap()).taskId,'worktree-search');
 const shell=p.locator('.iterm-pane').last().locator('textarea');
 await shell.focus();await p.keyboard.type('echo retained-preview-buffer');await p.keyboard.press('Enter');await p.keyboard.type('git status');await p.keyboard.press('ArrowLeft');await p.keyboard.press('ArrowLeft');
 await p.waitForFunction(()=>CanopodTerminal.getSnapshot().tabs[0].panes.some(x=>x.kind==='shell'&&x.input==='git status'&&x.caret===8&&x.buffer.replace(/\s+/g,'').endsWith('❯gitstatus')));
 // Preview is a peer; opening it must not rebuild or dispose the shell beneath it.
 const baseline=terminals(await snap());
 await p.evaluate(()=>{window.previewTerminal=document.querySelector('.iterm-surface');window.previewPanes=[...document.querySelectorAll('.iterm-pane')];});
 await previewTab().click();assert.equal(await previewTab().getAttribute('aria-selected'),'true');
 assert.equal((await snap()).preview.mode,'preview');assert.match((await snap()).preview.url,/localhost:1421/);assert.equal(await p.locator('.iterm-terminal-content:visible').count(),0);await hasArea(p.locator('.iterm-preview'));
 assert.match(await p.locator('.iterm-preview').innerText(),/Sample|simulat/i);
 assert.equal(await p.evaluate(()=>window.previewTerminal===document.querySelector('.iterm-surface')&&window.previewPanes.every(el=>el.isConnected)),true);await preserved(baseline);
 // This example contains real local interaction, not a decorative screenshot.
 await previewInput().fill('service');assert.equal(await p.locator('.iterm-preview-content [data-branch]:visible').count(),1);assert.match(await p.locator('.iterm-preview-content [data-branch]:visible').innerText(),/fix\/service-recovery/);
 await button('Split with terminal').click();assert.equal((await snap()).preview.mode,'split');await hasArea(p.locator('.iterm-terminal-content'));await hasArea(p.locator('.iterm-preview'));
 const originalRatio=(await snap()).preview.ratio,originalTerminalWidth=(await p.locator('.iterm-terminal-content').boundingBox()).width;
 await p.locator('.iterm-preview-divider').focus();await p.keyboard.press('ArrowRight');assert.notEqual((await snap()).preview.ratio,originalRatio);assert.ok(Math.abs((await p.locator('.iterm-terminal-content').boundingBox()).width-originalTerminalWidth)>5);
 const splitRatio=(await snap()).preview.ratio;
 assert.equal(await previewInput().inputValue(),'service');await preserved(baseline);
 if(dir)await p.screenshot({path:dir+'/canopod-web-preview-split.png'});
 // Full-screen is reversible and restores the prior split, including preview input.
 await button('Full-screen preview').click();assert.equal((await snap()).preview.fullScreen,true);assert.equal(await p.locator('.iterm-terminal-content:visible').count(),0);
 await hasArea(p.locator('.iterm-preview'));await button('Restore preview layout').click();assert.equal((await snap()).preview.fullScreen,false);assert.equal((await snap()).preview.mode,'split');assert.equal((await snap()).preview.ratio,splitRatio);assert.equal(await previewInput().inputValue(),'service');await preserved(baseline);
 await button('Full-screen preview').click();await button('Restore preview layout').focus();await p.keyboard.press('Escape');assert.equal((await snap()).preview.fullScreen,false);assert.equal((await snap()).preview.mode,'split');assert.equal((await snap()).preview.ratio,splitRatio);assert.equal(await previewInput().inputValue(),'service');await preserved(baseline);
 // Inputs in Preview must not trigger terminal split/find/close on a hidden pane.
 await button('Preview only').click();await previewInput().focus();await p.keyboard.press('Meta+d');await p.keyboard.press('Meta+f');
 assert.equal(await p.locator('.iterm-find:visible').count(),0);await preserved(baseline);
 await previewInput().focus();await p.keyboard.press('Meta+w');assert.equal(p.isClosed(),false);await preserved(baseline);
 await previewTab().click();assert.equal(await previewInput().inputValue(),'service');
 await button('Close web preview').click();assert.equal((await snap()).preview.mode,'terminal');await preserved(baseline);
 // Moving between tabs keeps Preview's document and terminal editing state.
 await previewTab().click();await terminalTab().click();assert.equal((await snap()).preview.mode,'terminal');await preserved(baseline);
 await previewTab().click();assert.equal(await previewInput().inputValue(),'service');const reloadCount=(await snap()).preview.reloadCount;await button('Reload preview').click();assert.equal((await snap()).preview.reloadCount,reloadCount+1);assert.equal(await previewInput().inputValue(),'');await hasArea(p.locator('.iterm-preview'));await preserved(baseline);
 // Both preview arrangements remain inside small viewports and restore usable terminals.
 for(const width of [800,390]){
  await p.setViewportSize({width,height:844});await button('Split with terminal').click();await hasArea(p.locator('.iterm-preview'));await hasArea(p.locator('.iterm-terminal-content'));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await button('Full-screen preview').click();await hasArea(p.locator('.iterm-preview'));assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await button('Restore preview layout').click();
 }
 await p.setViewportSize({width:1440,height:960});await terminalTab().click();await hasArea(p.locator('.iterm-terminal-content'));await preserved(baseline);
 if(dir){await previewTab().click();await button('Full-screen preview').click();await p.screenshot({path:dir+'/canopod-web-preview-fullscreen.png'});await button('Restore preview layout').click();}

 // Each worker owns its preview mode; peeking and other sessions cannot replace it.
 await p.goto(new URL('../canopod-agent-mode-v2.html#combined',import.meta.url).href);await p.reload();await p.waitForSelector('.compact-terminal');
 await p.locator('#reply').fill('Keep API conversation while previewing');
 await p.locator('.iterm-pane').last().locator('textarea').focus();await p.keyboard.type('echo api-preview-draft');
 await p.waitForFunction(()=>CanopodTerminal.getSnapshot().tabs[0].panes.some(x=>x.kind==='shell'&&x.input==='echo api-preview-draft'&&x.buffer.replace(/\s+/g,'').includes('echoapi-preview-draft')));
 const apiBaseline=terminals(await snap());await previewTab().click();await button('Split with terminal').click();
 assert.match((await snap()).preview.url,/localhost:8310/);
 await session('export-ui');assert.equal((await snap()).taskId,'export-ui');assert.equal((await snap()).preview.mode,'terminal');await previewTab().click();assert.equal((await snap()).preview.mode,'preview');assert.match((await snap()).preview.url,/localhost:8320/);
 await session('export-api');assert.equal((await snap()).taskId,'export-api');assert.equal((await snap()).preview.mode,'split');await preserved(apiBaseline);assert.equal(await p.locator('#reply').inputValue(),'Keep API conversation while previewing');
 await p.locator('.combined-navigator .agent-nav-row[data-agent="export-ui"]').click();assert.equal((await snap()).taskId,'export-api');assert.equal((await snap()).preview.mode,'split');await preserved(apiBaseline);
 await p.locator('[data-action="close-agent-peek"]').click();assert.equal(await p.locator('#reply').inputValue(),'Keep API conversation while previewing');
 await p.locator('#compact-layout').selectOption('workflow');assert.equal(await p.locator('#terminal-host:visible').count(),0);await p.locator('#compact-layout').selectOption('workbench');assert.equal((await snap()).preview.mode,'split');await preserved(apiBaseline);
 await session('export-ui');assert.equal((await snap()).preview.mode,'preview');await session('export-api');assert.equal((await snap()).preview.mode,'split');

 // Worktree Preview is independent of Agent mode and preserves native view shortcuts.
 await summary('Choose agent session').click();await button('Manage this worktree').click();await p.getByRole('tab',{name:'Terminal',exact:true}).click();
 assert.equal((await snap()).taskId,'wm-tj-api');await p.locator('.xterm textarea').focus();await p.keyboard.type('echo worktree-preview-draft');
 await p.waitForFunction(()=>CanopodTerminal.getSnapshot().tabs[0].panes[0].input==='echo worktree-preview-draft'&&CanopodTerminal.getSnapshot().tabs[0].panes[0].buffer.replace(/\s+/g,'').includes('echoworktree-preview-draft'));
 const wmBaseline=terminals(await snap());
 await previewTab().click();await button('Split with terminal').click();assert.equal(await p.locator('#compact-worktree-view').inputValue(),'terminal');assert.match((await snap()).preview.url,/localhost:8280/);await hasArea(p.locator('.iterm-preview'));await preserved(wmBaseline);
 await mode('Agent mode');assert.equal((await snap()).taskId,'export-api');assert.equal((await snap()).preview.mode,'split');await preserved(apiBaseline);
 await mode('Worktrees');assert.equal((await snap()).taskId,'wm-tj-api');assert.equal((await snap()).preview.mode,'split');await preserved(wmBaseline);
 await p.keyboard.press('Meta+1');assert.equal(await p.getByRole('tab',{name:'Runtime',exact:true}).getAttribute('aria-selected'),'true');await p.keyboard.press('Meta+2');assert.equal(await p.locator('#compact-worktree-view').inputValue(),'terminal');assert.equal((await snap()).preview.mode,'split');await preserved(wmBaseline);
 assert.deepEqual(errors,[]);
 console.log('PASS web preview: peer tab, terminal DOM/buffer/input/caret preservation, interactive preview, split/full-screen restore, keyboard ownership, narrow layouts, per-session state, peek/workflow preservation, and independent Worktrees preview.');
}finally{await browser.close();}
