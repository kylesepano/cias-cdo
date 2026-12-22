import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {DateTime} from 'luxon'
import {chromium} from 'playwright-core'
import Papa from 'papaparse'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Local app required')
const suffix=randomBytes(5).toString('hex'),password='IssuanceQA'+suffix
const users=[],items=[],categories=[]
let browser
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
async function person(name,capabilities=[]) {
  const email=`qaissue${name}${suffix}@identity.cias.invalid`
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qaissue'+name+suffix,full_name:'Issuance QA '+name,capabilities,must_change_password:false}))
  const api=client();const{session}=await ok(api.auth.signInWithPassword({email,password}));return{id:user.id,api,session}
}
try{
  const editor=await person('editor',['directory:edit']),recipient=await person('recipient'),reader=await person('reader'),retired=await person('retired')
  const makeCategory=async label=>{const id=await ok(editor.api.rpc('save_inventory_category',{label:label+suffix,track_equipment:false}));categories.push(id);return id}
  const category=await makeCategory('Issuance A '),other=await makeCategory('Issuance B '),oldCategory=await makeCategory('Retired category ')
  const makeItem=async(cat,label,unit='bottle')=>{const id=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category:cat,label,item_unit:unit,amount:100,expected_updated_at:null,item_description:'Issuance fixture',item_remarks:'',serial:null,assignee:null,threshold:2}));items.push(id);return id}
  const read=async id=>ok(editor.api.from('inventory_items').select('*').eq('id',id).single())
  const date=DateTime.now().setZone('Asia/Manila'),today=date.toISODate(),previous=date.minus({months:1}).endOf('month').toISODate()
  const move=async(target,kind,amount,receiver=recipient.id,effective=today,reason='Office printing')=>ok(editor.api.rpc('record_inventory_movement',{target,movement_kind:kind,amount,effective_date:effective,movement_source:kind==='in'?'Supply office':'',recipient:kind==='out'?receiver:null,movement_reason:reason,expected_updated_at:(await read(target)).updated_at}))
  const name='Issued ink '+suffix,target=await makeItem(category,name)
  const formula='=SUM(1,2)\nFor monthly documents'
  for(let i=0;i<12;i++)await move(target,'out',.1,recipient.id,today,i===0?formula:'Print packet '+i)
  await move(target,'out',1,reader.id,previous,'Prior month documents')
  await move(target,'in',10);await move(target,'adjustment',50)
  const otherItem=await makeItem(other,'Issued paper '+suffix,'ream');await move(otherItem,'out',1)
  const removedItem=await makeItem(oldCategory,'Retained issue '+suffix);await move(removedItem,'out',1,retired.id,today,'Archived recipient issue')
  await ok(editor.api.rpc('remove_inventory_item',{target:removedItem,expected_updated_at:(await read(removedItem)).updated_at}))
  await ok(editor.api.rpc('remove_inventory_category',{target:oldCategory,expected_name:'Retired category '+suffix}))
  await ok(service.auth.admin.deleteUser(retired.id));users.splice(users.indexOf(retired.id),1)
  await ok(service.from('profiles').update({full_name:'Recipient renamed '+suffix}).eq('id',recipient.id))
  const current=await read(target)
  await ok(editor.api.rpc('save_inventory_item',{target,category,label:'Item renamed '+suffix,item_unit:current.unit,amount:current.quantity,expected_updated_at:current.updated_at}))
  await ok(editor.api.rpc('update_inventory_category',{target:category,label:'Category renamed '+suffix,expected_name:'Issuance A '+suffix}))
  assert.equal((await ok(client().from('inventory_movements').select('*').eq('kind','out'))).length,0)
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL||'msedge'})
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},{key:reader.api.auth.storageKey,value:JSON.stringify(reader.session)})
  async function open(){await page.getByRole('button',{name:'Supply summaries',exact:true}).click();await page.getByRole('button',{name:'Employee issuance',exact:true}).click()}
  await page.goto(app.href+'inventory');await open()
  const report=page.getByRole('heading',{name:'Supply summaries',exact:true}).locator('xpath=ancestor::section'),exportButton=report.getByRole('button',{name:'Export CSV',exact:true})
  const region=()=>page.getByRole('region',{name:'Employee issuance report',exact:true})
  await page.getByLabel('Issuance category',{exact:true}).selectOption(category)
  await region().getByText(name,{exact:true}).first().waitFor();assert.equal(await region().locator('tbody tr').count(),10)
  await report.getByRole('button',{name:'Next',exact:true}).click();assert.equal(await region().locator('tbody tr').count(),2)
  async function csv(){const waiting=page.waitForEvent('download');await exportButton.click();const download=await waiting;const stream=await download.createReadStream();let text='';for await(const part of stream)text+=part.toString();return{name:download.suggestedFilename(),rows:Papa.parse(text,{header:true,skipEmptyLines:true}).data}}
  let file=await csv();assert.equal(file.name,'cias-employee-supply-issuance.csv');assert.equal(file.rows.length,12);assert.equal(new Set(file.rows.map(r=>r['Issue ID'])).size,12)
  assert.ok(file.rows.every(r=>r.Item===name && r.Recipient==='Issuance QA recipient' && r['Recorded category']==='Issuance A '+suffix && r['Quantity issued']==='0.1' && r['Issued by']==='Issuance QA editor'))
  assert.ok(file.rows.some(r=>r.Purpose==="'"+formula));assert.ok(file.rows.every(r=>Math.round((Number(r['Balance before'])-Number(r['Balance after']))*100)===10))
  await page.getByLabel('Issuance recipient',{exact:true}).selectOption(recipient.id);assert.equal((await csv()).rows.length,12)
  await page.getByRole('searchbox',{name:'Search supply issuance',exact:true}).fill('Print packet 3');file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0].Purpose,'Print packet 3')
  await page.getByRole('searchbox',{name:'Search supply issuance',exact:true}).fill('Issuance QA editor');assert.equal((await csv()).rows.length,12)
  await report.getByRole('button',{name:'Clear issuance filters',exact:true}).click()
  await page.getByLabel('Issuance recipient',{exact:true}).selectOption(reader.id);file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0]['Issue date'],previous)
  await page.getByLabel('Issuance from',{exact:true}).fill(previous);await page.getByLabel('Issuance through',{exact:true}).fill(previous);assert.equal((await csv()).rows.length,1)
  await page.getByLabel('Issuance from',{exact:true}).fill(today);await page.getByLabel('Issuance through',{exact:true}).fill(today);await report.getByText('No issued supplies match your filters',{exact:true}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  assert.equal(await page.getByLabel('Issuance recipient',{exact:true}).inputValue(),reader.id)
  await report.getByRole('button',{name:'Clear issuance filters',exact:true}).click();await page.getByLabel('Issuance recipient',{exact:true}).selectOption(retired.id);await page.getByLabel('Issuance category',{exact:true}).selectOption(oldCategory)
  file=await csv();assert.equal(file.rows.length,1);assert.equal(file.rows[0].Recipient,'Issuance QA retired');assert.equal(file.rows[0]['Recorded category'],'Retired category '+suffix);assert.equal(file.rows[0].Item,'Retained issue '+suffix)
  await report.getByRole('button',{name:'Clear issuance filters',exact:true}).click();await page.getByLabel('Issuance recipient',{exact:true}).selectOption(recipient.id)
  file=await csv();assert.equal(file.rows.length,13);assert.equal(new Set(file.rows.map(r=>r.Unit)).size,2)
  await page.getByRole('searchbox',{name:'Search supply issuance',exact:true}).fill('nothing matches '+suffix);await report.getByText('No issued supplies match your filters',{exact:true}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.getByLabel('Issuance from',{exact:true}).fill(today);await page.getByLabel('Issuance through',{exact:true}).fill(previous);await report.getByRole('alert').waitFor();assert.equal(await exportButton.isDisabled(),true)
  await report.getByRole('button',{name:'Clear issuance filters',exact:true}).click()
  await page.route('**/rest/v1/inventory_movements?*',route=>route.fulfill({status:500,json:{message:'Issuance read unavailable'}}))
  await page.getByLabel('Issuance from',{exact:true}).fill(date.minus({months:2}).startOf('month').toISODate());await report.getByRole('alert').filter({hasText:'Issuance read unavailable'}).waitFor();assert.equal(await exportButton.isDisabled(),true)
  await page.unroute('**/rest/v1/inventory_movements?*');await report.getByRole('button',{name:'Clear issuance filters',exact:true}).click();await page.getByLabel('Issuance category',{exact:true}).selectOption(category);await region().getByText(name,{exact:true}).first().waitFor()
  for(const width of[1440,1024,390]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)}
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();await page.screenshot({path:process.env.TEMP+'/cias-employee-issuance.png',fullPage:true})
  await report.getByRole('button',{name:'Monthly consumption',exact:true}).click();await page.getByLabel('Summary month',{exact:true}).waitFor();await report.getByRole('button',{name:'Reorder planning',exact:true}).click();await page.getByLabel('Reorder review filter',{exact:true}).waitFor()
  await page.reload();await open();await page.getByLabel('Issuance category',{exact:true}).selectOption(category);file=await csv();assert.equal(file.rows.length,12)
  assert.equal(await page.getByRole('button',{name:'Add item',exact:true}).count(),0)
  const anonymous=await browser.newPage();await anonymous.goto(app.href+'inventory');await anonymous.getByRole('heading',{name:'Sign in to CIAS',exact:true}).waitFor();assert.equal(await anonymous.getByRole('button',{name:'Supply summaries',exact:true}).count(),0)
  console.log('PASS employee issuance: real stock-outs only; current/prior periods; recipient/category/purpose/actor filters; saved names after rename/deletion; decimals and mixed units; complete paginated CSV and formula safety; inclusive dates; invalid/empty/error export guards; employee read access and signed-out protection; tab switching, refresh, responsive layouts and dark mode.')
}finally{
  await browser?.close()
  if(items.length){await service.from('inventory_movements').delete().in('item_id',items);await service.from('inventory_items').delete().in('id',items)}
  if(categories.length)await service.from('inventory_categories').delete().in('id',categories)
  for(const id of users.reverse())await service.auth.admin.deleteUser(id)
}
