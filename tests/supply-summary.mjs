import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {DateTime} from 'luxon'
import {chromium} from 'playwright-core'
import Papa from 'papaparse'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Local app required')
const suffix=randomBytes(5).toString('hex'),password='SummaryQA'+suffix
const users=[],items=[],categories=[]
let browser
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
async function person(name,capabilities=[]) {
  const email=`qasummary${name}${suffix}@identity.cias.invalid`
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qasummary'+name+suffix,full_name:'Summary QA '+name,capabilities,must_change_password:false}))
  const api=client();const{session}=await ok(api.auth.signInWithPassword({email,password}));return{id:user.id,api,session}
}
try{
  const editor=await person('editor',['directory:edit']),reader=await person('reader')
  const makeCategory=async(label,track=false)=>{const id=await ok(editor.api.rpc('save_inventory_category',{label:label+suffix,track_equipment:track}));categories.push(id);return id}
  const category=await makeCategory('Summary A '),other=await makeCategory('Summary B '),eqCategory=await makeCategory('Summary equipment ',true)
  const makeItem=async(cat,label,amount=1,unit='bottle',threshold=0)=>{const id=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category:cat,label,item_unit:unit,amount,expected_updated_at:null,item_description:'Summary fixture',item_remarks:'',serial:null,assignee:null,threshold}));items.push(id);return id}
  const read=async id=>ok(editor.api.from('inventory_items').select('*').eq('id',id).single())
  const date=DateTime.now().setZone('Asia/Manila'),month=date.toFormat('yyyy-MM'),today=date.toISODate(),previous=date.minus({months:1}).startOf('month').toISODate(),previousMonth=date.minus({months:1}).toFormat('yyyy-MM')
  const move=async(target,kind,amount,effective=today)=>ok(editor.api.rpc('record_inventory_movement',{target,movement_kind:kind,amount,effective_date:effective,movement_source:kind==='in'?'Supply office':'',recipient:kind==='out'?reader.id:null,movement_reason:'Reporting fixture',expected_updated_at:(await read(target)).updated_at}))
  const name='Monthly ink '+suffix,target=await makeItem(category,name,100,'bottle',2)
  await move(target,'out',10,previous);await move(target,'in',5);await move(target,'out',.1);await move(target,'out',.2);await move(target,'out',4);await move(target,'adjustment',2)
  for(let i=0;i<10;i++)await makeItem(category,i===9?'=SUM(1,2)':'Unused '+i+' '+suffix,i===0?0:1,'ream',i===1?null:0)
  const changed=await makeItem(category,'Unit changed '+suffix,10,'pack',0)
  await move(changed,'out',2)
  const row=await read(changed)
  await ok(editor.api.rpc('save_inventory_item',{target:changed,category:other,label:row.name,item_unit:'bottle',amount:row.quantity,expected_updated_at:row.updated_at}))
  await move(changed,'out',3)
  const deleted=await makeItem(category,'Removed supply '+suffix)
  await move(deleted,'out',1);await ok(editor.api.rpc('remove_inventory_item',{target:deleted,expected_updated_at:(await read(deleted)).updated_at}))
  const equipment=await makeItem(eqCategory,'Equipment excluded '+suffix)
  const eq=await read(equipment)
  await ok(editor.api.rpc('save_inventory_item',{target:equipment,category,label:eq.name,item_unit:eq.unit,amount:eq.quantity,expected_updated_at:eq.updated_at}))
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL||'msedge'})
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},{key:reader.api.auth.storageKey,value:JSON.stringify(reader.session)})
  await page.goto(app.href+'inventory');await page.getByRole('button',{name:'Supply summaries',exact:true}).click()
  const report=page.getByRole('heading',{name:'Supply summaries',exact:true}).locator('xpath=ancestor::section')
  const exportButton=report.getByRole('button',{name:'Export CSV',exact:true})
  const region=()=>page.getByRole('region',{name:'Monthly consumption report',exact:true})
  await page.getByLabel('Summary category',{exact:true}).selectOption(category)
  await region().getByText(name,{exact:true}).waitFor()
  assert.equal(await region().locator('tbody tr').count(),10)
  await report.getByRole('button',{name:'Next',exact:true}).click();assert.equal(await region().locator('tbody tr').count(),3)
  async function csv(){const waiting=page.waitForEvent('download');await exportButton.click();const download=await waiting;const stream=await download.createReadStream();let text='';for await(const part of stream)text+=part.toString();return{name:download.suggestedFilename(),rows:Papa.parse(text,{header:true,skipEmptyLines:true}).data}}
  let file=await csv();assert.equal(file.name,`cias-supply-consumption-${month}.csv`);assert.equal(file.rows.length,13)
  let ink=file.rows.find(r=>r['Item ID']===target)
  assert.equal(ink['Issued (consumption)'],'4.3');assert.equal(ink.Received,'5');assert.equal(ink['Starting stock recorded'],'100');assert.equal(ink['Corrections (net)'],'-88.7')
  assert.equal(file.rows.find(r=>r.Item==='Unused 2 '+suffix)['Issued (consumption)'],'0')
  assert.equal(file.rows.find(r=>r['Item ID']===deleted)['Current item/category/unit'],'Historical record')
  assert.equal(file.rows.find(r=>r['Item ID']===changed).Unit,'pack')
  assert.equal(file.rows.some(r=>r['Item ID']===equipment),false)
  assert.ok(file.rows.some(r=>r.Item==="'=SUM(1,2)"))
  await page.getByLabel('Summary month',{exact:true}).fill(previousMonth)
  file=await csv();ink=file.rows.find(r=>r['Item ID']===target);assert.equal(ink['Issued (consumption)'],'10');assert.equal(ink.Received,'0');assert.equal(ink['Corrections (net)'],'0');assert.equal(ink['Starting stock recorded'],'0')
  await report.getByRole('button',{name:'Reorder planning',exact:true}).click()
  file=await csv();assert.equal(file.rows.length,11);ink=file.rows.find(r=>r['Item ID']===target);assert.equal(ink['Current stock'],'2');assert.equal(ink['Selected month recorded issues'],'10');assert.equal(ink['Gap to recorded usage'],'8')
  await page.getByLabel('Summary month',{exact:true}).fill(month)
  file=await csv();assert.equal(file.name,`cias-reorder-planning-${month}.csv`);ink=file.rows.find(r=>r['Item ID']===target);assert.equal(ink['Gap to recorded usage'],'2.3');assert.equal(ink['Needs reorder review'],'Yes')
  await page.getByLabel('Reorder review filter',{exact:true}).selectOption('reorder');file=await csv();assert.equal(file.rows.length,2);assert.ok(file.rows.some(r=>r['Reorder threshold']==='0' && r['Current stock']==='0'))
  await page.getByLabel('Reorder review filter',{exact:true}).selectOption('unconfigured');file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0]['Threshold configured'],'No')
  await report.getByRole('button',{name:'Clear summary filters',exact:true}).click();await page.getByLabel('Summary category',{exact:true}).selectOption(other)
  file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0]['Selected month recorded issues'],'3');assert.equal(file.rows[0]['Current stock'],'5');assert.equal(file.rows[0]['Gap to recorded usage'],'0')
  await report.getByRole('button',{name:'Monthly consumption',exact:true}).click();file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0].Unit,'bottle');assert.equal(file.rows[0]['Issued (consumption)'],'3')
  await page.getByLabel('Search supply summaries',{exact:true}).fill('nothing matches '+suffix);await report.getByText('No supplies or movements match your filters',{exact:true}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.getByLabel('Summary month',{exact:true}).fill('2999-01');await report.getByRole('alert').waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.getByLabel('Summary month',{exact:true}).fill('');await report.getByRole('alert').waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.getByLabel('Summary month',{exact:true}).fill(month);await report.getByRole('button',{name:'Clear summary filters',exact:true}).click()
  await page.route('**/rest/v1/inventory_movements?*',route=>route.fulfill({status:500,json:{message:'Monthly ledger unavailable'}}))
  await page.getByLabel('Summary month',{exact:true}).fill(date.minus({months:2}).toFormat('yyyy-MM'));await report.getByRole('alert').filter({hasText:'Monthly ledger unavailable'}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.unroute('**/rest/v1/inventory_movements?*');await page.getByLabel('Summary month',{exact:true}).fill(month);await page.getByLabel('Summary category',{exact:true}).selectOption(category)
  await region().getByText(name,{exact:true}).waitFor()
  for(const width of[1440,1024,390]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)}
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();await page.screenshot({path:process.env.TEMP+'/cias-supply-summary.png',fullPage:true})
  await page.getByRole('button',{name:'Equipment reports',exact:true}).click();await page.getByRole('heading',{name:'Equipment reports',exact:true}).waitFor()
  await page.getByRole('button',{name:'Stock history',exact:true}).click();await page.getByRole('heading',{name:'Stock movement history',exact:true}).waitFor()
  await page.getByRole('button',{name:'Supply summaries',exact:true}).click();await report.getByRole('button',{name:'Monthly consumption',exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'Add item',exact:true}).count(),0)
  const anonymous=await browser.newPage();await anonymous.goto(app.href+'inventory');await anonymous.getByRole('heading',{name:'Sign in to CIAS',exact:true}).waitFor();assert.equal(await anonymous.getByRole('button',{name:'Supply summaries',exact:true}).count(),0)
  console.log('PASS supply summaries: two months of real receipts/issues/corrections; exact decimal totals; zero-usage, deleted items and unit/category changes; equipment exclusion; current stock/threshold planning; equality/zero/null thresholds; full-page CSV, formula safety, invalid/empty/error guards, read-only access, module switching, responsive layouts and dark mode.')
}finally{
  await browser?.close()
  if(items.length){await service.from('inventory_equipment_history').delete().in('item_id',items);await service.from('inventory_equipment').delete().in('item_id',items);await service.from('inventory_movements').delete().in('item_id',items);await service.from('inventory_items').delete().in('id',items)}
  if(categories.length)await service.from('inventory_categories').delete().in('id',categories)
  for(const id of users.reverse())await service.auth.admin.deleteUser(id)
}
