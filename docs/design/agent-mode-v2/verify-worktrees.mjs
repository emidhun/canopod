import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
const p=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
p.on('pageerror',e=>errors.push(e.message));
const snap=()=>p.evaluate(()=>CanopodTerminal.getSnapshot());
const action=(name)=>p.locator(`[data-action="${name}"]`);
const mode=async name=>{
 const target=p.locator('.workspace-mode-switch').getByRole('button',{name,exact:true});
 if(!await target.first().isVisible())await p.locator('.compact-app-menu:visible > summary').click();
 await target.click();
};
const workspaceAction=async name=>{
 if(!await p.getByRole('button',{name,exact:true}).first().isVisible())await p.locator('.compact-app-menu:visible > summary').click();
 await p.getByRole('button',{name,exact:true}).click();
};
const sessionAction=async name=>{
 if(!await p.getByRole('button',{name,exact:true}).first().isVisible())await p.locator('.compact-titlebar .compact-session-menu > summary').click();
 await p.getByRole('button',{name,exact:true}).click();
};
const close=()=>p.getByRole('button',{name:'Close dialog',exact:true}).click();
const dir=process.env.CANOPOD_SCREENSHOTS;
try{
 await p.goto(new URL('../canopod-agent-mode-v2.html',import.meta.url).href);
 await p.waitForSelector('.management-workspace');
 assert.equal(await p.locator('.wm-table tbody tr').count(),7);
 assert.equal(await p.locator('.workspace-mode-switch [data-action="worktrees"]').getAttribute('aria-current'),'page');
 if(dir)await p.screenshot({path:dir+'/canopod-worktrees-overview.png'});
 // Existing configuration sections remain globally reachable.
 await p.getByRole('button',{name:'Settings',exact:true}).first().click();
 assert.equal(await p.locator('.wm-settings-link').count(),13);
 await p.locator('.wm-settings-link[data-page="Services"]').click();assert.match(await p.locator('#dialog').innerText(),/Services/);await close();
 // Worktree service controls and retained, searchable logs do not require an agent task.
 await p.locator('.wm-branch[data-wm-id="tj-export"]').click();
 // Repository menus keep their own settings scope even when another worktree is selected.
 await p.locator('[data-action="wm-repo-menu"][data-repo="Canopod"]').click();await p.locator('#dialog [data-action="wm-config"]').click();assert.equal(await p.locator('#wm-settings-repo').inputValue(),'Canopod');
 await p.locator('.wm-settings-link[data-page="Services"]').click();await p.locator('#wm-settings-form [name="command"]').fill('pnpm dev:canopod');await action('wm-settings-save').click();
 await p.locator('[data-action="wm-repo-menu"][data-repo="ToolJet"]').click();await p.locator('#dialog [data-action="wm-config"]').click();await p.locator('.wm-settings-link[data-page="Services"]').click();assert.equal(await p.locator('#wm-settings-form [name="command"]').inputValue(),'npm run dev');await close();
 assert.equal(await p.getByRole('tab',{name:'Runtime',exact:true}).getAttribute('aria-selected'),'true');
 await p.locator('[data-action="wm-service-toggle"][data-service="frontend"]').click();assert.match(await p.locator('.wm-service').first().innerText(),/Stopped/);
 await p.locator('[data-action="wm-service-toggle"][data-service="frontend"]').click();assert.match(await p.locator('.wm-service').first().innerText(),/Running/);
 await p.locator('#wm-log-query').fill('Health check');assert.match(await p.locator('.wm-log-output').innerText(),/Health check/);await p.locator('#wm-log-query').fill('');
 if(dir)await p.screenshot({path:dir+'/canopod-worktrees-runtime.png'});
 // A shell is usable independently; explicit profile launch adds its own terminal.
 await p.getByRole('tab',{name:'Terminal',exact:true}).click();await p.waitForSelector('.xterm');
 assert.equal((await snap()).tabs.length,1);assert.equal((await snap()).tabs[0].panes[0].kind,'shell');
 await p.locator('.xterm textarea').focus();await p.keyboard.type('echo retained-worktree-command');
 await sessionAction('Start agent');await p.locator('#wm-agent-form select').selectOption('Claude Code');await p.locator('[form="wm-agent-form"]').click();
 assert.equal((await snap()).tabs.length,2);assert.equal((await snap()).tabs[1].panes[0].kind,'agent');assert.equal((await snap()).tabs[0].panes[0].input,'echo retained-worktree-command');
 await p.locator('.iterm-pane:visible textarea').focus();await p.keyboard.press('Meta+1');assert.equal(await p.getByRole('tab',{name:'Runtime',exact:true}).getAttribute('aria-selected'),'true');await p.keyboard.press('Meta+2');assert.equal(await p.locator('#compact-worktree-view').inputValue(),'terminal');
 // Mode changes preserve both the worktree terminal and the agent conversation.
 await mode('Agent mode');await p.waitForSelector('.combined-workspace');
 await p.locator('#reply').fill('Keep this agent draft while managing services');const agentId=(await snap()).taskId;
 await mode('Worktrees');assert.equal((await snap()).taskId,'wm-tj-export');assert.equal((await snap()).tabs[0].panes[0].input,'echo retained-worktree-command');
 await mode('Agent mode');assert.equal((await snap()).taskId,agentId);assert.equal(await p.locator('#reply').inputValue(),'Keep this agent draft while managing services');
 // Agent sessions have a direct route to their corresponding worktree.
 await sessionAction('Manage this worktree');assert.match(await p.locator('.wm-detail-title h1').innerText(),/feat\/csv-api/);
 await mode('Agent mode');assert.equal(await p.locator('#reply').inputValue(),'Keep this agent draft while managing services');
 if(dir)await p.screenshot({path:dir+'/canopod-agent-with-worktrees.png'});
 // Global activity keeps service and setup failures visible from Agent mode.
 await workspaceAction('Activity and notifications');assert.match(await p.locator('#dialog').innerText(),/Service stopped unexpectedly/);
 await p.locator('[data-action="wm-activity-open"][data-wm-id="tj-cache"]').click();assert.equal(await p.locator('.management-workspace').count(),1);assert.match(await p.locator('.wm-detail-title h1').innerText(),/fix\/query-cache/);
 // Native worktree creation remains independent of new Agent-mode tasks.
 await p.keyboard.press('Meta+n');assert.equal(await p.locator('#wm-new-form').count(),1);await p.locator('#wm-new-mode').selectOption('existing');assert.equal(await p.locator('#wm-new-form option:disabled').count()>0,true);if(dir)await p.screenshot({path:dir+'/canopod-worktrees-create.png'});await close();
 await action('wm-overview').first().click();await p.getByRole('checkbox',{name:'Select feat/csv-export',exact:true}).check();await action('wm-bulk-remove').click();assert.match(await p.locator('#dialog').innerText(),/changed files/);assert.equal(await p.locator('#wm-remove-form [name="database"]').isChecked(),true);assert.equal(await p.locator('#wm-remove-form [name="branch"]').isChecked(),false);await close();
 // Both app views remain accessible in narrow windows and global Cmd+K is available.
 for(const width of [800,390]){
  await p.setViewportSize({width,height:900});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  for(const label of ['Worktrees','Agent mode'])assert.equal(await p.locator('.workspace-mode-switch').getByRole('button',{name:label,exact:true}).isVisible(),true);
 }
 if(dir)await p.screenshot({path:dir+'/canopod-worktrees-mobile.png'});
 await mode('Agent mode');assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await p.keyboard.press('Meta+k');await p.locator('#command-search').fill('fix/query-cache');assert.ok(await p.locator('.palette-option').count()>0);await p.keyboard.press('Escape');
 assert.deepEqual(errors,[]);
 console.log('PASS: Worktrees default, retained configuration categories, services/logs, independent shells and agent profiles, mode persistence, contextual navigation, global service attention, creation/removal controls, responsive navigation, and global search.');
}finally{await browser.close();}
