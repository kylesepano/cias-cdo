import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {chromium} from 'playwright-core'
import Papa from 'papaparse'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Local app required')
const suffix=randomBytes(5).toString('hex'),password='ReportQA'+suffix
const users=[],items=[],categories=[]
let browser
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
async function person(name,capabilities=[]) {
  const email=`qareport${name}${suffix}@identity.cias.invalid`
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qareport'+name+suffix,full_name:'Report QA '+name,capabilities,must_change_password:false}))
  const api=client();const{session}=await ok(api.auth.signInWithPassword({email,password}));return{id:user.id,api,session}
}
try{
  const editor=await person('editor',['directory:edit']),reader=await person('reader')
  const makeCategory=async label=>{const id=await ok(editor.api.rpc('save_inventory_category',{label:label+suffix,track_equipment:true}));categories.push(id);return id}
  const category=await makeCategory('Reports A '),other=await makeCategory('Reports B ')
  const makeItem=async(category,name)=>{const id=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category,label:name,item_unit:'unit',amount:1,expected_updated_at:null,item_description:'Equipment report fixture',item_remarks:'=SUM(1,2)',serial:'REG-'+name,assignee:null,threshold:null}));items.push(id);return id}
  const name='Report printer '+suffix,target=await makeItem(category,name)
  for(let i=1;i<12;i++)await ok(editor.api.rpc('save_inventory_equipment',{target:null,item:target,serial:'REG-'+i+'-'+suffix,assignee:i===1?reader.id:null,expected_updated_at:null}))
  const units=await ok(editor.api.from('inventory_equipment').select('*').eq('item_id',target).order('id'))
  const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const shifted=days=>new Date(Date.parse(localDate+'T00:00:00Z')+86400000*days).toISOString().slice(0,10)
  const historyNote='=SUM(1,2)\nRoutine maintenance completed'
  await ok(editor.api.rpc('record_equipment_maintenance',{target:units[0].id,entry_type:'maintenance',equipment_condition:'working',effective_date:localDate,next_due:shifted(5),entry_notes:historyNote,expected_updated_at:units[0].updated_at}))
  await ok(editor.api.rpc('record_equipment_maintenance',{target:units[1].id,entry_type:'inspection',equipment_condition:'for_repair',effective_date:shifted(-1),next_due:null,entry_notes:'Damaged paper feeder',expected_updated_at:units[1].updated_at}))
  await ok(editor.api.rpc('return_inventory_equipment',{target:units[2].id,expected_updated_at:units[2].updated_at}))
  await makeItem(other,'Other equipment '+suffix)
  const orphan=await makeItem(other,'Retained snapshot '+suffix)
  await ok(service.from('inventory_equipment').delete().eq('item_id',orphan));await ok(service.from('inventory_items').delete().eq('id',orphan))
  assert.equal((await ok(client().from('inventory_equipment_history').select('*'))).length,0)
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL||'msedge'})
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},{key:reader.api.auth.storageKey,value:JSON.stringify(reader.session)})
  await page.goto(app.href+'inventory');await page.getByRole('button',{name:'Equipment reports',exact:true}).click()
  const reports=page.getByRole('heading',{name:'Equipment reports',exact:true}).locator('xpath=ancestor::section')
  const exportButton=reports.getByRole('button',{name:'Export CSV',exact:true})
  const region=()=>page.getByRole('region',{name:'Equipment register report',exact:true})
  await page.getByLabel('Report category',{exact:true}).selectOption(category)
  await reports.getByText('12 matching equipment units',{exact:true}).waitFor()
  assert.equal(await region().locator('tbody tr').count(),10)
  await reports.getByRole('button',{name:'Next',exact:true}).click();assert.equal(await region().locator('tbody tr').count(),2)
  async function csv(){const wait=page.waitForEvent('download');await exportButton.click();const download=await wait;const stream=await download.createReadStream();let text='';for await(const part of stream)text+=part.toString();return{name:download.suggestedFilename(),rows:Papa.parse(text,{header:true,skipEmptyLines:true}).data}}
  let file=await csv();assert.equal(file.name,'cias-equipment-register.csv');assert.equal(file.rows.length,12);assert.equal(new Set(file.rows.map(r=>r['Equipment ID'])).size,12)
  assert.ok(file.rows.some(r=>r.Condition==='Returned'));assert.ok(file.rows.some(r=>r.Condition==='For repair'));assert.ok(file.rows.every(r=>r.Remarks==="'=SUM(1,2)"))
  await page.getByLabel('Report condition',{exact:true}).selectOption('for_repair');assert.equal((await csv()).rows.length,1)
  await page.getByLabel('Report condition',{exact:true}).selectOption('all')
  await page.getByLabel('Reports from',{exact:true}).fill(shifted(5));await page.getByLabel('Reports through',{exact:true}).fill(shifted(5));file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0]['Equipment ID'],units[0].id)
  await page.getByLabel('Register date field',{exact:true}).selectOption('last_maintained_on');await reports.getByText('No equipment matches your filters',{exact:true}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.getByLabel('Reports from',{exact:true}).fill(localDate);await page.getByLabel('Reports through',{exact:true}).fill(localDate);assert.equal((await csv()).rows.length,1)
  await page.getByLabel('Register date field',{exact:true}).selectOption('returned_at');file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0].Condition,'Returned')
  await reports.getByRole('button',{name:'Maintenance history',exact:true}).click();await page.getByLabel('Report event',{exact:true}).selectOption('maintenance')
  file=await csv();assert.equal(file.name,'cias-equipment-maintenance-history.csv');assert.equal(file.rows.length,1);assert.equal(file.rows[0].Notes,"'"+historyNote);assert.equal(file.rows[0]['Recorded by'],'Report QA editor');assert.equal(file.rows[0]['Event date'],localDate)
  await page.getByLabel('Report event',{exact:true}).selectOption('inspection');await reports.getByText('No maintenance records match your filters',{exact:true}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.getByLabel('Reports from',{exact:true}).fill(shifted(-1));await page.getByLabel('Reports through',{exact:true}).fill(shifted(-1));file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0].Notes,'Damaged paper feeder')
  await page.getByLabel('Reports from',{exact:true}).fill('2999-01-02');await page.getByLabel('Reports through',{exact:true}).fill('2999-01-01');await reports.getByRole('alert').waitFor();assert.equal(await exportButton.isDisabled(),true)
  await reports.getByRole('button',{name:'Clear report filters',exact:true}).click();await page.getByLabel('Report category',{exact:true}).selectOption(category)
  await reports.getByText('15 matching history records',{exact:true}).waitFor();await reports.getByRole('button',{name:'Next',exact:true}).click();assert.equal(await page.getByRole('region',{name:'Maintenance report',exact:true}).locator('tbody tr').count(),5)
  file=await csv();assert.equal(file.rows.length,15)
  // Category is explicitly current; saved item/serial/note snapshots retain their original values.
  await ok(editor.api.rpc('save_inventory_item',{target,category:other,label:name+' renamed',item_unit:'unit',amount:1,expected_updated_at:(await ok(editor.api.from('inventory_items').select('updated_at').eq('id',target).single())).updated_at}))
  await page.reload();await page.getByRole('button',{name:'Equipment reports',exact:true}).click();await reports.getByRole('button',{name:'Maintenance history',exact:true}).click();await page.getByLabel('Report category',{exact:true}).selectOption(other)
  await page.getByLabel('Search equipment reports',{exact:true}).fill(name);file=await csv();assert.equal(file.rows.length,15);assert.ok(file.rows.every(r=>r.Item===name));assert.ok(file.rows.every(r=>r['Current category']==='Reports B '+suffix))
  await reports.getByRole('button',{name:'Clear report filters',exact:true}).click();await page.getByLabel('Report category',{exact:true}).selectOption('unavailable');await page.getByLabel('Search equipment reports',{exact:true}).fill('Retained snapshot '+suffix)
  file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0]['Current category'],'Unavailable / deleted item')
  await reports.getByRole('button',{name:'Clear report filters',exact:true}).click();await page.getByLabel('Search equipment reports',{exact:true}).fill(name)
  // Fail a new uncached query; stale/incomplete history must never be downloadable.
  await page.route('**/rest/v1/inventory_equipment_history?*',route=>route.fulfill({status:500,json:{message:'Report read unavailable'}}))
  await page.getByLabel('Report event',{exact:true}).selectOption('baseline');await reports.getByRole('alert').filter({hasText:'Report read unavailable'}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.unroute('**/rest/v1/inventory_equipment_history?*');await page.getByLabel('Report event',{exact:true}).selectOption('maintenance');await reports.getByText('1 matching history record',{exact:true}).waitFor()
  for(const width of[1440,1024,390]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)}
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();await page.screenshot({path:process.env.TEMP+'/cias-equipment-reports.png',fullPage:true})
  await page.getByRole('button',{name:'Stock history',exact:true}).click();await page.getByRole('heading',{name:'Stock movement history',exact:true}).waitFor()
  await page.getByRole('button',{name:'Equipment reports',exact:true}).click();await reports.getByRole('button',{name:'Equipment register',exact:true}).waitFor()
  const anonymous=await browser.newPage();await anonymous.goto(app.href+'inventory');await anonymous.getByRole('heading',{name:'Sign in to CIAS',exact:true}).waitFor();assert.equal(await anonymous.getByRole('button',{name:'Equipment reports',exact:true}).count(),0)
  console.log('PASS equipment reports: reader exports, all-page CSV completeness, date/category/condition/event filters, PHT return dates, snapshots after rename/reclassification/deletion, formula escaping, invalid/empty/error export guards, pagination, module switching, responsive sizes and dark mode.')
}finally{
  await browser?.close()
  if(items.length){await service.from('inventory_equipment_history').delete().in('item_id',items);await service.from('inventory_equipment').delete().in('item_id',items);await service.from('inventory_items').delete().in('id',items)}
  if(categories.length)await service.from('inventory_categories').delete().in('id',categories)
  for(const id of users.reverse())await service.auth.admin.deleteUser(id)
}
