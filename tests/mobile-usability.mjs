import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {chromium} from 'playwright-core'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Mobile QA requires a local app.')
const suffix=randomBytes(5).toString('hex'),password='MobileQA'+suffix
const users=[],items=[],categories=[]
let browser,project
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
const capabilities=['calendar:manage','notices:manage','directory:edit','reports:view','task:create','task:review','engagement:create','leave:approve']
try{
  const email='qamobile'+suffix+'@identity.cias.invalid'
  const{user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qamobile'+suffix,full_name:'Mobile usability QA',capabilities,must_change_password:false}))
  const api=client(),{session}=await ok(api.auth.signInWithPassword({email,password}))
  const title='Mobile project '+suffix+' — '+('Documentation and office coordination ').repeat(3)
  project=await ok(api.rpc('create_project',{data:{title,lead_id:user.id},members:[user.id]}))
  await ok(api.rpc('create_project_activity',{data:{title:'Mobile activity '+suffix+' '+('LongActivityTitle').repeat(5),engagement_id:project,reviewer_id:null},assignees:[user.id]}))
  const category=await ok(api.rpc('save_inventory_category',{label:'Mobile supplies '+suffix,track_equipment:false}));categories.push(category)
  const item=await ok(api.rpc('save_inventory_item_with_reorder',{target:null,category,label:'Mobile supply '+suffix+' '+('UnbrokenSupplyName').repeat(5),item_unit:'bottle',amount:5,expected_updated_at:null,item_description:'Long notes '+('Office supply description ').repeat(20),item_remarks:'Mobile verification',serial:null,assignee:null,threshold:2}));items.push(item)
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL||'msedge'})
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value);localStorage.setItem('cias.display-theme','light')},{key:api.auth.storageKey,value:JSON.stringify(session)})
  async function fits(){const width=page.viewportSize().width;assert.ok(await page.evaluate(width=>document.documentElement.scrollWidth<=width+1,width),'Body exceeds physical viewport at '+page.url())}
  async function open(path,name){await page.goto(app.origin+path);await page.getByRole('heading',{name,exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('main.content .loading'));await fits()}
  const routes=[['/dashboard',/^Good /],['/','Calendar'],['/tasks','My tasks'],['/projects','Projects'],['/engagements','Audit engagements'],['/messages','Messages'],['/announcements','Announcements'],['/leave','Leave'],['/employees','Employees'],['/reports','Reports'],['/inventory','Office Inventory'],['/profile','My profile'],['/settings','Settings'],['/events','Events'],['/notifications','Notifications']]
  for(const width of[320,390]){
    await page.setViewportSize({width,height:844})
    for(const [path,name]of routes)await open(path,name)
    console.log('PASS module layout checks at '+width+'px')
    for(const name of ['Open navigation','Dark mode'])assert.ok(await page.getByRole('button',{name,exact:true}).evaluate(el=>el.getBoundingClientRect().height>=44),'Touch target '+name)
  }
  await open('/projects','Projects')
  await page.getByRole('button',{name:'New project',exact:true}).click()
  let dialog=page.getByRole('dialog',{name:'New project',exact:true});await dialog.waitFor()
  const titleInput=dialog.getByLabel('Project title',{exact:true});assert.ok(await titleInput.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16))
  await dialog.locator('.dialog-inner').evaluate(el=>{el.scrollTop=el.scrollHeight})
  const close=dialog.getByRole('button',{name:'Close',exact:true})
  assert.ok(await close.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.height>=44}),'Dialog close must remain reachable after scrolling')
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Dialog must not horizontally overflow')
  await page.screenshot({path:process.env.TEMP+'/cias-mobile-dialog.png'})
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0)
  assert.equal(await page.getByRole('button',{name:'New project',exact:true}).evaluate(el=>document.activeElement===el),true,'Dialog restores opener focus')
  // Shared forms keep fields and close controls reachable at a short viewport height.
  for(const [path,name,button]of [['/tasks','My tasks','New task'],['/engagements','Audit engagements','New engagement'],['/leave','Leave','Request leave'],['/announcements','Announcements','Post notice'],['/messages','Messages','New conversation'],['/','Calendar','New event'],['/inventory','Office Inventory','Add category']]){
    console.log('Checking phone form: '+button)
    await open(path,name);await page.getByRole('button',{name:button,exact:true}).click();dialog=page.getByRole('dialog');await dialog.waitFor()
    await page.setViewportSize({width:390,height:460});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await dialog.locator('.dialog-inner').evaluate(el=>{el.scrollTop=el.scrollHeight});assert.ok(await dialog.getByRole('button',{name:'Close',exact:true}).evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}),'Close on short viewport '+button)
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'No form overflow '+button)
    const exit=dialog.getByRole('button',{name:'Close',exact:true});
    await exit.tap();await page.setViewportSize({width:390,height:844})
  }
  await open('/inventory','Office Inventory')
  const table=page.getByRole('region',{name:'Inventory items',exact:true});await table.waitFor()
  assert.ok(await table.evaluate(el=>el.scrollWidth>el.clientWidth),'Wide inventory stays within horizontal scroll region')
  assert.equal(await table.evaluate(el=>getComputedStyle(el,'::before').content.includes('Swipe sideways')),true)
  await table.evaluate(el=>{el.scrollLeft=el.scrollWidth});assert.ok(await table.evaluate(el=>el.scrollLeft>0));await fits()
  assert.ok(await table.getByRole('button',{name:/Receive stock:/}).evaluate(el=>el.getBoundingClientRect().height>=44))
  // Exercise a real save through the phone form, then read back persistence.
  await page.getByRole('button',{name:'Add category',exact:true}).click();dialog=page.getByRole('dialog',{name:'Add category',exact:true})
  await dialog.getByLabel('Category name',{exact:true}).fill('Created on phone '+suffix);await dialog.getByRole('button',{name:'Save category',exact:true}).tap();await dialog.waitFor({state:'hidden'})
  const created=await ok(service.from('inventory_categories').select('id').eq('name','Created on phone '+suffix).single());categories.push(created.id)
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));assert.ok(await page.locator('.topbar').evaluate(el=>Math.abs(el.getBoundingClientRect().top)<1),'Mobile navigation bar stays at top')
  await page.getByRole('button',{name:'Open navigation',exact:true}).tap();const drawer=page.getByRole('dialog',{name:'Workspace navigation',exact:true});await drawer.waitFor();await drawer.evaluate(el=>{el.scrollTop=el.scrollHeight})
  assert.ok(await drawer.getByRole('button',{name:'Close navigation',exact:true}).evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}),'Drawer close remains visible')
  await drawer.getByRole('link',{name:'Projects',exact:true}).click();await page.getByRole('heading',{name:'Projects',exact:true}).waitFor();await drawer.waitFor({state:'hidden'});await fits()
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();await page.getByRole('button',{name:'New project',exact:true}).click();dialog=page.getByRole('dialog');await dialog.locator('.dialog-inner').evaluate(el=>{el.scrollTop=el.scrollHeight});await page.screenshot({path:process.env.TEMP+'/cias-mobile-dialog-dark.png'});await dialog.getByRole('button',{name:'Close',exact:true}).click()
  await page.setViewportSize({width:1440,height:1000});await open('/projects','Projects');await page.getByRole('button',{name:'New project',exact:true}).click();dialog=page.getByRole('dialog');assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().width<=610));await dialog.getByRole('button',{name:'Close',exact:true}).click()
  console.log('PASS mobile usability: 15 populated/empty module routes at 320/390, 44px controls, 16px form text, long/short dialogs and focus restore, phone save persistence, sticky menu/drawer close, table swiping, dark mode and desktop dialog sizing.')
}finally{
  await browser?.close()
  if(items.length){await service.from('inventory_movements').delete().in('item_id',items);await service.from('inventory_items').delete().in('id',items)}
  if(categories.length)await service.from('inventory_categories').delete().in('id',categories)
  if(project){const tasks=await ok(service.from('tasks').select('id').eq('engagement_id',project));if(tasks.length){const ids=tasks.map(t=>t.id);await service.from('notifications').delete().in('recipient_id',users);await service.from('task_assignees').delete().in('task_id',ids);await service.from('task_activity').delete().in('task_id',ids);await service.from('tasks').delete().in('id',ids)}await service.from('audit_engagement_members').delete().eq('engagement_id',project);await service.from('audit_engagements').delete().eq('id',project)}
  if(users.length){await ok(service.from('notifications').delete().in('recipient_id',users));await ok(service.from('activity_logs').delete().in('actor_id',users))}
  for(const id of users.reverse())await ok(service.auth.admin.deleteUser(id))
}
