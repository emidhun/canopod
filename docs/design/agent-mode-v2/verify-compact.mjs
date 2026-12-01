import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
const p=await browser.newPage({viewport:{width:1100,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
const snap=()=>p.evaluate(()=>CanopodTerminal.getSnapshot());
const summary=label=>p.locator(`summary[aria-label="${label}"]:visible`);
const appMenu=()=>summary('Open workspace menu').click();
const sessionMenu=()=>summary('Choose agent session').click();
const terminalMenu=()=>summary('Terminal actions').click();
const dir=process.env.CANOPOD_SCREENSHOTS;
const top=()=>p.locator('.iterm-pane:visible .xterm-screen').first().evaluate(e=>Math.round(e.getBoundingClientRect().top));
try{
 await p.goto(new URL('../canopod-agent-mode-v2.html#combined',import.meta.url).href);await p.waitForSelector('.compact-terminal');
 await p.waitForTimeout(100);assert.ok(await top()<=100);assert.equal(await p.locator('.combined-session-context,.combined-session-bar,.combined-task-progress').count(),0);
 await p.locator('.iterm-pane').last().locator('textarea').focus();await p.keyboard.type('echo keep-compact-input');await p.locator('#reply').fill('Keep my compact chat draft');
 await p.evaluate(()=>window.compactTerminal=document.querySelector('.iterm-surface'));
 // The session picker keeps existing terminals separate from observed run children.
 await sessionMenu();assert.equal(await p.locator('.compact-session-choice:visible').count(),6);assert.match(await p.locator('.compact-session-menu[open]').innerText(),/event|run activity/i);assert.equal(await p.locator('.compact-session-menu .combined-progress-step').count(),0);
 await p.locator('.compact-session-choice[data-session="export-ui"]').click();assert.equal((await snap()).taskId,'export-ui');
 await sessionMenu();await p.locator('.compact-session-choice[data-session="export-api"]').click();assert.equal((await snap()).tabs[0].panes.find(x=>x.kind==='shell').input,'echo keep-compact-input');assert.equal(await p.locator('#reply').inputValue(),'Keep my compact chat draft');
 // Opening a menu and Escape do not move terminal ownership or reset its input.
 await appMenu();for(const label of ['All tasks','New worktree','Add repository','Activity and notifications','Sync worktrees','Settings','Toggle color theme'])assert.equal(await p.getByRole('button',{name:label,exact:true}).isVisible(),true);
 await p.keyboard.press('Escape');assert.equal(await summary('Open workspace menu').evaluate(e=>e===document.activeElement),true);
 await appMenu();await p.getByRole('button',{name:'New worktree',exact:true}).click();assert.equal(await p.locator('#wm-new-form').count(),1);await p.getByRole('button',{name:'Close dialog',exact:true}).click();
 // Toolbar actions moved, rather than disappearing with the branch row.
 assert.equal(await p.locator('.iterm-toolbar:visible').count(),0);await terminalMenu();
 for(const name of ['Inspect app preview','Inspect changes','Split top and bottom (⇧⌘D)'])assert.equal(await p.getByRole('button',{name,exact:true}).isVisible(),true);
 await p.getByRole('button',{name:'Inspect app preview',exact:true}).click();assert.equal(await p.locator('.iterm-preview:visible').count(),1);assert.equal(await p.getByRole('tab',{name:'Web preview',exact:true}).getAttribute('aria-selected'),'true');
 await p.locator('.iterm-tab[data-tab-id]').first().click();assert.equal(await p.locator('#reply').inputValue(),'Keep my compact chat draft');
 await p.getByRole('button',{name:'Find in terminal (⌘F)',exact:true}).click();await p.getByRole('searchbox',{name:'Find in active terminal',exact:true}).fill('worktree');assert.match(await p.locator('.iterm-find-count').innerText(),/of/);await p.getByRole('button',{name:'Close terminal search',exact:true}).click();
 if(dir)await p.screenshot({path:dir+'/canopod-compact-workbench.png'});
 // Focus is one tab row; session/workspace access and panel reopening still work.
 await p.locator('#compact-layout').selectOption('terminal');assert.ok(await top()<=62);assert.equal(await p.locator('.combined-titlebar:visible').count(),0);assert.equal(await summary('Open workspace menu').count(),1);
 assert.equal(await p.evaluate(()=>window.compactTerminal===document.querySelector('.iterm-surface')),true);
 await p.getByRole('button',{name:'New terminal tab (⌘T)',exact:true}).click();assert.equal(await p.locator('.iterm-pane-header:visible').count(),0);assert.ok(await top()<=40);assert.equal(await summary('Choose agent session').count(),1);
 await p.getByRole('button',{name:'Split side-by-side (⌘D)',exact:true}).click();assert.equal(await p.locator('.iterm-pane-header:visible').count(),2);
 await p.locator('.iterm-tab[data-tab-id]').first().click();assert.equal((await snap()).tabs[0].panes.find(x=>x.kind==='shell').input,'echo keep-compact-input');
 if(dir)await p.screenshot({path:dir+'/canopod-compact-focus.png'});
 await p.getByRole('button',{name:'Toggle side panel',exact:true}).click();assert.equal(await p.locator('#reply').inputValue(),'Keep my compact chat draft');await p.getByRole('button',{name:'Toggle side panel',exact:true}).click();
 await p.getByRole('button',{name:'Exit terminal focus',exact:true}).click();await p.locator('#compact-layout').selectOption('workflow');assert.equal(await p.locator('#combined-flow .run-workflow').count(),1);assert.ok(await p.locator('#combined-flow .run-node').count()>=1);
 await sessionMenu();assert.equal(await p.getByRole('button',{name:'Manage this worktree',exact:true}).isVisible(),true);await p.keyboard.press('Escape');await p.locator('#compact-layout').selectOption('workbench');
 // Menus remain on-screen when the compact header is narrow.
 for(const width of [800,390]){
  await p.setViewportSize({width,height:844});await sessionMenu();await p.waitForTimeout(50);const box=await p.locator('.compact-session-menu[open] > .compact-menu-panel').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 }
 await p.setViewportSize({width:1100,height:900});
 // Worktree terminals use the same compact presentation, with all management views retained.
 await sessionMenu();await p.getByRole('button',{name:'Manage this worktree',exact:true}).click();await p.getByRole('tab',{name:'Terminal',exact:true}).click();assert.ok(await top()<=80);assert.equal(await p.locator('#compact-worktree-view option').count(),5);
 await summary('Worktree actions').click();for(const label of ['Open terminal','Start agent','Pop out terminal','Logs alongside','Task context','Open editor','Pull from origin','Commands','More worktree actions','All worktrees'])assert.equal(await p.getByRole('button',{name:label,exact:true}).isVisible(),true);
 await p.keyboard.press('Escape');if(dir)await p.screenshot({path:dir+'/canopod-compact-worktree.png'});
 await p.locator('#compact-worktree-view').selectOption('runtime');assert.equal(await p.locator('.wm-service').count(),2);
 assert.deepEqual(errors,[]);console.log('PASS compact chrome: <=100px output start, <=62px focus, all actions reachable, scoped session switching, preserved terminal/chat input, menu focus, single/split headers, workflow, narrow menus, and worktree terminal views.');
}finally{await browser.close();}
