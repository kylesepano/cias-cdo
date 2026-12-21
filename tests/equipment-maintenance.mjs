import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {chromium} from 'playwright-core'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Local app required')
const suffix=randomBytes(5).toString('hex'),password='MaintenanceQA'+suffix
const users=[],items=[],categories=[]
let browser
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
const denied=async q=>assert.ok((await q).error,'Request should be rejected')
async function person(name,capabilities=[]) {
  const email=`qamaint${name}${suffix}@identity.cias.invalid`
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qamaint'+name+suffix,full_name:'Maintenance QA '+name,capabilities,must_change_password:false}))
  const api=client();const{session}=await ok(api.auth.signInWithPassword({email,password}));return{id:user.id,api,session}
}
try{
  const editor=await person('editor',['directory:edit']),reader=await person('reader')
  const category=await ok(editor.api.rpc('save_inventory_category',{label:'Maintenance QA '+suffix,track_equipment:true}));categories.push(category)
  const name='QA printer '+suffix,serial='SERIAL-'+suffix
  const target=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category,label:name,item_unit:'unit',amount:1,expected_updated_at:null,item_description:'Maintenance test',item_remarks:'',serial,assignee:reader.id,threshold:null}));items.push(target)
  const unit=await ok(editor.api.from('inventory_equipment').select('*').eq('item_id',target).single())
  const read=async()=>ok(editor.api.from('inventory_equipment').select('*').eq('id',unit.id).single())
  const history=async()=>ok(editor.api.from('inventory_equipment_history').select('*').eq('equipment_id',unit.id).order('created_at'))
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const args=async(kind='inspection',condition='for_repair',notes='Paper feed defect')=>({target:unit.id,entry_type:kind,equipment_condition:condition,effective_date:today,next_due:today,entry_notes:notes,expected_updated_at:(await read()).updated_at})
  assert.equal(unit.condition,'working');assert.equal((await history())[0].event_type,'registered')
  await denied(reader.api.rpc('record_equipment_maintenance',await args()))
  await denied(client().rpc('record_equipment_maintenance',await args()))
  await denied(editor.api.from('inventory_equipment_history').insert({equipment_id:unit.id}))
  const yesterday=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10)
  await ok(editor.api.rpc('record_equipment_maintenance',{...await args(),effective_date:yesterday,next_due:yesterday}))
  await ok(editor.api.rpc('record_equipment_maintenance',{...await args(),next_due:yesterday}))
  assert.equal((await read()).condition,'for_repair');assert.equal((await read()).last_maintained_on,null);assert.equal((await read()).next_maintenance_on,yesterday)
  assert.equal((await history()).at(-1).actor_name,'Maintenance QA editor')
  const count=(await history()).length
  for(const changes of[{entry_notes:''},{equipment_condition:'returned'},{entry_type:'unknown'},{effective_date:'2999-01-01'},{next_due:'2000-01-01'}])await denied(editor.api.rpc('record_equipment_maintenance',{...await args(),...changes}))
  assert.equal((await history()).length,count)
  const same=await args('maintenance','working','Rollers cleaned')
  const concurrent=await Promise.all([editor.api.rpc('record_equipment_maintenance',same),editor.api.rpc('record_equipment_maintenance',same)])
  assert.equal(concurrent.filter(r=>!r.error).length,1);assert.equal((await history()).length,count+1)
  assert.equal((await read()).condition,'working');assert.equal((await read()).last_maintained_on,today)
  await denied(editor.api.rpc('record_equipment_maintenance',{...await args(),effective_date:'2000-01-01',next_due:null}))
  await ok(editor.api.rpc('save_inventory_equipment',{target:unit.id,item:target,serial,assignee:null,expected_updated_at:(await read()).updated_at}))
  assert.equal((await read()).condition,'working');assert.equal((await history()).length,count+1)
  await editor.api.from('inventory_equipment').update({condition:'for_repair'}).eq('id',unit.id)
  assert.equal((await read()).condition,'working')
  const first=(await history())[0];await editor.api.from('inventory_equipment_history').update({notes:'tampered'}).eq('id',first.id)
  await editor.api.from('inventory_equipment_history').delete().eq('id',first.id)
  assert.equal((await history())[0].notes,'Equipment registered.')
  assert.equal((await ok(client().from('inventory_equipment_history').select('*'))).length,0)
  assert.equal((await ok(reader.api.from('inventory_equipment_history').select('*').eq('equipment_id',unit.id))).length,count+1)
  console.log('PASS API: registration history, inspections, maintenance, permission/date/notes validation, atomic failures, concurrent saves, assignment preservation and immutable history.')
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL||'msedge'})
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},{key:editor.api.auth.storageKey,value:JSON.stringify(editor.session)})
  await page.goto(app.href+'inventory')
  const due=page.getByRole('heading',{name:'Equipment maintenance',exact:true}).locator('xpath=ancestor::section')
  await due.getByText(name,{exact:true}).waitFor()
  await page.getByRole('searchbox',{name:'Search supplies'}).fill(name)
  const table=page.getByRole('region',{name:'Inventory items',exact:true})
  await table.getByRole('button',{name:'Assign',exact:true}).click()
  await page.getByRole('button',{name:'Maintenance & history',exact:true}).click()
  await page.getByRole('button',{name:'Record inspection',exact:true}).click()
  await page.getByLabel('Equipment condition',{exact:true}).selectOption('for_repair')
  await page.getByLabel('Equipment entry notes',{exact:true}).fill('UI fault inspection')
  await page.getByRole('button',{name:'Save entry',exact:true}).click();await page.getByText('UI fault inspection',{exact:true}).waitFor()
  assert.equal((await read()).condition,'for_repair')
  await page.getByRole('button',{name:'Close',exact:true}).click()
  await page.getByLabel('Inventory status',{exact:true}).selectOption('repair');await table.getByText('For repair',{exact:true}).waitFor()
  await page.getByLabel('Inventory status',{exact:true}).selectOption('available');await page.getByText('No items match your filters',{exact:true}).waitFor()
  await page.getByLabel('Inventory status',{exact:true}).selectOption('all');await table.getByRole('button',{name:'Assign',exact:true}).click()
  await page.getByRole('button',{name:'Maintenance & history',exact:true}).click();await page.getByRole('button',{name:'Record maintenance',exact:true}).click()
  await page.getByLabel('Equipment condition',{exact:true}).selectOption('working');await page.getByLabel('Next maintenance date',{exact:true}).fill('')
  await page.getByLabel('Equipment entry notes',{exact:true}).fill('UI rollers replaced')
  await page.getByRole('button',{name:'Save entry',exact:true}).click();await page.getByText('UI rollers replaced',{exact:true}).waitFor()
  assert.equal((await read()).last_maintained_on,today);assert.equal((await read()).next_maintenance_on,null)
  await page.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await due.getByText(name,{exact:true}).count(),0)
  await page.reload();await page.getByRole('searchbox',{name:'Search supplies'}).fill(name);await page.getByRole('region',{name:'Inventory items',exact:true}).getByRole('button',{name:'Assign',exact:true}).click()
  await page.getByRole('button',{name:'Maintenance & history',exact:true}).click();await page.getByText('UI rollers replaced',{exact:true}).waitFor()
  // Grow real history to verify pagination, then reload the detail view.
  for(let i=0;i<7;i++)await ok(editor.api.rpc('record_equipment_maintenance',await args('inspection','working','Count check '+i)))
  await page.reload();await page.getByRole('searchbox',{name:'Search supplies'}).fill(name);await page.getByRole('region',{name:'Inventory items',exact:true}).getByRole('button',{name:'Assign',exact:true}).click();await page.getByRole('button',{name:'Maintenance & history',exact:true}).click()
  await page.getByRole('button',{name:'Next',exact:true}).click();assert.equal(await page.locator('.equipment-history > li').count(),(await history()).length-10)
  for(const width of[1440,390]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.ok(await page.getByRole('dialog').evaluate(el=>el.getBoundingClientRect().right<=innerWidth))}
  await page.getByRole('button',{name:'Close',exact:true}).click();await page.getByRole('button',{name:'Dark mode',exact:true}).click();await page.screenshot({path:process.env.TEMP+'/cias-equipment-maintenance.png',fullPage:true})
  // Reader can inspect the same history without management buttons.
  const viewer=await browser.newPage();await viewer.addInitScript(({key,value})=>localStorage.setItem(key,value),{key:reader.api.auth.storageKey,value:JSON.stringify(reader.session)})
  await viewer.goto(app.href+'inventory');await viewer.getByRole('searchbox',{name:'Search supplies'}).fill(name);await viewer.getByRole('region',{name:'Inventory items',exact:true}).getByRole('button',{name:'View equipment',exact:true}).click();await viewer.getByRole('button',{name:'Maintenance & history',exact:true}).click();await viewer.getByText('Count check 6',{exact:true}).waitFor();assert.equal(await viewer.getByRole('button',{name:'Record maintenance',exact:true}).count(),0)
  await viewer.close()
  await page.setViewportSize({width:1440,height:1000});await page.getByRole('region',{name:'Inventory items',exact:true}).getByRole('button',{name:'Assign',exact:true}).click()
  await page.getByRole('button',{name:'Return',exact:true}).click();await page.getByRole('dialog',{name:'Return equipment?',exact:true}).getByRole('button',{name:'Return equipment',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.ok((await read()).returned_at);assert.equal((await history()).at(-1).event_type,'returned')
  await denied(editor.api.rpc('record_equipment_maintenance',await args()))
  await page.getByRole('button',{name:'Equipment archive',exact:true}).click();await page.getByRole('button',{name:'View history',exact:true}).click();await page.getByRole('heading',{name:'Condition & maintenance history',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Record inspection',exact:true}).count(),0)
  console.log('PASS browser: due queue, condition filters, inspection/completed-maintenance forms, schedule clearing, refresh persistence, history pagination, read-only staff, return/archive history, responsive layouts and dark mode.')
}finally{
  await browser?.close()
  if(items.length){await service.from('inventory_equipment_history').delete().in('item_id',items);await service.from('inventory_equipment').delete().in('item_id',items);await service.from('inventory_items').delete().in('id',items)}
  if(categories.length)await service.from('inventory_categories').delete().in('id',categories)
  for(const id of users.reverse())await service.auth.admin.deleteUser(id)
}
