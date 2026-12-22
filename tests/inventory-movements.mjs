import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright-core'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Local app required')
const suffix=randomBytes(5).toString('hex'),password='StockQA'+suffix
const users=[],items=[],categories=[]
let browser,rootAPI
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
const denied=async q=>assert.ok((await q).error,'Request should be rejected')
async function person(name,capabilities=[]) {
  const email=`qastock${name}${suffix}@identity.cias.invalid`
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qastock'+name+suffix,full_name:'Stock QA '+name,capabilities,must_change_password:false}))
  const api=client();const{session}=await ok(api.auth.signInWithPassword({email,password}));return{id:user.id,api,session}
}
try{
  const editor=await person('editor',['directory:edit']),reader=await person('reader')
  const category=await ok(editor.api.rpc('save_inventory_category',{label:'Stock QA '+suffix,track_equipment:false}));categories.push(category)
  const target=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category,label:'QA ink '+suffix,item_unit:'bottle',amount:5,expected_updated_at:null,item_description:'QA supply',item_remarks:'',serial:null,assignee:null,threshold:2}));items.push(target)
  const read=async()=>ok(editor.api.from('inventory_items').select('*').eq('id',target).single())
  const ledger=async()=>ok(editor.api.from('inventory_movements').select('*').eq('item_id',target).order('created_at'))
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const args=async(kind='in',amount=2)=>({target,movement_kind:kind,amount,effective_date:today,movement_source:kind==='in'?'Supplier QA':'',recipient:kind==='out'?reader.id:null,movement_reason:'Office supplies',expected_updated_at:(await read()).updated_at})
  assert.equal((await ledger())[0].kind,'opening');assert.equal((await ledger())[0].balance_after,5)
  await denied(reader.api.rpc('record_inventory_movement',await args()))
  await denied(client().rpc('record_inventory_movement',await args()))
  await denied(editor.api.from('inventory_movements').insert({item_id:target}))
  await ok(editor.api.rpc('record_inventory_movement',await args()));assert.equal((await read()).quantity,7)
  await ok(editor.api.rpc('record_inventory_movement',await args('out',1.25)));assert.equal((await read()).quantity,5.75)
  let rows=await ledger();assert.equal(rows.at(-1).recipient_name,'Stock QA reader');assert.equal(rows.at(-1).actor_name,'Stock QA editor')
  await ok(editor.api.rpc('record_inventory_movement',await args('adjustment',4)));assert.equal((await read()).quantity,4)
  const before=(await ledger()).length
  await denied(editor.api.rpc('record_inventory_movement',{...await args(),movement_reason:''}))
  await denied(editor.api.rpc('record_inventory_movement',{...await args(),movement_source:''}))
  await denied(editor.api.rpc('record_inventory_movement',await args('out',99)))
  await denied(editor.api.rpc('record_inventory_movement',{...await args('out',1),recipient:null}))
  await denied(editor.api.rpc('record_inventory_movement',{...await args(),effective_date:'2999-01-01'}))
  await denied(editor.api.rpc('record_inventory_movement',await args('in',.001)))
  await denied(editor.api.rpc('adjust_inventory_quantity',{target,change:1}))
  const old=await read();await denied(editor.api.rpc('save_inventory_item',{target,category,label:old.name,item_unit:old.unit,amount:99,expected_updated_at:old.updated_at}))
  assert.equal((await read()).quantity,4);assert.equal((await ledger()).length,before)
  const same=await args('in',1);const concurrent=await Promise.all([editor.api.rpc('record_inventory_movement',same),editor.api.rpc('record_inventory_movement',same)])
  assert.equal(concurrent.filter(r=>!r.error).length,1);assert.equal((await read()).quantity,5);assert.equal((await ledger()).length,before+1)
  assert.ok((await ok(reader.api.from('inventory_movements').select('*').eq('item_id',target))).length)
  assert.equal((await ok(client().from('inventory_movements').select('*'))).length,0)
  const first=(await ledger())[0];await editor.api.from('inventory_movements').update({reason:'Tamper'}).eq('id',first.id)
  assert.notEqual((await ledger())[0].reason,'Tamper')
  const eqcat=await ok(editor.api.rpc('save_inventory_category',{label:'Equipment QA '+suffix,track_equipment:true}));categories.push(eqcat)
  const eq=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category:eqcat,label:'QA printer '+suffix,item_unit:'unit',amount:1,expected_updated_at:null,item_description:'',item_remarks:'',serial:null,assignee:null,threshold:null}));items.push(eq)
  const eqrow=await ok(editor.api.from('inventory_items').select('*').eq('id',eq).single())
  await denied(editor.api.rpc('record_inventory_movement',{...await args(),target:eq,expected_updated_at:eqrow.updated_at}))
  assert.equal((await ok(editor.api.from('inventory_movements').select('*').eq('item_id',eq))).length,0)
  console.log('PASS API: opening/in/out/adjustment persistence, atomic failures, stale/concurrent saves, RLS, immutable history, equipment exclusion.')
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL||'msedge'})
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},{key:editor.api.auth.storageKey,value:JSON.stringify(editor.session)})
  await page.goto(app.href+'inventory');const search=page.getByRole('searchbox',{name:'Search supplies'});await search.fill('QA ink '+suffix)
  await page.getByRole('button',{name:'Receive stock: QA ink '+suffix,exact:true}).click()
  await page.getByLabel('Quantity',{exact:true}).fill('3');await page.getByLabel('Supplier or source',{exact:true}).fill('Central supply')
  await page.getByLabel('Transaction reason',{exact:true}).fill('Restock test');await page.getByRole('button',{name:'Record transaction',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal((await read()).quantity,8)
  await page.getByRole('button',{name:'Issue stock: QA ink '+suffix,exact:true}).click();await page.getByLabel('Quantity',{exact:true}).fill('2')
  await page.getByLabel('Receiving employee',{exact:true}).selectOption(reader.id);await page.getByLabel('Transaction reason',{exact:true}).fill('For printing')
  await page.getByRole('button',{name:'Record transaction',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal((await read()).quantity,6)
  await page.getByRole('button',{name:'Adjust stock: QA ink '+suffix,exact:true}).click();await page.getByLabel('Corrected balance',{exact:true}).fill('4');await page.getByLabel('Transaction reason',{exact:true}).fill('Physical count correction')
  await page.getByRole('button',{name:'Record transaction',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal((await read()).quantity,4)
  await page.getByRole('button',{name:'Edit QA ink '+suffix,exact:true}).click();assert.ok(await page.locator('input[name=quantity]').getAttribute('readonly')!==null);await page.getByRole('button',{name:'Close',exact:true}).click()
  await page.getByRole('button',{name:'Stock history',exact:true}).click();await page.getByLabel('Movement category',{exact:true}).selectOption(category)
  await page.getByRole('cell',{name:'Physical count correction',exact:true}).waitFor()
  await page.getByLabel('Movement type',{exact:true}).selectOption('out');await page.getByRole('cell',{name:'For printing',exact:true}).waitFor()
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export CSV',exact:true}).click();const file=await download
  const stream=await file.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();assert.ok(csv.includes('For printing'));assert.ok(csv.includes('Stock QA reader'));assert.ok(!csv.includes('Physical count correction'))
  await page.getByLabel('Movements from',{exact:true}).fill('2999-01-02');await page.getByLabel('Movements through',{exact:true}).fill('2999-01-01');await page.getByRole('alert').filter({hasText:'end date'}).waitFor()
  await page.getByRole('button',{name:'Clear history filters',exact:true}).click()
  for(const width of[1440,390]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
  for(let i=0;i<4;i++)await ok(editor.api.rpc('record_inventory_movement',await args('in',1)))
  await page.reload();await page.getByRole('button',{name:'Stock history',exact:true}).click();await page.getByLabel('Movement category',{exact:true}).selectOption(category);await page.getByRole('cell',{name:'Physical count correction',exact:true}).waitFor()
  assert.equal(await page.locator('.inventory-table tbody tr').count(),10)
  await page.getByRole('button',{name:'Next',exact:true}).click();assert.equal(await page.locator('.inventory-table tbody tr').count(),2)
  await page.getByRole('button',{name:'Previous',exact:true}).click()
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();await page.screenshot({path:process.env.TEMP+'/cias-stock-history.png',fullPage:true})
  const readerPage=await browser.newPage();await readerPage.addInitScript(({key,value})=>localStorage.setItem(key,value),{key:reader.api.auth.storageKey,value:JSON.stringify(reader.session)});await readerPage.goto(app.href+'inventory');await readerPage.getByRole('heading',{name:'Office Inventory',exact:true}).waitFor();assert.equal(await readerPage.getByRole('button',{name:'Receive stock: QA ink '+suffix}).count(),0)
  await readerPage.getByRole('button',{name:'Stock history',exact:true}).click();await readerPage.getByLabel('Movement category',{exact:true}).selectOption(category);await readerPage.getByRole('cell',{name:'Physical count correction',exact:true}).waitFor()
  console.log('PASS browser: in/out/correction forms, item edit guard, filtered CSV, date validation, reload persistence, reader permissions, desktop/mobile, dark mode.')
  await ok(editor.api.rpc('remove_inventory_item',{target,expected_updated_at:(await read()).updated_at}));assert.equal((await ledger()).length,12)
  console.log('PASS deletion: movement history survives supply deletion.')
  const superadmin=await ok(service.from('profiles').select('id').eq('system_role','superadmin').eq('active',true).single())
  const {user:rootUser}=await ok(service.auth.admin.getUserById(superadmin.id))
  const {properties:rootLink}=await ok(service.auth.admin.generateLink({type:'magiclink',email:rootUser.email}))
  rootAPI=client();const{session:rootSession}=await ok(rootAPI.auth.verifyOtp({type:'magiclink',token_hash:rootLink.hashed_token}))
  const claims=Buffer.from(rootSession.access_token.split('.')[1],'base64url').toString('utf8').replaceAll("'","''")
  const resetSQL=`begin; select set_config('request.jwt.claims','${claims}',true); select set_config('request.jwt.claim.sub','${superadmin.id}',true); select public.reset_workspace_data('inventory','DELETE DATA'); do $$ begin if exists(select 1 from public.inventory_movements) or exists(select 1 from public.inventory_equipment_history) then raise exception 'Inventory histories not reset'; end if; end $$; rollback;`
  execFileSync('docker',['exec','-i','supabase_db_cias-cdo','psql','-U','postgres','-v','ON_ERROR_STOP=1','-qAt'],{input:resetSQL,encoding:'utf8',stdio:['pipe','pipe','pipe']})
  await rootAPI.auth.signOut({scope:'local'})
  assert.equal((await ledger()).length,12)
  console.log('PASS reset: inventory reset includes ledger; reset test rolled back without changing existing data.')
}finally{
  await rootAPI?.auth.signOut({scope:'local'})
  await browser?.close()
  if(items.length){await service.from('inventory_equipment_history').delete().in('item_id',items);await service.from('inventory_equipment').delete().in('item_id',items);await service.from('inventory_movements').delete().in('item_id',items);await service.from('inventory_items').delete().in('id',items)}
  if(categories.length)await service.from('inventory_categories').delete().in('id',categories)
  for(const id of users.reverse())await service.auth.admin.deleteUser(id)
}
