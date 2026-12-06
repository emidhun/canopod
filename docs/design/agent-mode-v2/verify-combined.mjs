import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
const p=await browser.newPage({viewport:{width:1600,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
const snap=()=>p.evaluate(()=>CanopodTerminal.getSnapshot());
const layout=async name=>{
 if(!await p.locator('#compact-layout').isVisible())await p.getByRole('button',{name:'Exit terminal focus',exact:true}).click();
 await p.locator('#compact-layout').selectOption(name);
};
const workspaceAction=async name=>{
 if(!await p.getByRole('button',{name,exact:true}).first().isVisible())await p.locator('.compact-app-menu:visible > summary').click();
 await p.getByRole('button',{name,exact:true}).click();
};
const session=async id=>{
 await p.locator('.compact-titlebar .compact-session-menu > summary').click();
 await p.locator(`.compact-session-choice[data-session="${id}"]`).click();
};
const row=id=>p.locator(`.combined-navigator .agent-nav-row[data-agent="${id}"]`);
const dock=panel=>p.locator(`.combined-dock-tabs [data-panel="${panel}"]`).click();
const dir=process.env.CANOPOD_SCREENSHOTS;
try{
 await p.goto(new URL('../canopod-agent-mode-v2.html#combined',import.meta.url).href);await p.waitForSelector('.xterm');await p.waitForTimeout(180);
 assert.equal(await p.locator('.combined-navigator:visible').count(),1);assert.equal(await p.locator('.combined-dock:visible').count(),1);assert.equal(await p.locator('#reply').count(),1);assert.equal(await p.locator('#agent-nav-search').count(),1);
 assert.equal((await snap()).taskId,'export-api');if(dir)await p.screenshot({path:dir+'/canopod-combined-workbench.png'});
 await p.locator('.iterm-pane').last().locator('textarea').focus();await p.keyboard.type('echo keep-my-workbench');await p.keyboard.press('Enter');await p.keyboard.type('git status');
 await p.locator('#reply').fill('API chat draft');
 await p.evaluate(()=>window.originalTerminal=document.querySelector('.iterm-surface'));
 // Peek on the right retains the navigation, terminal, and prior chat draft.
 await row('export-ui').click();assert.equal((await snap()).taskId,'export-api');assert.match(await p.locator('#focus-dock-title').innerText(),/Peeking.*UI/);assert.equal(await p.locator('.combined-navigator:visible').count(),1);assert.equal(await p.evaluate(()=>window.originalTerminal===document.querySelector('.iterm-surface')),true);
 if(dir)await p.screenshot({path:dir+'/canopod-combined-peek.png'});
 await p.locator('[data-action="close-agent-peek"]').click();assert.equal(await p.locator('#reply').inputValue(),'API chat draft');
 // Layouts change visibility around the same mounted terminal.
 await layout('terminal');assert.equal(await p.locator('.combined-navigator:visible').count(),0);assert.equal(await p.locator('.combined-dock:visible').count(),0);assert.equal(await p.evaluate(()=>window.originalTerminal===document.querySelector('.iterm-surface')),true);assert.equal((await snap()).tabs[0].panes.find(x=>x.kind==='shell').input,'git status');
 if(dir)await p.screenshot({path:dir+'/canopod-combined-terminal.png'});
 await p.keyboard.press('Meta+Enter');assert.equal(await p.locator('.combined-workspace.layout-workbench').count(),1);assert.equal(await p.locator('#reply').inputValue(),'API chat draft');
 // Resize must change actual geometry, not just the state/ARIA value.
 const oldWidth=(await p.locator('.combined-dock').boundingBox()).width;
 await p.getByRole('separator',{name:'Resize side panel',exact:true}).focus();await p.keyboard.press('ArrowLeft');const newWidth=(await p.locator('.combined-dock').boundingBox()).width;assert.ok(newWidth>=oldWidth+18);
 // Workflow observes the selected run without replacing its terminal session.
 await layout('workflow');assert.equal(await p.locator('#combined-flow .run-workflow').count(),1);assert.ok(await p.locator('#combined-flow .run-node').count()>=1);assert.equal(await p.locator('#terminal-host:visible').count(),0);assert.equal(await p.locator('.combined-dock[data-panel="workflow"]').count(),1);assert.equal(await p.evaluate(()=>window.originalTerminal===document.querySelector('.iterm-surface')),true);
 const count=(await snap()).tabs[0].panes.length;await p.locator('#compact-layout').focus();await p.keyboard.press('Meta+d');assert.equal((await snap()).tabs[0].panes.length,count);
 if(dir)await p.screenshot({path:dir+'/canopod-combined-workflow.png'});
 await p.locator('#combined-flow .run-node').last().click();assert.equal((await snap()).taskId,'export-api');assert.equal(await p.evaluate(()=>window.originalTerminal===document.querySelector('.iterm-surface')),true);
 await layout('workbench');await session('export-ui');assert.match(await p.locator('.compact-titlebar .compact-session-menu > summary strong').innerText(),/UI/);if(!await p.locator('#reply').isVisible())await dock('chat');assert.equal((await snap()).taskId,'export-ui');await p.locator('[name="answer"]').first().check();await p.locator('[data-action="answer"]').click();assert.equal(await p.locator('.compact-titlebar .compact-session-menu > summary .session-tab-dot.running').count(),1);
 // Edits and handoffs remain scoped to the selected session.
 await dock('changes');assert.equal(await p.locator('.code-view').count(),1);await p.getByRole('tab',{name:'Files',exact:true}).click();await p.locator('.file-button').click();assert.equal(await p.locator('.combined-workspace').count(),1);
 await p.locator('.compact-titlebar .focus-agent-button').click();await p.locator('#handoff-provider').selectOption('Codex');await p.locator('#handoff-model').fill('Demo fast model');await p.getByRole('button',{name:'Continue with this agent',exact:true}).click();assert.equal((await snap()).provider,'Codex');
 await session('export-api');assert.equal((await snap()).model,'Default');await dock('chat');assert.equal(await p.locator('#reply').inputValue(),'API chat draft');
 // Closed panels restore as closed; workflow visits do not overwrite workbench preferences.
 await p.getByRole('button',{name:'Collapse side panel',exact:true}).click();await layout('workflow');await layout('terminal');await layout('workbench');assert.equal(await p.locator('.combined-dock:visible').count(),0);
 await p.locator('.combined-context-rail [data-panel="chat"]').click();await p.locator('#reply').fill('API draft after restore');
 // Active presets do not reset panels; global attention clears stale navigation filters.
 await dock('changes');await layout('workbench');assert.equal(await p.locator('.combined-dock[data-panel="changes"]').count(),1);
 await p.locator('#agent-nav-search').fill('no-agent-matches');await p.locator('#agent-nav-repo').selectOption('Canopod');await p.getByRole('button',{name:'Show agents needing input',exact:true}).click();
 assert.equal(await p.locator('#agent-nav-search').inputValue(),'');assert.equal(await p.locator('#agent-nav-repo').inputValue(),'all');assert.equal(await p.locator('.agent-group.needs-input .agent-nav-row').count(),2);
 const beforeNavigationShortcut=(await snap()).tabs[0].panes.length;await row('export-api').focus();await p.keyboard.press('Meta+w');assert.equal((await snap()).tabs[0].panes.length,beforeNavigationShortcut);
 await p.locator('.combined-navigator [data-mode="task"]').click();
 // All-tasks navigation remembers the worker; question shortcuts stay in this workbench.
 await workspaceAction('All tasks');await p.locator('.task-title[data-id="parallel-export"]').click();assert.equal((await snap()).taskId,'export-api');
 await workspaceAction('All tasks');await p.locator('[data-action="open-question"][data-id="export-scope"]').click();assert.equal(await p.locator('.combined-workspace').count(),1);assert.equal(await p.locator('.question-card').count(),1);assert.equal((await snap()).taskId,'export-scope');
 // Session peek/open can cross tasks; native command palette still resolves the destination.
 await p.getByRole('button',{name:'Find agent or command',exact:true}).click();await p.locator('#command-search').fill('worktree-search');await p.keyboard.press('Enter');assert.equal((await snap()).taskId,'worktree-search');assert.equal(await p.locator('.combined-workspace').count(),1);
 await layout('workflow');assert.equal(await p.locator('#combined-flow .run-workflow').count(),1);assert.equal(await p.locator('.flow-node').count(),0);await layout('workbench');
 // Intermediate widths overlay navigation instead of shrinking the terminal excessively.
 await p.setViewportSize({width:1100,height:900});await p.locator('.combined-navigator').waitFor({state:'hidden'});assert.equal(await p.locator('.combined-navigator:visible').count(),0);await p.getByRole('button',{name:'Toggle agents navigation',exact:true}).click();assert.equal(await p.locator('.combined-navigator:visible').count(),1);
 await p.locator('[data-group="task-parallel-export"]').click(); // group may have been expanded initially, restore below if needed
 if(!await row('export-api').isVisible())await p.locator('[data-group="task-parallel-export"]').click();
 await row('export-api').click();assert.equal(await p.locator('.combined-navigator:visible').count(),0);assert.match(await p.locator('#focus-dock-title').innerText(),/Peeking.*API/);await p.locator('.agent-peek [data-view="terminal"]').click();assert.equal((await snap()).taskId,'export-api');
 // Mobile and light variants are usable and stay within the viewport.
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await p.getByRole('button',{name:'Toggle agents navigation',exact:true}).click();assert.equal(await p.locator('#agent-nav-search').isVisible(),true);if(dir)await p.screenshot({path:dir+'/canopod-combined-mobile.png'});
 await p.getByRole('button',{name:'Hide agents navigation',exact:true}).click();await p.setViewportSize({width:1600,height:1000});await workspaceAction('Toggle color theme');if(dir)await p.screenshot({path:dir+'/canopod-combined-light.png'});
 assert.deepEqual(errors,[]);console.log('PASS combined layout: simultaneous navigation/chat, non-disruptive peeks, stable terminal DOM and drafts, real dock resizing, workflow selection, scoped handoff, preference restore, cross-task palette, responsive overlays.');
}finally{await browser.close();}
