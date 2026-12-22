import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright-core'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Local acceptance only')
const suffix=randomBytes(5).toString('hex'),password='AcceptanceQA'+suffix
const users=[],sessions=[],items=[],categories=[]
let browser
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
const fail=async q=>assert.ok((await q).error,'Write should be rejected')
async function fixture(label,capabilities=[],extra={}){
  const email=`qaaccept${label}${suffix}@identity.cias.invalid`
  const{user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qaaccept'+label+suffix,full_name:'Acceptance '+label,capabilities,must_change_password:false,...extra}))
  const api=client();const{session}=await ok(api.auth.signInWithPassword({email,password}));sessions.push(api)
  return {label,api,session,id:user.id,edit:capabilities.includes('directory:edit'),read:extra.active!==false && !extra.must_change_password}
}
async function existing(role){
  const profile=await ok(service.from('profiles').select('id').eq('system_role',role).eq('active',true).eq('must_change_password',false).limit(1).single())
  const{user}=await ok(service.auth.admin.getUserById(profile.id))
  const{properties}=await ok(service.auth.admin.generateLink({type:'magiclink',email:user.email}))
  const api=client();const{session}=await ok(api.auth.verifyOtp({type:'magiclink',token_hash:properties.hashed_token}));sessions.push(api)
  return {label:role,api,session,id:profile.id,edit:true,read:true}
}
function sqlProbe(person,body){
  // Only minimal claims needed by ready()/can(); never print JWTs, secrets or account metadata.
  const claims=person?.session ? JSON.parse(Buffer.from(person.session.access_token.split('.')[1],'base64url').toString()) : {}
  const minimal=JSON.stringify({sub:claims.sub,session_id:claims.session_id,role:'authenticated'}).replaceAll("'","''")
  const statement=`begin; do $claims$ begin perform set_config('request.jwt.claims','${minimal}',true); perform set_config('request.jwt.claim.sub','${claims.sub ?? ''}',true); end $claims$; ${body} rollback;`
  try{execFileSync('docker',['exec','-i','supabase_db_cias-cdo','psql','-U','postgres','-v','ON_ERROR_STOP=1','-qAt'],{input:statement,encoding:'utf8',stdio:['pipe','pipe','pipe']})}
  catch(error){throw new Error('Rolled-back SQL probe failed: '+String(error.stderr))}
}
try{
  const editor=await fixture('editor',['directory:edit']),staff=await fixture('staff'),inactive=await fixture('inactive',['directory:edit'],{active:false}),locked=await fixture('locked',['directory:edit'],{must_change_password:true})
  const admin=await existing('admin'),root=await existing('superadmin')
  const category=await ok(editor.api.rpc('save_inventory_category',{label:'Acceptance '+suffix,track_equipment:false}));categories.push(category)
  const target=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category,label:'Acceptance supply '+suffix,item_unit:'bottle',amount:100,expected_updated_at:null,item_description:'',item_remarks:'',serial:null,assignee:null,threshold:2}));items.push(target)
  const eqCategory=await ok(editor.api.rpc('save_inventory_category',{label:'Acceptance equipment '+suffix,track_equipment:true}));categories.push(eqCategory)
  const eqItem=await ok(editor.api.rpc('save_inventory_item_with_reorder',{target:null,category:eqCategory,label:'Acceptance printer '+suffix,item_unit:'unit',amount:1,expected_updated_at:null,item_description:'',item_remarks:'',serial:null,assignee:null,threshold:null}));items.push(eqItem)
  const unit=await ok(service.from('inventory_equipment').select('id').eq('item_id',eqItem).single())
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const people=[staff,editor,admin,root,inactive,locked,{label:'anonymous',api:client(),edit:false,read:false}]
  for(const person of people){
    const writes=person.edit && person.read
    for(const [table,column,value] of [['inventory_items','id',target],['inventory_movements','item_id',target],['inventory_equipment','id',unit.id],['inventory_equipment_history','equipment_id',unit.id]]){
      const result=await person.api.from(table).select('id').eq(column,value)
      if(person.read)assert.ok((await ok(Promise.resolve(result))).length,person.label+' reads '+table)
      else assert.ok(result.error || !result.data.length,person.label+' cannot read '+table)
    }
    const item=await ok(service.from('inventory_items').select('*').eq('id',target).single())
    const stock={target,movement_kind:'in',amount:1,effective_date:today,movement_source:'Acceptance source',recipient:null,movement_reason:'Acceptance '+person.label,expected_updated_at:item.updated_at}
    const equipment=await ok(service.from('inventory_equipment').select('*').eq('id',unit.id).single())
    const inspection={target:unit.id,entry_type:'inspection',equipment_condition:'for_repair',effective_date:today,next_due:today,entry_notes:'Acceptance '+person.label,expected_updated_at:equipment.updated_at}
    if(writes){await ok(person.api.rpc('record_inventory_movement',stock));await ok(person.api.rpc('record_equipment_maintenance',inspection))}
    else{await fail(person.api.rpc('record_inventory_movement',stock));await fail(person.api.rpc('record_equipment_maintenance',inspection))}
    // No signed-in system role may bypass the ledger through direct table writes.
    await person.api.from('inventory_items').update({quantity:999}).eq('id',target)
    assert.equal((await ok(service.from('inventory_items').select('quantity').eq('id',target).single())).quantity,item.quantity+(writes?1:0))
    const opening=await ok(service.from('inventory_movements').select('id,reason').eq('item_id',target).eq('kind','opening').single())
    await person.api.from('inventory_movements').update({reason:'Tamper'}).eq('id',opening.id)
    await person.api.from('inventory_movements').delete().eq('id',opening.id)
    assert.equal((await ok(service.from('inventory_movements').select('reason').eq('id',opening.id).single())).reason,opening.reason)
    if(person.label!=='superadmin')for(const scope of ['inventory','leave','calendar','all'])sqlProbe(person,`do $$ begin begin perform public.reset_workspace_data('${scope}','DELETE DATA'); raise exception 'Unexpected reset permission'; exception when insufficient_privilege then null; end; end $$;`)
  }
  console.log('PASS role matrix: employee, capability editor, admin, superadmin, inactive/locked accounts and anonymous access; raw-write protection; non-superadmin reset denial.')
  const inventoryTables=['public.inventory_categories','public.inventory_items','public.inventory_equipment','public.inventory_movements','public.inventory_equipment_history']
  const leaveTables=['public.leave_requests','public.leave_request_approvals','public.leave_credit_ledger','public.leave_balances']
  const protectedTables=['public.profiles','auth.users','public.app_settings','public.leave_types','public.event_categories','public.employee_directory_details']
  const allTables=[...inventoryTables,...leaveTables,...protectedTables,'public.calendar_events']
  for(const scope of ['inventory','leave','calendar','all']){
    const cleared=scope==='all'?[...inventoryTables,...leaveTables,'public.calendar_events']:scope==='inventory'?inventoryTables:scope==='leave'?leaveTables:[]
    const same=scope==='inventory'?[...leaveTables,'public.calendar_events',...protectedTables]:scope==='all'?protectedTables:[...inventoryTables,...protectedTables,...(scope==='calendar'?leaveTables:[])]
    sqlProbe(root,`do $$ declare before_counts jsonb:='{}'; relation text; total bigint; audit_before bigint; managed bigint; ordinary bigint; begin
      foreach relation in array array[${allTables.map(t=>"'"+t+"'").join(',')}] loop execute format('select count(*) from %s',relation) into total; before_counts:=jsonb_set(before_counts,array[relation],to_jsonb(total)); end loop;
      select count(*) into managed from public.calendar_events where managed_leave; select count(*) into ordinary from public.calendar_events where not managed_leave;
      begin perform public.reset_workspace_data('${scope}','wrong confirmation'); raise exception 'Confirmation was bypassed'; exception when others then if sqlerrm not like 'Type DELETE DATA%' then raise; end if; end;
      select count(*) into audit_before from public.activity_logs;
      perform public.reset_workspace_data('${scope}','DELETE DATA');
      if (select count(*) from public.activity_logs)<>audit_before+1 then raise exception 'Reset audit event missing'; end if;
      ${cleared.map(t=>`if exists(select 1 from ${t}) then raise exception '${scope} did not clear ${t}'; end if;`).join('\n')}
      ${same.map(t=>`select count(*) into total from ${t}; if total<>(before_counts->>'${t}')::bigint then raise exception '${scope} unexpectedly changed ${t}'; end if;`).join('\n')}
      ${scope==='calendar'?"if (select count(*) from public.calendar_events where managed_leave)<>managed or exists(select 1 from public.calendar_events where not managed_leave) then raise exception 'Calendar reset crossed the leave boundary'; end if;":''}
      ${scope==='leave'?"if exists(select 1 from public.calendar_events where managed_leave) or (select count(*) from public.calendar_events where not managed_leave)<>ordinary then raise exception 'Leave reset crossed the calendar boundary'; end if;":''}
      end $$;`)
    assert.ok((await ok(service.from('inventory_items').select('id').eq('id',target))).length,'Reset probe must roll back')
  }
  console.log('PASS rolled-back resets: all four scopes, confirmation guard, inventory/leave/calendar boundaries, account/configuration preservation and ledger clearing.')
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL||'msedge'})
  for(const person of [staff,editor,admin,root]){
    const page=await browser.newPage({viewport:{width:390,height:844}})
    await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},{key:person.api.auth.storageKey,value:JSON.stringify(person.session)})
    await page.goto(app.href+'inventory');await page.getByRole('heading',{name:'Office Inventory',exact:true}).waitFor()
    assert.equal(await page.getByRole('button',{name:'Add category',exact:true}).count(),person.edit?1:0)
    const nav=page.getByRole('navigation',{name:'Inventory sections',exact:true})
    for(const name of ['Equipment reports','Stock history','Supply summaries','Equipment archive','Overview']){await nav.getByRole('button',{name,exact:true}).click();assert.equal(await nav.getByRole('button',{name,exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await nav.locator('[aria-pressed=true]').count(),1)}
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    if(person.label==='admin' || person.label==='superadmin'){
      await page.goto(app.href+'administration');await page.getByRole('heading',{name:'Administration',exact:true}).waitFor()
      assert.equal(await page.getByRole('heading',{name:'Reset workspace data',exact:true}).count(),person.label==='superadmin'?1:0)
      if(person.label==='superadmin'){
        await page.getByRole('button',{name:'Reset inventory',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Reset inventory?',exact:true})
        await dialog.getByText(/equipment maintenance history/).waitFor()
        const submit=dialog.getByRole('button',{name:'Permanently reset data',exact:true});assert.equal(await submit.isDisabled(),true)
        await dialog.getByRole('textbox').fill('DELETE DATA');assert.equal(await submit.isEnabled(),true)
        await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
        assert.ok((await ok(service.from('inventory_items').select('id').eq('id',target))).length,'Cancelling UI reset preserves data')
      }
    }
    await page.close()
  }
  console.log('PASS production UI roles: grouped navigation, role-specific creation/reset controls, mobile fit and reset confirmation/cancel without executing deletion.')
}finally{
  await browser?.close()
  for(const api of sessions)await api.auth.signOut({scope:'local'})
  if(items.length){await ok(service.from('inventory_equipment_history').delete().in('item_id',items));await ok(service.from('inventory_equipment').delete().in('item_id',items));await ok(service.from('inventory_movements').delete().in('item_id',items));await ok(service.from('inventory_items').delete().in('id',items))}
  if(categories.length)await ok(service.from('inventory_categories').delete().in('id',categories))
  for(const id of users.reverse())await ok(service.auth.admin.deleteUser(id))
}
