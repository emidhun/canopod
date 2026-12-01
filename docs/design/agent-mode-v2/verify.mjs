import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const snapshot=()=>page.evaluate(()=>CanopodTerminal.getSnapshot());
const panel=name=>page.getByRole('button',{name:name+' side panel',exact:true}).click();
const palette=async()=>{await page.getByRole('button',{name:'Find agent or command',exact:true}).click();await page.locator('#command-search').focus();};
const choose=async q=>{await palette();await page.locator('#command-search').fill(q);assert.ok(await page.locator('.palette-option').count(),'No palette result for '+q);await page.keyboard.press('Enter');};
const row=id=>page.locator(`.agent-nav-row[data-agent="${id}"]`);
const screenshotDir=process.env.CANOPOD_SCREENSHOTS;
try {
 const url=new URL('../canopod-agent-mode-v2.html#herdr',import.meta.url).href;
 await page.goto(url);await page.waitForSelector('.agent-nav-row');await page.waitForTimeout(150);
 assert.equal((await snapshot()).taskId,'export-api');assert.equal(await page.locator('.agent-nav-row').count(),12);
 assert.match(await page.locator('.agent-group-heading').first().innerText(),/Needs you/);
 assert.equal(await page.locator('.focus-dock:visible').count(),1);
 if(screenshotDir)await page.screenshot({path:screenshotDir+'/canopod-herdr-agents.png'});
 // Peeking never changes terminal ownership, process UI, buffers, or pending input.
 await page.locator('.iterm-pane').last().locator('textarea').focus();await page.keyboard.type('echo keep-api-history');await page.keyboard.press('Enter');await page.keyboard.type('git status');
 await page.evaluate(()=>window.testSurface=document.querySelector('.iterm-surface'));
 await row('export-ui').click();assert.equal((await snapshot()).taskId,'export-api');assert.equal(await page.evaluate(()=>window.testSurface===document.querySelector('.iterm-surface')),true);
 assert.match(await page.locator('.agent-peek-note').innerText(),/filtered/);assert.equal((await snapshot()).tabs[0].panes.find(p=>p.kind==='shell').input,'git status');
 if(screenshotDir)await page.screenshot({path:screenshotDir+'/canopod-herdr-peek.png'});
 await page.locator('[data-action="close-agent-peek"]').click();assert.equal((await snapshot()).taskId,'export-api');
 // Grouping, collapse, free-text search and repository filters remain independent of focus.
 await page.locator('[data-mode="task"]').click();assert.equal(await page.locator('.agent-group').count(),7);assert.equal(await page.locator('.agent-nav-row.child').count(),5);
 await page.locator('[data-group="task-parallel-export"]').click();assert.equal(await row('export-ui').count(),0);await page.locator('[data-group="task-parallel-export"]').click();
 await page.locator('#agent-nav-search').fill('csv-ui');assert.equal(await page.locator('.agent-nav-row').count(),1);await page.locator('#agent-nav-search').fill('');
 await page.locator('#agent-nav-repo').selectOption('Canopod');assert.equal(await row('export-ui').count(),0);assert.equal(await page.locator('.agent-nav-row').count(),3);await page.locator('#agent-nav-repo').selectOption('all');
 await page.locator('#agent-nav-search').fill('unfindable');assert.match(await page.locator('.agent-nav-empty').innerText(),/No matching/);await page.locator('[data-action="clear-agent-search"]').click();
 // Explicit open moves focus to UI, so its question cannot accidentally steer API.
 await row('export-ui').click();await page.locator('.agent-peek [data-action="open-agent"][data-view="chat"]').click();assert.equal((await snapshot()).taskId,'export-ui');
 await page.locator('input[name="answer"]').first().check();await page.locator('[data-action="answer"]').click();assert.match(await page.locator('.focus-footer-status').innerText(),/Running/);
 await page.locator('#reply').fill('UI draft retained');
 await panel('Agents');await row('export-api').click();await page.locator('.agent-peek [data-view="terminal"]').click();assert.equal((await snapshot()).taskId,'export-api');assert.equal((await snapshot()).tabs[0].panes.find(p=>p.kind==='shell').input,'git status');
 // Palette keyboard navigation opens the existing agent session, including other repositories.
 await page.locator('.iterm-pane').last().locator('textarea').focus();await page.keyboard.press('Meta+Shift+p');await page.waitForSelector('#command-search');
 assert.equal((await snapshot()).tabs[0].panes.find(p=>p.kind==='shell').input,'git status');
 await page.locator('#command-search').fill('worktree-search');assert.ok(await page.locator('.palette-option').count()>=1);if(screenshotDir)await page.screenshot({path:screenshotDir+'/canopod-herdr-command-palette.png'});await page.keyboard.press('Enter');assert.equal((await snapshot()).taskId,'worktree-search');
 await choose('csv-ui');assert.equal((await snapshot()).taskId,'export-ui');await panel('Chat');assert.equal(await page.locator('#reply').inputValue(),'UI draft retained');
 await choose('csv-api');assert.equal((await snapshot()).taskId,'export-api');
 // Palette actions are concrete, and a canceled palette restores terminal focus.
 await choose('Split terminal side by side');assert.equal((await snapshot()).tabs[0].panes.length,3);
 await choose('Review session changes');assert.equal(await page.locator('.code-view').count(),1);
 await choose('Terminal only');assert.equal(await page.locator('.focus-dock:visible').count(),0);
 await page.locator('.iterm-pane').last().locator('textarea').focus();await page.keyboard.press('Meta+Shift+p');await page.locator('#command-search').fill('not-a-session');assert.equal(await page.locator('.palette-option').count(),0);await page.keyboard.press('Enter');assert.equal(await page.locator('#dialog').evaluate(e=>e.open),true);await page.keyboard.press('Escape');assert.equal(await page.locator('#dialog').evaluate(e=>e.open),false);assert.equal(await page.evaluate(()=>!!document.activeElement.closest('.xterm')),true);
 // Pending verification remains pending when instructions are queued.
 await choose('Verify the integrated export');assert.equal((await snapshot()).taskId,'export-tests');await panel('Chat');await page.locator('#reply').fill('Test quoted line breaks.');await page.keyboard.press('Enter');assert.match(await page.locator('#messages').innerText(),/Instruction saved/);assert.match(await page.locator('.focus-footer-status').innerText(),/Waiting/);
 // Palette panel actions retain dock focus when entering from the ordinary workspace.
 await page.getByRole('button',{name:'Exit focus mode',exact:true}).click();await page.locator('.iterm-pane').last().locator('textarea').focus();await page.keyboard.press('Meta+Shift+p');await page.locator('#command-search').fill('Show chat beside terminal');await page.locator('#command-search').evaluate(e=>e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})));assert.equal(await page.locator('#dialog').evaluate(e=>e.open),true);await page.keyboard.press('Enter');await page.waitForTimeout(120);assert.equal(await page.evaluate(()=>document.activeElement.id),'focus-dock-title');
 // Narrow viewport keeps peek usable, and collapsing it restores all terminal space.
 await page.setViewportSize({width:390,height:844});await panel('Agents');await row('export-ui').click();assert.equal(await page.locator('.agent-peek-actions').isVisible(),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 if(screenshotDir)await page.screenshot({path:screenshotDir+'/canopod-herdr-mobile.png'});
 await page.getByRole('button',{name:'Collapse side panel',exact:true}).click();assert.equal(await page.locator('.focus-dock:visible').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: priority/task navigation, filtering, read-only peek, terminal draft retention, scoped replies, cross-worktree palette, keyboard actions, waiting dependencies, and mobile layout.');
} finally {await browser.close();}
