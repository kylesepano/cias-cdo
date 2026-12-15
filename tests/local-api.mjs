import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { localConfig } from '../scripts/local-config.mjs'

const {status,client,service} = localConfig()
const password = 'Test'+randomBytes(12).toString('hex')
const newPassword = 'New'+randomBytes(12).toString('hex')
const prefix = 'qat'+randomBytes(5).toString('hex')
const users = []
const sql = statement => execFileSync('docker',['exec','-i','supabase_db_cias-cdo','psql','-U','postgres','-v','ON_ERROR_STOP=1','-qAt'],
  {input:statement,encoding:'utf8'})
const uid = id => "'"+id+"'::uuid"
const ok = async request => {
  const result = await request
  assert.equal(result.error,null,result.error?.message)
  return result.data
}
const rows = (api,table) => api.from(table).select('*')
const rpc = (api,name,args) => ok(api.rpc(name,args))
const expectNotification = async (api,title,href) => {
  assert.ok((await ok(rows(api,'notifications').eq('title',title).eq('href',href))).length, title+' should link to '+href)
}
async function invoke(body, token) {
  const response = await fetch(status.API_URL+'/functions/v1/accounts',{
    method:'POST',headers:{apikey:status.ANON_KEY,authorization:'Bearer '+(token || status.ANON_KEY),'content-type':'application/json'},
    body:JSON.stringify(body),
  })
  return {status:response.status,body:await response.json()}
}
async function login(username,credential=password) {
  const data = await invoke({action:'login',username,password:credential})
  assert.equal(data.status,200,JSON.stringify(data.body))
  const api=client()
  await ok(api.auth.setSession(data.body))
  return {api,token:data.body.access_token}
}
async function provision(name,capabilities=[],locked=false) {
  const username=prefix+name
  const create=await ok(service.auth.admin.createUser({email:username+'@identity.cias.invalid',password,email_confirm:true}))
  const id=create.user.id
  users.push(id)
  await ok(service.from('profiles').insert({id,username,full_name:'QA '+name,capabilities,must_change_password:locked}))
  return {id,username,...await login(username)}
}

test('Supabase Auth, direct API RLS, and persisted CIAS workflows',async t=>{
  try {
    const head=await provision('head',['task:create','task:review','engagement:create','leave:approve','calendar:manage','notices:manage','reports:view'])
    const member=await provision('member',[],true)
    const outsider=await provision('outside',['directory:edit'])
    await t.test('public signup is closed, login errors are generic, and a temporary password gates office data',async()=>{
      const anonymous=client()
      assert.ok((await anonymous.auth.signUp({email:prefix+'signup@identity.cias.invalid',password})).error)
      assert.ok((await rows(anonymous,'profiles')).error)
      const invalid=await invoke({action:'login',username:member.username,password:'wrong'})
      const missing=await invoke({action:'login',username:prefix+'missing',password:'wrong'})
      assert.equal(invalid.status,401)
      assert.deepEqual(invalid,missing)
      assert.equal((await ok(rows(member.api,'event_categories'))).length,0)
      assert.deepEqual(await rpc(member.api,'list_personal_sessions'),[])
      assert.deepEqual(await rpc(member.api,'list_personal_account_activity'),[])
      assert.ok((await member.api.rpc('revoke_personal_sessions')).error)
      assert.equal((await ok(rows(member.api,'profiles')))[0].must_change_password,true)
      assert.equal((await invoke({action:'password',current:password,password:newPassword},member.token)).status,200)
      assert.equal((await ok(rows(member.api,'profiles'))).length,0)
      Object.assign(member,await login(member.username.toUpperCase(),newPassword))
      assert.equal((await ok(rows(member.api,'event_categories'))).length,10)
    })
    await t.test('personal session management preserves the current sign-in and scopes revocation to the owner',async()=>{
      const employee=await provision('sessions')
      const second=await login(employee.username)
      const third=await login(employee.username)
      const list=api=>rpc(api,'list_personal_sessions')
      const revoke=(api,target)=>rpc(api,'revoke_personal_sessions',{target})
      const [current,...others]=await list(employee.api)
      assert.equal(current.is_current,true)
      assert.equal(others.length,2)
      assert.ok(others.every(row=>!row.is_current && row.signed_in_at))
      assert.deepEqual(Object.keys(current).sort(),['id','is_current','last_refreshed_at','signed_in_at'])
      const outsiderSession=(await list(outsider.api))[0]
      assert.ok((await client().rpc('list_personal_sessions')).error)
      assert.ok((await client().rpc('revoke_personal_sessions')).error)
      assert.equal(await revoke(employee.api,outsiderSession.id),0)
      assert.equal((await list(outsider.api))[0].id,outsiderSession.id)
      assert.match((await employee.api.rpc('revoke_personal_sessions',{target:current.id})).error?.message ?? '',/current session/)
      assert.equal(await revoke(employee.api,(await list(second.api))[0].id),1)
      assert.deepEqual(await list(second.api),[])
      assert.ok((await second.api.rpc('revoke_personal_sessions')).error)
      assert.equal(await revoke(employee.api,null),1)
      assert.deepEqual(await list(third.api),[])
      assert.deepEqual(await ok(rows(third.api,'profiles')),[])
      assert.ok((await third.api.auth.refreshSession()).error)
      assert.deepEqual((await list(employee.api)).map(row=>row.id),[current.id])
      assert.equal(await revoke(employee.api,null),0)
      const logs=await ok(rows(service,'activity_logs').eq('actor_id',employee.id).eq('action','revoked other sessions'))
      assert.deepEqual(logs.map(log=>log.details),[{count:1},{count:1}])
      const history=await rpc(employee.api,'list_personal_account_activity')
      assert.deepEqual(history.map(row=>row.description),['Signed out of other sessions','Signed out of other sessions'])
      assert.deepEqual(await rpc(second.api,'list_personal_account_activity'),[])
    })
    await t.test('personal account history uses the affected account and exposes only allowlisted descriptions',async()=>{
      const target=await provision('accountactivity')
      const list=api=>rpc(api,'list_personal_account_activity')
      assert.ok((await client().rpc('list_personal_account_activity')).error)
      assert.deepEqual(await list(target.api),[])
      assert.ok((await target.api.rpc('list_personal_account_activity',{target:outsider.id})).error)
      const entry=(action,entity_id=target.id,entity='account')=>({
        action,entity_id,entity,actor_id:outsider.id,details:{internal:'fixture'},created_at:'2026-12-11T02:00:00Z',
      })
      const inserted=await ok(service.from('activity_logs').insert([
        ...Array.from({length:21},()=>entry('access')),
        entry('reset'),entry('unrecognized action'),entry('reset',outsider.id),entry('reset',target.id,'event'),
      ]).select('id,action,entity_id,entity'))
      const expected=inserted.filter(row=>row.entity==='account' && row.entity_id===target.id && row.action!=='unrecognized action')
        .map(row=>row.id).sort((a,b)=>b-a).slice(0,20)
      const history=await list(target.api)
      assert.deepEqual(history.map(row=>row.activity_id),expected)
      assert.deepEqual(Object.keys(history[0]).sort(),['activity_id','description','occurred_at'])
      assert.equal(history[0].description,'Password reset by an administrator')
      assert.equal(history[1].description,'Account access updated')
      assert.equal((await list(outsider.api)).length,1)
      assert.deepEqual(await list(member.api),[])
      assert.deepEqual(await ok(rows(target.api,'activity_logs').eq('entity_id',target.id)),[])
    })
    await t.test('health checks deny unauthenticated and non-Superadmin callers',async()=>{
      assert.ok((await client().rpc('administration_database_health')).error)
      assert.equal((await client().functions.invoke('accounts',{body:{action:'health'}})).error?.context?.status,401)
      assert.equal((await outsider.api.rpc('administration_database_health')).error?.code,'42501')
      assert.equal((await invoke({action:'health'},outsider.token)).status,403)
    })
    await t.test('activity log record types and entries inherit the existing log permissions',async()=>{
      assert.ok((await client().rpc('administration_activity_log_types')).error)
      assert.ok((await rows(client(),'activity_logs').limit(1)).error)
      assert.deepEqual(await rpc(member.api,'administration_activity_log_types'),[])
      assert.deepEqual(await ok(rows(member.api,'activity_logs').limit(1)),[])
      assert.ok((await member.api.from('activity_logs').insert({entity:'qa',action:'unauthorized'})).error)
    })
    await t.test('public office information exposes only display fields and cannot be changed by employees',async()=>{
      const anonymous=client()
      const publicOffice=await rpc(anonymous,'public_office_information')
      assert.deepEqual(Object.keys(publicOffice).sort(),['office_display_name','office_locality'])
      assert.ok(publicOffice.office_display_name && publicOffice.office_locality)
      assert.ok((await rows(anonymous,'app_settings')).error)
      const request={display_name:'Unauthorized name',locality:'Unauthorized locality',expected_revision:0}
      assert.ok((await anonymous.rpc('save_office_information',request)).error)
      assert.equal((await head.api.rpc('save_office_information',request)).error?.code,'42501')
      assert.ok((await head.api.from('app_settings').update({office_display_name:request.display_name}).eq('id',true)).error)
    })
    await t.test('employee training records are private, versioned, and managed by owners or directory editors',async()=>{
      const entry={employee:member.id,target:null,expected_updated_at:null,data:{kind:'certificate',title:'QA certificate',
        provider:'QA issuer',completed_on:'2026-10-10',expires_on:'2027-10-10',reference_number:'QA-123'}}
      const save=(api,args)=>api.rpc('save_employee_training_record',args)
      assert.equal((await save(head.api,entry)).error?.code,'42501')
      assert.ok((await save(outsider.api,{...entry,data:{...entry.data,expires_on:'2026-10-09'}})).error)
      const target=await ok(save(member.api,entry))
      const records=api=>ok(rows(api,'employee_training_records').eq('id',target))
      const [saved]=await records(member.api)
      assert.equal(saved.reference_number,'QA-123')
      assert.equal((await records(outsider.api)).length,1)
      assert.deepEqual(await records(head.api),[])
      assert.ok((await member.api.from('employee_training_records').update({title:'Unauthorized'}).eq('id',target)).error)
      const edit={...entry,target,expected_updated_at:saved.updated_at,data:{...entry.data,provider:'Updated issuer'}}
      assert.equal((await save(head.api,edit)).error?.code,'42501')
      assert.match((await save(head.api,{...edit,employee:head.id})).error?.message ?? '',/changed/)
      await ok(save(outsider.api,edit))
      assert.match((await save(outsider.api,{...edit,archive:true})).error?.message ?? '',/changed/)
      assert.match((await save(outsider.api,{...edit,employee:head.id})).error?.message ?? '',/changed/)
      const [current]=await records(member.api)
      assert.equal(current.provider,'Updated issuer')
      await ok(save(member.api,{...edit,expected_updated_at:current.updated_at,archive:true,data:{}}))
      assert.deepEqual(await records(member.api),[])
      assert.deepEqual(await records(outsider.api),[])
    })
    await t.test('report submission requires ownership and the latest revision and locks the saved content',async()=>{
      const period={from_date:'2026-08-01',to_date:'2026-08-31'}
      const content={summary:'QA saved draft'}
      const save=(api,expected_revision,draft=content)=>api.rpc('save_accomplishment_report',{...period,expected_revision,draft})
      const submit=(api,expected_revision)=>api.rpc('submit_accomplishment_report',{...period,expected_revision})
      assert.ok((await submit(head.api,1)).error)
      const draft=await ok(save(member.api,0))
      assert.equal(draft.status,'draft')
      assert.equal(draft.submitted_at,null)
      assert.ok((await submit(client(),draft.revision)).error)
      assert.ok((await submit(head.api,draft.revision)).error)
      assert.deepEqual(await ok(rows(head.api,'accomplishment_report_drafts').eq('owner_id',member.id)),[])
      assert.ok((await submit(member.api,draft.revision+1)).error)

      const [first,second]=await Promise.all([submit(member.api,draft.revision),submit(member.api,draft.revision)])
      assert.equal([first,second].filter(result=>!result.error).length,1)
      const submitted=(first.data ?? second.data)
      assert.equal(submitted.status,'submitted')
      assert.equal(submitted.revision,draft.revision+1)
      assert.ok(submitted.submitted_at)
      assert.deepEqual(submitted.content,content)
      assert.match((await save(member.api,submitted.revision,{summary:'Changed after submission'})).error?.message ?? '',/read-only/)
      assert.ok((await submit(member.api,submitted.revision)).error)
      assert.ok((await member.api.from('accomplishment_report_drafts').update({status:'draft'}).eq('owner_id',member.id)).error)
      assert.deepEqual((await ok(rows(member.api,'accomplishment_report_drafts').eq('period_start',period.from_date).single())).content,content)
    })
    await t.test('report review is scoped to the assigned eligible reviewer and current revision',async()=>{
      const period={from_date:'2026-09-01',to_date:'2026-09-30'}
      const alternate=await provision('reportreview',['reports:view'])
      const draft=await rpc(member.api,'save_accomplishment_report',{...period,draft:{summary:'QA private review'},expected_revision:0})
      const assign=(assigned_reviewer,expected_revision)=>member.api.rpc('assign_accomplishment_reviewer',{...period,assigned_reviewer,expected_revision})
      const start=(api,expected_revision)=>api.rpc('start_accomplishment_review',{...period,report_owner:member.id,expected_revision})
      const report=api=>ok(rows(api,'accomplishment_report_drafts').eq('owner_id',member.id).eq('period_start',period.from_date))
      const history=api=>ok(rows(api,'accomplishment_workflow_history').eq('owner_id',member.id).eq('period_start',period.from_date).order('revision'))
      assert.deepEqual(await history(member.api),[])
      assert.ok((await assign(head.id,draft.revision)).error)
      const submitted=await rpc(member.api,'submit_accomplishment_report',{...period,expected_revision:draft.revision})
      assert.deepEqual(await report(head.api),[])
      assert.deepEqual(await history(head.api),[])
      assert.ok((await assign(member.id,submitted.revision)).error)
      assert.ok((await assign(outsider.id,submitted.revision)).error)
      const assigned=await ok(assign(head.id,submitted.revision))
      const reviewHref='/reports?review='+member.id+'&from='+period.from_date+'&through='+period.to_date
      await expectNotification(head.api,'Accomplishment report assigned for review',reviewHref)
      assert.deepEqual(await ok(rows(alternate.api,'notifications').eq('href',reviewHref)),[])
      assert.equal((await report(head.api))[0].reviewer_id,head.id)
      assert.deepEqual(await report(alternate.api),[])
      assert.ok((await start(alternate.api,assigned.revision)).error)
      const reassigned=await ok(assign(alternate.id,assigned.revision))
      await expectNotification(alternate.api,'Accomplishment report assigned for review',reviewHref)
      assert.deepEqual(await report(head.api),[])
      assert.deepEqual(await history(head.api),[])
      const changes=await history(alternate.api)
      assert.deepEqual(changes.map(event=>event.action),['submitted','reviewer_assigned','reviewer_changed'])
      assert.equal(changes.at(-1).reviewer_name,'QA reportreview')
      assert.equal(changes.at(-1).actor_name,'QA member')
      assert.ok((await start(head.api,reassigned.revision)).error)
      assert.ok((await start(alternate.api,assigned.revision)).error)
      const competing=await Promise.all([start(alternate.api,reassigned.revision),start(alternate.api,reassigned.revision)])
      assert.equal(competing.filter(result=>!result.error).length,1)
      const [reviewing]=await report(member.api)
      assert.equal(reviewing.status,'under_review')
      assert.ok(reviewing.review_started_at)
      assert.deepEqual(reviewing.content,draft.content)
      assert.ok((await assign(head.id,reviewing.revision)).error)
      await ok(service.from('profiles').update({capabilities:[]}).eq('id',alternate.id))
      assert.deepEqual(await report(alternate.api),[])
      assert.deepEqual(await history(alternate.api),[])
      assert.deepEqual((await history(member.api)).map(event=>event.action),['submitted','reviewer_assigned','reviewer_changed','review_started'])
      assert.ok((await member.api.from('accomplishment_workflow_history').update({action:'approved'}).eq('owner_id',member.id)).error)
    })
    await t.test('report revision feedback is private and resubmission checks the saved revision',async()=>{
      const period={from_date:'2026-07-01',to_date:'2026-07-31'}
      const save=(expected_revision,draft)=>member.api.rpc('save_accomplishment_report',{...period,expected_revision,draft})
      const submit=(revision)=>member.api.rpc('submit_accomplishment_report',{...period,expected_revision:revision})
      const scope={...period,report_owner:member.id}
      const sendBack=(api,expected_revision,feedback)=>api.rpc('return_accomplishment_report',{...scope,expected_revision,feedback})
      const read=api=>ok(rows(api,'accomplishment_report_drafts').eq('owner_id',member.id).eq('period_start',period.from_date))
      const history=api=>ok(rows(api,'accomplishment_workflow_history').eq('owner_id',member.id).eq('period_start',period.from_date).order('revision'))
      const draft=await ok(save(0,{summary:'Original'}))
      const submitted=await ok(submit(draft.revision))
      const assigned=await rpc(member.api,'assign_accomplishment_reviewer',{...period,assigned_reviewer:head.id,expected_revision:submitted.revision})
      assert.ok((await sendBack(head.api,assigned.revision,'Too early')).error)
      await rpc(head.api,'start_accomplishment_review',{...scope,expected_revision:assigned.revision})
      const [reviewing]=await read(member.api)
      assert.ok((await sendBack(outsider.api,reviewing.revision,'Unauthorized')).error)
      assert.ok((await sendBack(member.api,reviewing.revision,'Unauthorized')).error)
      assert.ok((await sendBack(head.api,assigned.revision,'Stale')).error)
      assert.ok((await sendBack(head.api,reviewing.revision,' \t\n ')).error)
      const competing=await Promise.all([sendBack(head.api,reviewing.revision,'Clarify results'),sendBack(head.api,reviewing.revision,'Clarify results')])
      assert.equal(competing.filter(result=>!result.error).length,1)
      const [returned]=await read(member.api)
      assert.equal(returned.status,'returned')
      assert.ok(returned.returned_at)
      assert.equal(returned.revision_note,'Clarify results')
      const ownerHref='/reports?own_report=1&from='+period.from_date+'&through='+period.to_date
      const returnNotices=await ok(rows(member.api,'notifications').eq('href',ownerHref))
      assert.deepEqual(returnNotices.map(notice=>notice.title),['Accomplishment report returned for revision'])
      assert.deepEqual(await read(outsider.api),[])
      assert.deepEqual(await read(head.api),[])
      assert.deepEqual(await history(head.api),[])
      assert.ok((await save(reviewing.revision,{summary:'Stale'})).error)
      const revised=await ok(save(returned.revision,{summary:'Updated'}))
      assert.deepEqual(await read(head.api),[])
      assert.ok((await submit(returned.revision)).error)
      const resubmitted=await ok(submit(revised.revision))
      assert.equal(resubmitted.status,'submitted')
      assert.equal(resubmitted.reviewer_id,head.id)
      await expectNotification(head.api,'Accomplishment report resubmitted','/reports?review='+member.id+'&from='+period.from_date+'&through='+period.to_date)
      assert.equal((await read(head.api))[0].content.summary,'Updated')
      assert.ok((await save(resubmitted.revision,{summary:'Locked'})).error)
      await rpc(head.api,'start_accomplishment_review',{...scope,expected_revision:resubmitted.revision})
      const events=await history(head.api)
      assert.deepEqual(events.map(event=>event.action),['submitted','reviewer_assigned','review_started','returned','resubmitted','review_started'])
      assert.ok(events.every(event=>Date.parse(event.occurred_at)>0))
      assert.doesNotMatch(JSON.stringify(events),/Clarify results|Updated/)
    })
    await t.test('only the assigned reviewer can approve the current report revision',async()=>{
      const period={from_date:'2026-06-01',to_date:'2026-06-30'}
      const args={...period,report_owner:member.id}
      const other=await provision('otherapprover',['reports:view'])
      const approve=(api,revision)=>api.rpc('approve_accomplishment_report',{...args,expected_revision:revision})
      const read=api=>ok(rows(api,'accomplishment_report_drafts').eq('owner_id',member.id).eq('period_start',period.from_date))
      const content={summary:'Reviewed results'}
      const draft=await rpc(member.api,'save_accomplishment_report',{...period,draft:content,expected_revision:0})
      const submitted=await rpc(member.api,'submit_accomplishment_report',{...period,expected_revision:draft.revision})
      const assigned=await rpc(member.api,'assign_accomplishment_reviewer',{...period,assigned_reviewer:head.id,expected_revision:submitted.revision})
      assert.ok((await approve(head.api,assigned.revision)).error)
      await rpc(head.api,'start_accomplishment_review',{...args,expected_revision:assigned.revision})
      const [reviewing]=await read(member.api)
      assert.ok((await approve(head.api,assigned.revision)).error)
      for (const api of [member.api,outsider.api,other.api,client()]) assert.ok((await approve(api,reviewing.revision)).error)
      const competing=await Promise.all([approve(head.api,reviewing.revision),approve(head.api,reviewing.revision)])
      assert.equal(competing.filter(result=>!result.error).length,1)
      const [approved]=await read(member.api)
      assert.equal(approved.status,'approved')
      const approvedNotices=await ok(rows(member.api,'notifications')
        .eq('href','/reports?own_report=1&from='+period.from_date+'&through='+period.to_date))
      assert.deepEqual(approvedNotices.map(notice=>notice.title),['Accomplishment report approved'])
      assert.equal(approved.revision,reviewing.revision+1)
      assert.ok(Date.parse(approved.approved_at)>=Date.parse(reviewing.review_started_at))
      assert.deepEqual(approved.content,content)
      assert.equal((await read(head.api))[0].approved_at,approved.approved_at)
      assert.deepEqual(await read(other.api),[])
      assert.ok((await member.api.rpc('save_accomplishment_report',{...period,draft:{},expected_revision:approved.revision})).error)
      assert.ok((await member.api.rpc('submit_accomplishment_report',{...period,expected_revision:approved.revision})).error)
      assert.ok((await head.api.rpc('return_accomplishment_report',{...args,expected_revision:approved.revision,feedback:'Too late'})).error)
      assert.ok((await approve(head.api,approved.revision)).error)
      const history=await ok(rows(head.api,'accomplishment_workflow_history').eq('owner_id',member.id).eq('period_start',period.from_date).order('revision'))
      assert.deepEqual(history.map(event=>event.action),['submitted','reviewer_assigned','review_started','approved'])
      assert.equal(history.at(-1).revision,approved.revision)
    })
    await t.test('employee schedule and accomplishments retain viewer access controls',async()=>{
      const day='2026-10-12'
      const input={title:'QA employee schedule',category_id:'activity',starts_at:day+'T09:00:00+08:00',visibility:'selected'}
      const event=await rpc(head.api,'save_event',{target:null,data:input,attendees:[member.id]})
      const invitations=api=>ok(api.from('event_attendees').select('event_id').eq('user_id',member.id).eq('event_id',event))
      assert.equal((await invitations(member.api)).length,1)
      assert.equal((await invitations(head.api)).length,1)
      assert.deepEqual(await invitations(outsider.api),[])
      const project=await rpc(head.api,'create_project',{data:{title:'QA profile accomplishment'},members:[member.id]})
      const task=await rpc(head.api,'create_project_activity',{data:{title:'QA verified profile work',engagement_id:project},assignees:[member.id]})
      await rpc(member.api,'transition_task',{target:task,next_status:'in_progress'})
      await rpc(member.api,'transition_task',{target:task,next_status:'completed',completed_date:day})
      const accomplishments=api=>ok(api.rpc('accomplishment_draft',{staff_id:member.id,from_date:day,to_date:day})
        .select('task_title,engagement_code,approved_on,completed_on'))
      assert.ok((await accomplishments(member.api)).some(row=>row.task_title==='QA verified profile work'))
      assert.ok((await accomplishments(head.api)).some(row=>row.task_title==='QA verified profile work'))
      assert.deepEqual(await accomplishments(outsider.api),[])
    })
    await t.test('employee profile work lists use the viewer permissions on source records',async()=>{
      const project=await rpc(head.api,'create_project',{data:{title:'QA profile project'},members:[member.id]})
      const audit=await rpc(head.api,'create_engagement',{data:{title:'QA profile audit',code:prefix+'-profile',
        audited_office:'QA office',lead_id:head.id},members:[member.id]})
      const assigned=await rpc(head.api,'create_project_activity',{data:{title:'QA profile assignment',engagement_id:project},assignees:[member.id]})
      const taskRows=api=>ok(api.from('task_assignees').select('tasks!inner(id,title)').eq('user_id',member.id).eq('task_id',assigned))
      const workspaceRows=api=>ok(api.from('audit_engagement_members').select('audit_engagements!inner(id,kind)')
        .eq('user_id',member.id).in('engagement_id',[project,audit]))
      assert.equal((await taskRows(head.api))[0].tasks.id,assigned)
      assert.equal((await taskRows(member.api)).length,1)
      assert.deepEqual(await taskRows(outsider.api),[])
      assert.deepEqual(await workspaceRows(outsider.api),[])
      assert.deepEqual((await workspaceRows(head.api)).map(row=>row.audit_engagements.kind).sort(),['audit','project'])
      assert.deepEqual((await workspaceRows(member.api)).map(row=>row.audit_engagements.kind).sort(),['audit','project'])
    })
    await t.test('employee directory enforces editor permissions and rejects circular reporting lines',async()=>{
      const changes={target:member.id,supervisor:head.id,unit:'QA Administrative Division',position_name:'QA analyst',
        classification:'QA staff',contact:'QA extension',expected_updated_at:null}
      const save=(api,input)=>api.rpc('save_employee_directory_details',input)
      assert.match((await save(member.api,changes)).error?.message ?? '',/Permission denied/)
      assert.ok((await client().rpc('employee_directory')).error)
      assert.ok((await rows(member.api,'employee_directory_details')).error)
      await ok(save(outsider.api,changes))
      const employee=async()=>((await rpc(member.api,'employee_directory')).find(person=>person.id===member.id))
      const saved=await employee()
      assert.equal(saved.supervisor_id,head.id)
      assert.equal(saved.division,changes.unit)
      assert.equal(saved.office_contact,changes.contact)
      assert.equal('username' in saved,false)
      assert.match((await save(outsider.api,{...changes,unit:'Stale'})).error?.message ?? '',/details changed/)
      assert.match((await save(outsider.api,{...changes,target:head.id,supervisor:member.id})).error?.message ?? '',/circular/)
      assert.match((await save(outsider.api,{...changes,supervisor:member.id,expected_updated_at:saved.updated_at})).error?.message ?? '',/circular/)
      await ok(save(outsider.api,{...changes,supervisor:null,expected_updated_at:saved.updated_at}))
      const revision=(await employee()).updated_at
      const competing=await Promise.all([
        save(outsider.api,{...changes,expected_updated_at:revision}),
        save(outsider.api,{...changes,target:head.id,supervisor:member.id}),
      ])
      assert.equal(competing.filter(result=>!result.error).length,1)
      assert.match(competing.find(result=>result.error).error.message,/circular/)
    })
    await t.test('project archival preserves work and blocks planning until restored',async()=>{
      const project=await rpc(head.api,'create_project',{data:{title:'QA archived portfolio'},members:[member.id]})
      const archive={project,archive:true,expected_archived_at:null}
      const activity=title=>head.api.rpc('create_project_activity',{data:{title,engagement_id:project},assignees:[member.id]})
      const first=await ok(activity('QA preserved activity'))
      const second=await ok(activity('QA dependency activity'))
      const milestone={project,target:null,expected_updated_at:null,milestone_title:'QA preserved milestone',
        milestone_description:'',due_date:'2027-02-05',completed:false}
      const point=await rpc(head.api,'save_project_milestone',milestone)
      assert.match((await member.api.rpc('set_project_archived',archive)).error?.message ?? '',/Permission denied/)
      assert.match((await outsider.api.rpc('set_project_archived',archive)).error?.message ?? '',/Permission denied/)
      await rpc(head.api,'set_project_archived',archive)
      const [archived]=await ok(rows(member.api,'audit_engagements').eq('id',project))
      assert.ok(archived.archived_at)
      assert.match((await head.api.rpc('set_project_archived',{...archive,archive:false})).error?.message ?? '',/status changed/)
      assert.match((await activity('QA blocked activity')).error?.message ?? '',/Restore the project/)
      assert.match((await head.api.rpc('create_task',{data:{title:'Blocked direct task',engagement_id:project},assignees:[member.id]})).error?.message ?? '',/Restore the project/)
      assert.match((await head.api.rpc('save_project_milestone',milestone)).error?.message ?? '',/Restore the project/)
      assert.match((await head.api.rpc('set_task_dependency',{target:second,prerequisite:first})).error?.message ?? '',/Restore the project/)
      assert.match((await head.api.rpc('set_project_workflow_status',{project,next_status:'planning',expected_status:null})).error?.message ?? '',/Restore the project/)
      assert.equal((await ok(rows(member.api,'project_milestones').eq('id',point))).length,1)
      await rpc(member.api,'transition_task',{target:first,next_status:'in_progress'})
      await rpc(member.api,'transition_task',{target:first,next_status:'completed'})
      await rpc(head.api,'set_project_archived',{...archive,archive:false,expected_archived_at:archived.archived_at})
      assert.ok(await ok(activity('QA restored activity')))
      assert.equal((await ok(rows(member.api,'audit_engagements').eq('id',project)))[0].archived_at,null)
      assert.equal((await ok(rows(member.api,'tasks').eq('id',first)))[0].status,'completed')
    })
    await t.test('task reminders respect dates, permissions, preferences and deduplication',async()=>{
      const {DateTime}=await import('luxon')
      const today=DateTime.now().setZone('Asia/Manila').startOf('day')
      const date=offset=>today.plus({days:offset}).toISODate()
      const preference=(category,enabled)=>rpc(member.api,'set_notification_preference',{category,enabled})
      const reminders=(api,id)=>ok(rows(api,'notifications').like('dedupe_key','task-reminder:'+id+':%'))
      const create=(title,offset)=>rpc(head.api,'create_task',{data:{
        title:'QA reminder '+title,reviewer_id:head.id,due_on:date(offset),
      },assignees:[member.id]})
      const upcoming=await create('upcoming',1)
      const overdue=await create('overdue',-1)
      const outside=await create('outside window',-2)
      const inactive=await create('cancelled',0)
      const held=await create('held',0)
      const reviewed=await create('awaiting review',0)
      await rpc(head.api,'transition_task',{target:inactive,next_status:'cancelled'})
      await rpc(head.api,'transition_task',{target:held,next_status:'on_hold'})
      await rpc(member.api,'transition_task',{target:reviewed,next_status:'in_progress'})
      await rpc(member.api,'transition_task',{target:reviewed,next_status:'submitted'})
      const project=await rpc(head.api,'create_project',{data:{title:'QA reminder project'},members:[member.id]})
      const addActivity=title=>rpc(head.api,'create_project_activity',{data:{title,engagement_id:project,due_on:date(0)},assignees:[member.id]})
      const linked=await addActivity('QA linked activity')
      const restrictedProject=await rpc(head.api,'create_project',{data:{title:'QA restricted reminder'},members:[member.id]})
      const lost=await rpc(head.api,'create_project_activity',{data:{title:'QA lost workspace',engagement_id:restrictedProject,due_on:date(0)},assignees:[member.id]})
      sql('delete from public.audit_engagement_members where engagement_id='+uid(restrictedProject)+' and user_id='+uid(member.id))
      assert.ok((await member.api.rpc('deliver_task_reminders')).error)
      try {
        await preference('task_reminders',false)
        await rpc(service,'deliver_task_reminders')
        assert.deepEqual(await reminders(member.api,upcoming),[])
        await expectNotification(member.api,'New task assignment','/tasks?task='+upcoming)
        await preference('task_updates',false)
        await preference('task_reminders',true)
        await Promise.all([rpc(service,'deliver_task_reminders'),rpc(service,'deliver_task_reminders')])
        const [alert]=await reminders(member.api,upcoming)
        assert.equal(alert.title,'Task deadline approaching')
        assert.equal(alert.href,'/tasks?task='+upcoming)
        assert.equal((await reminders(member.api,upcoming)).length,1)
        assert.equal((await reminders(member.api,overdue))[0].title,'Task overdue')
        assert.equal((await reminders(member.api,linked))[0].href,'/projects/'+project+'?activity='+linked)
        for (const id of [outside,inactive,held,reviewed,lost]) assert.deepEqual(await reminders(member.api,id),[])
        assert.deepEqual(await reminders(outsider.api,upcoming),[])
        assert.deepEqual(await reminders(head.api,upcoming),[])
      } finally {
        await preference('task_reminders',true)
        await preference('task_updates',true)
      }
    })
    await t.test('recurring tasks generate one assignment per date and stop safely',async()=>{
      const {DateTime}=await import('luxon')
      const today=DateTime.now().setZone('Asia/Manila').startOf('day')
      const args={request_id:randomUUID(),data:{title:'QA recurring '+prefix,reviewer_id:head.id,estimated_minutes:45,
        starts_on:today.toISODate(),due_on:today.plus({days:2}).toISODate()},
        assignees:[member.id],cadence:'weekly',final_day:today.plus({days:14}).toISODate()}
      assert.ok((await member.api.rpc('schedule_recurring_task',args)).error)
      await Promise.all([rpc(head.api,'schedule_recurring_task',args),rpc(head.api,'schedule_recurring_task',args)])
      const generated=()=>ok(rows(member.api,'tasks').eq('title',args.data.title).order('starts_on'))
      assert.equal((await generated()).length,1)
      const [first]=await generated()
      assert.equal(first.due_on,args.data.due_on)
      assert.equal(first.creator_id,head.id)
      await expectNotification(member.api,'New task assignment','/tasks?task='+first.id)
      assert.deepEqual(await ok(rows(member.api,'task_series').eq('id',args.request_id)),[])
      assert.ok((await member.api.rpc('stop_recurring_task',{target:args.request_id})).error)
      assert.ok((await head.api.rpc('generate_due_task_occurrences')).error)
      const [schedule]=await ok(rows(head.api,'task_series').eq('id',args.request_id))
      assert.equal(schedule.next_on,today.plus({days:7}).toISODate())

      const old=today.minus({days:7}).toISODate()
      sql("update public.task_series set first_on='"+old+"',next_on='"+today.toISODate()+"' where id="+uid(args.request_id))
      await Promise.all([rpc(service,'generate_due_task_occurrences'),rpc(service,'generate_due_task_occurrences')])
      assert.equal((await generated()).length,1)
      const [advanced]=await ok(rows(head.api,'task_series').eq('id',args.request_id))
      assert.equal(advanced.next_on,today.plus({days:7}).toISODate())
      const yesterday=today.minus({days:1}).toISODate()
      sql("update public.task_series set first_on='"+today.minus({days:15}).toISODate()+"',next_on='"+yesterday+"' where id="+uid(args.request_id))
      await Promise.all([rpc(service,'generate_due_task_occurrences'),rpc(service,'generate_due_task_occurrences')])
      const tasks=await generated()
      assert.equal(tasks.length,2)
      assert.equal(tasks[0].starts_on,yesterday)
      assert.equal(tasks[0].due_on,today.plus({days:1}).toISODate())
      assert.deepEqual(tasks.map(task=>task.estimated_minutes),[45,45])
      await rpc(head.api,'stop_recurring_task',{target:args.request_id})
      assert.ok((await ok(rows(head.api,'task_series').eq('id',args.request_id)))[0].stopped_at)
      await rpc(service,'generate_due_task_occurrences')
      assert.equal((await generated()).length,2)
    })
    await t.test('standalone task templates copy reusable fields and stay private',async()=>{
      const source_task=await rpc(head.api,'create_task',{
        data:{title:'QA reusable task',description:'Reusable instructions',priority:'high',reviewer_id:head.id,
          starts_on:'2026-11-01',due_on:'2026-11-04'},assignees:[member.id],
      })
      const data={source_task,template_name:'QA standalone template'}
      assert.match((await member.api.rpc('save_task_template',data)).error?.message ?? '',/Permission denied/)
      const template=await rpc(head.api,'save_task_template',data)
      const [saved]=await ok(rows(head.api,'task_templates').eq('id',template))
      assert.equal(saved.duration_days,3)
      assert.equal(saved.title,'QA reusable task')
      assert.equal(saved.description,'Reusable instructions')
      assert.equal(saved.priority,'high')
      assert.deepEqual(await ok(rows(member.api,'task_templates').eq('id',template)),[])
      assert.match((await head.api.rpc('save_task_template',{...data,template_name:data.template_name.toUpperCase()})).error?.message ?? '',/already have/)
      assert.ok((await outsider.api.rpc('archive_task_template',{template})).error)
      const project=await rpc(head.api,'create_project',{data:{title:'QA template scope'},members:[member.id]})
      const activity=await rpc(head.api,'create_project_activity',{data:{title:'QA activity',engagement_id:project},assignees:[member.id]})
      assert.match((await head.api.rpc('save_task_template',{...data,source_task:activity})).error?.message ?? '',/standalone/)
      await rpc(head.api,'archive_task_template',{template})
      assert.ok((await ok(rows(head.api,'task_templates').eq('id',template)))[0].archived_at)
      assert.equal((await ok(rows(head.api,'tasks').eq('id',source_task)))[0].title,saved.title)
    })
    await t.test('project templates are private and instantiate fresh, shifted records and dependencies',async()=>{
      const source=await rpc(head.api,'create_project',{data:{title:'QA template source',planned_start:'2026-11-01',planned_end:'2026-11-15'},members:[member.id]})
      const activity=(title,extra={})=>rpc(head.api,'create_project_activity',{
        data:{title,engagement_id:source,starts_on:'2026-11-02',due_on:'2026-11-04',...extra},assignees:[member.id],
      })
      const first=await activity('Prepare')
      const second=await activity('Check',{parent_id:first,reviewer_id:head.id})
      await rpc(head.api,'set_task_dependency',{target:second,prerequisite:first})
      await rpc(head.api,'save_project_milestone',{project:source,target:null,expected_updated_at:null,
        milestone_title:'QA checkpoint',milestone_description:'Expected outcome',due_date:'2026-11-07',completed:true})
      await rpc(member.api,'transition_task',{target:first,next_status:'in_progress'})
      await rpc(member.api,'transition_task',{target:first,next_status:'completed'})
      const name='QA reusable project'
      const template=await rpc(head.api,'save_project_template',{project:source,template_name:name})
      assert.deepEqual(await ok(rows(member.api,'project_templates').eq('id',template)),[])
      assert.match((await head.api.rpc('save_project_template',{project:source,template_name:name})).error?.message ?? '',/already have/)
      const args={template,data:{title:'QA template copy',planned_start:'2027-01-01'},members:[member.id],assignee:member.id,reviewer:head.id}
      assert.ok((await member.api.rpc('create_project_from_template',args)).error)
      assert.match((await head.api.rpc('create_project_from_template',{...args,reviewer:member.id})).error?.message ?? '',/different/)
      assert.deepEqual(await ok(rows(head.api,'audit_engagements').eq('title',args.data.title)),[])
      const project=await rpc(head.api,'create_project_from_template',args)
      const [created]=await ok(rows(head.api,'audit_engagements').eq('id',project))
      assert.equal(created.planned_end,'2027-01-15')
      const tasks=await ok(rows(member.api,'tasks').eq('engagement_id',project))
      const prepare=tasks.find(task=>task.title==='Prepare'), check=tasks.find(task=>task.title==='Check')
      assert.notEqual(prepare.id,first)
      assert.equal(prepare.status,'todo')
      assert.equal(check.parent_id,prepare.id)
      assert.equal(check.due_on,'2027-01-04')
      assert.equal(check.reviewer_id,head.id)
      const [dependency]=await rpc(member.api,'project_task_dependencies',{project})
      assert.equal(dependency.prerequisite_id,prepare.id)
      const [milestone]=await ok(rows(member.api,'project_milestones').eq('project_id',project))
      assert.equal(milestone.due_on,'2027-01-07')
      assert.equal(milestone.completed_at,null)
      await rpc(head.api,'archive_project_template',{template})
      assert.match((await head.api.rpc('create_project_from_template',args)).error?.message ?? '',/Template unavailable/)
    })
    await t.test('workflow settings and stage transitions preserve permissions and review requirements',async()=>{
      const [settings]=await ok(rows(member.api,'workflow_settings'))
      const configuration={task_names:{assigned:'Allocated'},project_names:{planning:'Scoping'},initial_status:'assigned',expected_updated_at:settings.updated_at}
      assert.match((await member.api.rpc('save_workflow_settings',configuration)).error?.message ?? '',/Permission denied/)
      sql(`
        begin;
        update public.profiles set active=false where system_role='admin' and admin_slot=1;
        update public.profiles set system_role='admin',admin_slot=1 where id=${uid(head.id)};
        select id as test_session from auth.sessions where user_id=${uid(head.id)} order by created_at desc limit 1 \\gset
        select set_config('request.jwt.claims',json_build_object('sub','${head.id}','session_id',:'test_session')::text,true);
        set local role authenticated;
        do $workflow$ declare revision timestamptz; created uuid;
        begin
          select updated_at into revision from public.workflow_settings;
          perform public.save_workflow_settings('{"assigned":"Allocated"}','{"planning":"Scoping"}','assigned',revision);
          created := public.create_task(jsonb_build_object('title','QA workflow default','reviewer_id','${head.id}'),array[${uid(member.id)}]);
          if not exists(select from public.tasks where id=created and status='assigned') or
            not exists(select from public.task_activity where task_id=created and status='assigned') then
            raise exception 'Assigned default was not used';
          end if;
          begin
            perform public.save_workflow_settings('{}','{}','todo',revision);
            raise exception 'Stale workflow edit succeeded';
          exception when raise_exception then
            if sqlerrm not like 'Workflow settings changed%' then raise; end if;
          end;
        end $workflow$;
        rollback;
      `)
      const project=await rpc(head.api,'create_project',{data:{title:'QA workflow project'},members:[member.id]})
      const stage={project,next_status:'planning',expected_status:null}
      assert.match((await member.api.rpc('set_project_workflow_status',stage)).error?.message ?? '',/Permission denied/)
      await rpc(head.api,'set_project_workflow_status',stage)
      assert.match((await head.api.rpc('set_project_workflow_status',{...stage,next_status:'completed'})).error?.message ?? '',/status changed/)
      assert.equal((await ok(rows(member.api,'audit_engagements').eq('id',project)))[0].workflow_status,'planning')
      await rpc(head.api,'set_project_workflow_status',{project,next_status:null,expected_status:'planning'})

      const create=title=>rpc(head.api,'create_project_activity',{data:{title,engagement_id:project,reviewer_id:head.id},assignees:[member.id]})
      const target=await create('QA workflow review')
      const move=(api,next_status,note_text=null)=>api.rpc('transition_task',{target,next_status,note_text})
      assert.ok((await move(member.api,'on_hold')).error)
      await ok(move(head.api,'on_hold'))
      assert.ok((await move(member.api,'in_progress')).error)
      await ok(move(head.api,'todo'))
      await ok(move(member.api,'in_progress'))
      await ok(move(member.api,'submitted'))
      assert.ok((await move(member.api,'under_review')).error)
      await ok(move(head.api,'under_review'))
      assert.match((await move(head.api,'needs_revision')).error?.message ?? '',/review comment/)
      await ok(move(head.api,'needs_revision','Add the supporting office record.'))
      await ok(move(member.api,'in_progress'))
      await ok(move(member.api,'submitted'))
      await ok(move(head.api,'completed'))
      assert.ok((await move(head.api,'cancelled')).error)
      const cancelled=await create('QA workflow cancelled')
      await rpc(head.api,'transition_task',{target:cancelled,next_status:'cancelled'})
      assert.equal((await ok(rows(member.api,'tasks').eq('id',cancelled)))[0].status,'cancelled')
    })
    await t.test('project dependencies block work, reject cycles and serialize concurrent changes',async()=>{
      const createProject=title=>rpc(head.api,'create_project',{data:{title},members:[member.id]})
      const project=await createProject('QA dependency project')
      const other=await createProject('QA separate project')
      const activity=(workspace,title)=>rpc(head.api,'create_project_activity',{
        data:{title,engagement_id:workspace},assignees:[member.id],
      })
      const [first,second,third,unrelated]=await Promise.all([
        activity(project,'First'),activity(project,'Second'),activity(project,'Third'),activity(other,'Unrelated'),
      ])
      const set=(api,target,prerequisite,remove=false)=>api.rpc('set_task_dependency',{target,prerequisite,remove})
      assert.match((await set(member.api,second,first)).error?.message ?? '',/Permission denied/)
      assert.match((await set(head.api,second,unrelated)).error?.message ?? '',/same project/)
      assert.match((await set(head.api,first,first)).error?.message ?? '',/circular/)
      await ok(set(head.api,second,first))
      await ok(set(head.api,third,second))
      assert.match((await set(head.api,first,third)).error?.message ?? '',/circular/)
      const transition=(target,next_status)=>member.api.rpc('transition_task',{target,next_status})
      assert.match((await transition(second,'in_progress')).error?.message ?? '',/prerequisite/)
      await ok(transition(first,'in_progress'))
      await ok(transition(first,'completed'))
      await ok(transition(second,'in_progress'))
      assert.match((await set(head.api,second,third)).error?.message ?? '',/circular/)
      const deps=await rpc(member.api,'project_task_dependencies',{project})
      assert.equal(deps.find(item=>item.task_id===second).status,'completed')
      assert.deepEqual(await rpc(outsider.api,'project_task_dependencies',{project}),[])
      await ok(set(head.api,third,second,true))
      const [left,right]=await Promise.all([activity(project,'Left'),activity(project,'Right')])
      const competing=await Promise.all([set(head.api,left,right),set(head.api,right,left)])
      assert.equal(competing.filter(result=>!result.error).length,1)
      assert.match(competing.find(result=>result.error).error.message,/circular/)
    })
    await t.test('audit milestones enforce engagement membership, role and version checks',async()=>{
      const audit=await rpc(head.api,'create_engagement',{data:{title:'QA audit milestones',code:prefix+'-milestones',
        audited_office:'QA office',lead_id:head.id},members:[member.id]})
      const project=await rpc(head.api,'create_project',{data:{title:'QA separate milestone project'},members:[member.id]})
      const data={engagement:audit,target:null,expected_updated_at:null,milestone_title:'QA audit checkpoint',
        milestone_description:'QA fieldwork output',due_date:'2027-02-10',completed:false}
      const save=(api,args=data)=>api.rpc('save_audit_milestone',args)
      assert.match((await save(member.api)).error?.message ?? '',/Permission denied/)
      assert.match((await save(outsider.api)).error?.message ?? '',/Permission denied/)
      assert.match((await save(head.api,{...data,engagement:project})).error?.message ?? '',/Permission denied/)
      const target=await ok(save(head.api))
      const list=api=>ok(rows(api,'audit_milestones').eq('id',target))
      assert.deepEqual(await list(outsider.api),[])
      const [initial]=await list(member.api)
      assert.equal(initial.engagement_id,audit)
      assert.equal(initial.due_on,data.due_date)
      await ok(save(head.api,{...data,target,expected_updated_at:initial.updated_at,completed:true}))
      assert.match((await save(head.api,{...data,target,expected_updated_at:initial.updated_at,remove:true})).error?.message ?? '',/milestone changed/)
      const [complete]=await list(member.api)
      assert.ok(complete.completed_at)
      assert.equal((await ok(rows(member.api,'project_milestones').eq('id',target))).length,0)
      await ok(save(head.api,{...data,target,expected_updated_at:complete.updated_at,remove:true}))
      assert.deepEqual(await list(member.api),[])
    })
    await t.test('audit schedule sources preserve event, occurrence and task visibility',async()=>{
      const audit=await rpc(head.api,'create_engagement',{data:{title:'QA audit schedule',code:prefix+'-schedule',
        audited_office:'QA office',lead_id:head.id},members:[member.id]})
      const starts='2027-02-12T09:00:00+08:00'
      const event=await ok(service.from('calendar_events').insert({title:'QA audit calendar',category_id:'activity',
        starts_at:starts,rrule:'FREQ=DAILY;COUNT=1',owner_id:head.id,engagement_id:audit,visibility:'engagement'}).select('id').single())
      await ok(service.from('event_exceptions').insert({event_id:event.id,occurrence_at:starts,cancelled:true}))
      const task=await ok(service.from('tasks').insert({title:'QA confidential audit deadline',engagement_id:audit,
        creator_id:head.id,due_on:'2027-02-12'}).select('id').single())
      const events=api=>ok(rows(api,'calendar_events').eq('engagement_id',audit))
      const exceptions=api=>ok(api.from('event_exceptions').select('*,calendar_events!inner(engagement_id)')
        .eq('calendar_events.engagement_id',audit))
      assert.equal((await events(member.api))[0]?.id,event.id)
      assert.equal((await exceptions(member.api))[0]?.cancelled,true)
      assert.deepEqual(await events(outsider.api),[])
      assert.deepEqual(await exceptions(outsider.api),[])
      assert.deepEqual(await ok(rows(member.api,'tasks').eq('engagement_id',audit)),[])
      assert.equal((await ok(rows(head.api,'tasks').eq('engagement_id',audit)))[0]?.id,task.id)
      await rpc(head.api,'set_engagement_members',{target:audit,members:[]})
      assert.deepEqual(await events(member.api),[])
      assert.deepEqual(await exceptions(member.api),[])
    })
    await t.test('audit workload joins only assignments the viewer can read',async()=>{
      const audit=await rpc(head.api,'create_engagement',{data:{title:'QA audit workload',code:prefix+'-workload',
        audited_office:'QA office',lead_id:head.id},members:[member.id]})
      const add=async title=>await ok(service.from('tasks').insert({title,creator_id:head.id,engagement_id:audit})
        .select('id').single())
      const shared=await add('QA shared workload')
      const restricted=await add('QA restricted workload')
      await ok(service.from('task_assignees').insert([
        {task_id:shared.id,user_id:head.id},{task_id:shared.id,user_id:member.id},{task_id:restricted.id,user_id:head.id},
      ]))
      const assignments=api=>ok(api.from('task_assignees').select('user_id,tasks!inner(id,title,status,due_on)')
        .eq('tasks.engagement_id',audit).order('task_id').order('user_id'))
      assert.equal((await assignments(head.api)).length,3)
      const visible=await assignments(member.api)
      assert.equal(visible.length,2)
      assert.ok(visible.every(assignment=>assignment.tasks.id===shared.id))
      assert.deepEqual(await assignments(outsider.api),[])
      await rpc(head.api,'set_engagement_members',{target:audit,members:[]})
      assert.deepEqual(await assignments(member.api),[])
    })
    await t.test('project milestone writes are scoped, versioned and visible to current members',async()=>{
      const project=await rpc(head.api,'create_project',{data:{title:'QA milestone project'},members:[member.id]})
      const data={project,target:null,expected_updated_at:null,milestone_title:'QA fieldwork',milestone_description:'Checkpoint',
        due_date:'2027-02-05',completed:false}
      assert.match((await outsider.api.rpc('save_project_milestone',data)).error?.message ?? '',/Permission denied/)
      assert.match((await member.api.rpc('save_project_milestone',data)).error?.message ?? '',/Permission denied/)
      const target=await rpc(head.api,'save_project_milestone',data)
      const list=api=>ok(rows(api,'project_milestones').eq('id',target))
      assert.deepEqual(await list(outsider.api),[])
      const [initial]=await list(member.api)
      assert.equal(initial.completed_at,null)
      assert.equal(initial.due_on,data.due_date)
      assert.ok((await member.api.from('project_milestones').update({title:'Unauthorized'}).eq('id',target)).error)
      const changes={...data,target,expected_updated_at:initial.updated_at,completed:true}
      await rpc(head.api,'save_project_milestone',changes)
      const [complete]=await list(member.api)
      assert.ok(complete.completed_at)
      assert.match((await head.api.rpc('save_project_milestone',{...changes,remove:true})).error?.message ?? '',/milestone changed/)
      await rpc(head.api,'save_project_milestone',{...changes,expected_updated_at:complete.updated_at,completed:false})
      const [reopened]=await list(member.api)
      assert.equal(reopened.completed_at,null)
      await rpc(head.api,'save_project_milestone',{...changes,expected_updated_at:reopened.updated_at,remove:true})
      assert.deepEqual(await list(member.api),[])
    })
    await t.test('projects show activity progress to their team and assign activities to multiple employees', async () => {
      const second = await provision('projectworker')
      const observer = await provision('projectwatcher')
      const project = await rpc(head.api, 'create_project', {
        data: { title: 'QA remediation project', planned_start: '2026-10-01', planned_end: '2026-10-31' },
        members: [observer.id],
      })
      const data = { title: 'Test sample controls', engagement_id: project, reviewer_id: head.id, starts_on: '2026-10-05', due_on: '2026-10-09' }
      assert.ok((await outsider.api.rpc('create_project_activity', { data, assignees: [outsider.id] })).error)
      const activity = await rpc(head.api, 'create_project_activity', { data, assignees: [member.id, second.id] })
      await expectNotification(member.api,'New task assignment','/projects/'+project+'?activity='+activity)
      const reviewers = await rpc(head.api, 'project_reviewers', { project_id: project })
      assert.ok(reviewers.some(row => row.id === head.id))
      assert.ok(!reviewers.some(row => row.id === member.id))
      for (const assignee of [member, second]) {
        const [visible] = await rpc(assignee.api, 'project_activities', { project_id: project })
        assert.equal(visible.id, activity)
        assert.equal(visible.can_open, true)
        assert.deepEqual(new Set(visible.assignees), new Set([member.id, second.id]))
      }
      const [shared] = await rpc(observer.api, 'project_activities', { project_id: project })
      assert.equal(shared.can_open, false)
      assert.deepEqual(await ok(rows(observer.api, 'tasks').eq('id', activity)), [])
      assert.deepEqual(await rpc(outsider.api, 'project_activities', { project_id: project }), [])
      await rpc(second.api, 'transition_task', { target: activity, next_status: 'in_progress' })
      const [updated] = await rpc(observer.api, 'project_activities', { project_id: project })
      assert.equal(updated.status, 'in_progress')
      const reviewedActivity = await rpc(head.api, 'create_project_activity', {
        data: { ...data, title: 'Review with a colleague', reviewer_id: outsider.id }, assignees: [member.id],
      })
      await rpc(member.api, 'transition_task', { target: reviewedActivity, next_status: 'in_progress' })
      assert.ok((await member.api.rpc('transition_task', { target: reviewedActivity, next_status: 'completed' })).error)
      await rpc(member.api, 'transition_task', { target: reviewedActivity, next_status: 'submitted', completed_date: '2026-10-09' })
      const reviewHref='/projects/'+project+'?activity='+reviewedActivity
      await expectNotification(outsider.api,'Task ready for review',reviewHref)
      await rpc(outsider.api, 'transition_task', { target: reviewedActivity, next_status: 'completed' })
      await expectNotification(member.api,'Your task was reviewed',reviewHref)
      assert.equal((await ok(rows(member.api, 'tasks').eq('id', reviewedActivity)))[0].reviewed_by, outsider.id)

      const getAlert = (api, title) => ok(rows(api,'notifications').eq('href',reviewHref).eq('title',title).single())
      const reviewAlert = await getAlert(outsider.api, 'Task ready for review')
      const reviewedAlert = await getAlert(member.api, 'Your task was reviewed')
      await rpc(member.api, 'mark_notification_read', { target: reviewAlert.id })
      assert.equal((await getAlert(outsider.api, 'Task ready for review')).read_at, null)
      await rpc(member.api, 'mark_notification_read', { target: reviewedAlert.id })
      const readAt = (await getAlert(member.api, 'Your task was reviewed')).read_at
      assert.ok(readAt)
      await rpc(member.api, 'mark_notification_read', { target: reviewedAlert.id })
      assert.equal((await getAlert(member.api, 'Your task was reviewed')).read_at, readAt)
      assert.equal((await getAlert(member.api, 'New task assignment')).read_at, null)

      const migration=await readFile(new URL('../supabase/migrations/202611190017_notification_links.sql',import.meta.url),'utf8')
      const backfill=migration.slice(migration.indexOf('with candidates as ('))
      const restored=sql(`begin;
        create temporary table project_notification_links as
          select id,href from public.notifications where href in ('${reviewHref}','/projects/${project}?activity=${activity}');
        update public.notifications set href='/tasks' where id in (select id from project_notification_links);
        ${backfill}
        select count(*) from public.notifications n join project_notification_links l using(id) where n.href=l.href;
        rollback;`)
      assert.equal(Number(restored.trim()),5)

      const directActivity = await rpc(head.api, 'create_project_activity', {
        data: { ...data, title: 'Complete without review', reviewer_id: null }, assignees: [member.id],
      })
      await rpc(member.api, 'transition_task', { target: directActivity, next_status: 'in_progress' })
      assert.ok((await member.api.rpc('transition_task', { target: directActivity, next_status: 'submitted' })).error)
      await rpc(member.api, 'transition_task', { target: directActivity, next_status: 'completed', completed_date: '2026-10-09' })
      const [direct] = await ok(rows(member.api, 'tasks').eq('id', directActivity))
      assert.equal(direct.reviewer_id, null)
      assert.equal(direct.work_completed_on, '2026-10-09')
      const report = await rpc(member.api, 'accomplishment_draft', { staff_id: member.id, from_date: '2026-10-09', to_date: '2026-10-09' })
      assert.ok(report.some(row => row.task_title === 'Complete without review'))
    })
    let leave,engagement,task,event,chat,group
    await t.test('employees cannot publish office events, and calendar exceptions and RSVP persist',async()=>{
      const input={title:'QA '+prefix,category_id:'activity',starts_at:'2026-11-27T16:00:00+08:00',visibility:'office',all_day:false,rrule:'FREQ=WEEKLY;BYDAY=FR'}
      assert.ok((await member.api.from('calendar_events').insert(input)).error)
      assert.ok((await member.api.rpc('save_event',{target:null,data:input,attendees:[]})).error)
      event=await rpc(head.api,'save_event',{target:null,data:input,attendees:[member.id]})
      await expectNotification(member.api,'New calendar invitation','/?event='+event)
      const occurrence='2026-12-04T16:00:00+08:00'
      await rpc(member.api,'rsvp',{target:event,occurrence,choice:'accepted'})
      assert.equal((await ok(rows(head.api,'event_rsvps').eq('event_id',event)))[0].response,'accepted')
      await rpc(head.api,'save_occurrence',{target:event,original_start:occurrence,cancel:true,new_title:null,new_start:null,new_end:null})
      assert.equal((await ok(rows(member.api,'event_exceptions').eq('event_id',event)))[0].cancelled,true)
      assert.equal((await ok(rows(member.api,'calendar_events').eq('id',event)))[0].rrule,'FREQ=WEEKLY;BYDAY=FR')
      assert.equal((await rpc(head.api,'event_history',{target:event}))[0].action,'occurrence cancelled')
      assert.deepEqual(await rpc(member.api,'event_history',{target:event}),[])
      const guest=client()
      const publicEvents=()=>rpc(guest,'public_calendar_events',{period_start:'2026-12-01T00:00:00+08:00',period_end:'2027-01-01T00:00:00+08:00'})
      assert.ok(!(await publicEvents()).some(item=>item.id===event))
      const published={...input,public_calendar:true,description:'Staff instructions',meeting_url:'https://example.com/staff'}
      assert.equal((await member.api.rpc('save_event',{target:null,data:{...published,visibility:'private'},attendees:[]})).error?.code,'42501')
      await rpc(head.api,'save_event',{target:event,data:published,attendees:[member.id]})
      const visible=(await publicEvents()).find(item=>item.id===event)
      assert.deepEqual(Object.keys(visible).sort(),['all_day','category_id','color','ends_at','exceptions','id','rrule','starts_at','title'])
      assert.equal(visible.exceptions[0].cancelled,true)
      assert.ok((await guest.from('calendar_events').select('description').eq('id',event)).error)
      await rpc(head.api,'save_event',{target:event,data:{...published,public_calendar:false},attendees:[member.id]})
      assert.ok(!(await publicEvents()).some(item=>item.id===event))
      const csvRow={...input,title:'Imported '+prefix}
      assert.equal(await rpc(head.api,'import_events',{records:[csvRow,csvRow]}),1)
      assert.equal(await rpc(head.api,'import_events',{records:[csvRow]}),0)

      const attendedTitle='QA verified participation '+prefix
      const pastStart='2020-11-27T16:00:00+08:00'
      const past=await rpc(head.api,'save_event',{target:null,data:{...input,title:attendedTitle,rrule:null,starts_at:pastStart},attendees:[member.id]})
      await rpc(member.api,'rsvp',{target:past,occurrence:pastStart,choice:'accepted'})
      const period={staff_id:member.id,from_date:'2020-11-27',to_date:'2020-11-27'}
      const completion={target:past,expected_start:pastStart,attendance:{[member.id]:true},summary_text:'QA completed event'}
      assert.deepEqual(await rpc(member.api,'accomplishment_draft',period),[])
      assert.ok((await member.api.rpc('save_event_completion',completion)).error)
      assert.ok((await head.api.rpc('save_event_completion',{...completion,attendance:{[outsider.id]:true}})).error)
      await rpc(head.api,'save_event_completion',completion)
      assert.equal((await ok(rows(member.api,'event_attendance').eq('event_id',past)))[0].attended,true)
      assert.deepEqual(await ok(rows(outsider.api,'event_attendance').eq('event_id',past)),[])
      assert.equal((await rpc(member.api,'accomplishment_draft',period))[0].task_title,'Participated in '+attendedTitle)
    })
    await t.test('verified recurring attendance stays on its actual date after a series edit',async()=>{
      const input={
        title:'QA attendance '+prefix,category_id:'meeting',visibility:'selected',all_day:false,
        starts_at:'2020-11-27T09:00:00+08:00',ends_at:'2020-11-27T10:00:00+08:00',rrule:'FREQ=WEEKLY;BYDAY=FR;COUNT=3',
      }
      const series=await rpc(head.api,'save_event',{target:null,data:input,attendees:[member.id]})
      const first=input.starts_at
      const second='2020-12-04T09:00:00+08:00'
      const cancelled='2020-12-11T09:00:00+08:00'
      const fabricated='2020-12-02T09:00:00+08:00'
      const movedStart='2020-12-05T12:00:00+08:00'
      const movedEnd='2020-12-05T13:00:00+08:00'
      const movedTitle='QA moved occurrence '+prefix
      const override=(original_start,cancel,new_start=null,new_end=null,new_title=null)=>
        rpc(head.api,'save_occurrence',{target:series,original_start,cancel,new_start,new_end,new_title})
      await override(second,false,movedStart,movedEnd,movedTitle)
      await override(cancelled,true)
      await override(fabricated,false,movedStart,movedEnd)

      const form=(original_start,expected_start,expected_end,attended=true)=>({
        target:series,original_start,expected_start,expected_end,expected_recorded_at:null,
        attendance:{[member.id]:attended},summary_text:'QA verified',
      })
      const moved=form(second,movedStart,movedEnd)
      assert.match((await member.api.rpc('save_occurrence_completion',moved)).error?.message ?? '',/Permission denied/)
      assert.match((await head.api.rpc('save_occurrence_completion',form(fabricated,movedStart,movedEnd))).error?.message ?? '',/no longer on/)
      assert.match((await head.api.rpc('save_occurrence_completion',form(cancelled,cancelled,null))).error?.message ?? '',/cancelled/)
      assert.match((await head.api.rpc('save_occurrence_completion',form('2020-12-18T09:00:00+08:00',cancelled,null))).error?.message ?? '',/no longer on/)
      assert.match((await head.api.rpc('save_occurrence_completion',{...moved,expected_start:second})).error?.message ?? '',/time has changed/)
      await rpc(head.api,'save_occurrence_completion',form(first,first,input.ends_at,false))
      const attempts=await Promise.all([head.api.rpc('save_occurrence_completion',moved),head.api.rpc('save_occurrence_completion',moved)])
      assert.equal(attempts.filter(result=>!result.error).length,1)
      assert.match(attempts.find(result=>result.error).error.message,/Completion has changed/)
      const verified=await ok(rows(member.api,'event_attendance').eq('event_id',series).order('occurred_on'))
      assert.deepEqual(verified.map(row=>[row.occurred_on,row.attended]),[['2020-11-27',false],['2020-12-05',true]])
      assert.deepEqual(await ok(rows(outsider.api,'event_completion').eq('event_id',series)),[])

      await rpc(head.api,'save_event',{target:series,data:{...input,title:'QA edited series '+prefix,rrule:'FREQ=WEEKLY;BYDAY=FR,SA;COUNT=8'},
        attendees:[member.id]})
      const history=await ok(rows(member.api,'event_completion').eq('event_id',series).order('effective_start'))
      assert.equal(history.length,2)
      assert.equal(history[1].occurrence_title,movedTitle)
      assert.equal(Date.parse(history[1].effective_start),Date.parse(movedStart))
      assert.match((await head.api.rpc('save_occurrence_completion',form(second,second,'2020-12-04T10:00:00+08:00'))).error?.message ?? '',/verified date/)
      const newDate='2020-12-12T09:00:00+08:00'
      await rpc(head.api,'save_occurrence_completion',form(newDate,newDate,'2020-12-12T10:00:00+08:00'))
      const report=await rpc(member.api,'accomplishment_draft',{staff_id:member.id,from_date:'2020-12-04',to_date:'2020-12-12'})
      assert.ok(report.some(row=>row.completed_on==='2020-12-05' && row.task_title==='Participated in '+movedTitle))
      assert.ok(report.some(row=>row.completed_on==='2020-12-12' && row.task_title==='Participated in QA edited series '+prefix))
      assert.ok(!report.some(row=>row.completed_on==='2020-12-04'))
    })
    await t.test('calendar rescheduling uses the original occurrence and rejects stale or unauthorized moves',async()=>{
      const input={title:'QA reschedule',category_id:'activity',visibility:'office',all_day:false,
        starts_at:'2027-01-08T01:00:00.000Z',ends_at:'2027-01-08T02:00:00.000Z'}
      const move={original_start:input.starts_at,expected_start:input.starts_at,expected_end:input.ends_at,
        new_start:'2027-01-09T01:00:00.000Z',new_end:'2027-01-09T02:00:00.000Z'}
      for (const recurring of [false,true]) {
        const target=await rpc(head.api,'save_event',{target:null,data:{...input,rrule:recurring?'FREQ=WEEKLY;BYDAY=FR':null},attendees:[member.id]})
        const args={target,...move}
        await rpc(member.api,'rsvp',{target,occurrence:move.original_start,choice:'accepted'})
        assert.match((await member.api.rpc('reschedule_calendar_event',args)).error?.message ?? '',/Permission denied/)
        assert.match((await head.api.rpc('reschedule_calendar_event',{...args,original_start:move.new_start})).error?.message ?? '',/no longer on the event schedule/)
        await rpc(head.api,'reschedule_calendar_event',args)
        assert.ok((await head.api.rpc('reschedule_calendar_event',args)).error)
        const [event]=await ok(rows(member.api,'calendar_events').eq('id',target))
        assert.equal(Date.parse(event.starts_at),Date.parse(recurring ? input.starts_at : move.new_start))
        assert.equal((await ok(rows(member.api,'event_attendees').eq('event_id',target))).length,1)
        const [response]=await ok(rows(member.api,'event_rsvps').eq('event_id',target))
        assert.equal(Date.parse(response.occurrence_at),Date.parse(recurring ? input.starts_at : move.new_start))
        const exceptions=await ok(rows(member.api,'event_exceptions').eq('event_id',target))
        assert.equal(exceptions.length,Number(recurring))
        if (recurring) assert.equal(Date.parse(exceptions[0].starts_at),Date.parse(move.new_start))
      }
    })
    await t.test('attendance requirements persist and event announcements stay with authorized invitees',async()=>{
      const starts='2020-11-27T09:00:00+08:00'
      const input={title:'QA event updates '+prefix,category_id:'meeting',visibility:'office',starts_at:starts,
        rrule:'FREQ=WEEKLY;BYDAY=FR;COUNT=3'}
      const target=await rpc(head.api,'save_event',{target:null,data:{...input,
        attendance_required:true,attendance_instructions:'Bring the signed attendance sheet.'},attendees:[member.id]})
      await rpc(head.api,'save_event',{target,data:input,attendees:[member.id]})
      const [required]=await ok(rows(member.api,'calendar_events').eq('id',target))
      assert.equal(required.attendance_required,true)
      assert.equal(required.attendance_instructions,'Bring the signed attendance sheet.')

      const original='2020-12-04T09:00:00+08:00'
      const moved='2020-12-05T09:00:00+08:00'
      await rpc(head.api,'save_occurrence',{target,original_start:original,cancel:false,new_title:null,new_start:moved,new_end:null})
      const update={target,announcement:randomUUID(),original_start:original,expected_start:moved,
        headline:'Room change',message_text:'Please use the room listed in the updated invitation.'}
      const send=(api,changes={})=>api.rpc('publish_event_announcement',{...update,...changes})
      assert.match((await send(member.api)).error?.message ?? '',/Permission denied/)
      assert.match((await send(head.api,{expected_start:original})).error?.message ?? '',/time has changed/)
      assert.match((await send(head.api,{original_start:'2020-12-03T09:00:00+08:00'})).error?.message ?? '',/no longer on/)
      const deliveries=await Promise.all([send(head.api),send(head.api)])
      assert.deepEqual(deliveries.map(row=>[row.error,row.data]),[[null,1],[null,1]])
      const link='/?event='+target+'&event_update='+update.announcement+'&occurrence='
      const [notice]=await ok(rows(member.api,'notifications').eq('dedupe_key','event-announcement:'+update.announcement))
      assert.equal(notice.title,'Event announcement')
      assert.ok(notice.href.startsWith(link))
      assert.equal(Number(notice.href.slice(link.length))*1000,Date.parse(original))
      assert.ok(!notice.href.includes(update.headline))
      const [read]=await ok(rows(member.api,'event_announcements').eq('id',update.announcement))
      assert.equal(read.body,update.message_text)
      assert.equal(Date.parse(read.effective_start),Date.parse(moved))
      assert.deepEqual(await ok(rows(outsider.api,'event_announcements').eq('id',update.announcement)),[])

      const seriesAnnouncement=randomUUID()
      await ok(send(head.api,{announcement:seriesAnnouncement,original_start:null,expected_start:null}))
      await expectNotification(member.api,'Event announcement','/?event='+target+'&event_update='+seriesAnnouncement)
      await rpc(head.api,'save_event',{target,data:{...input,attendance_required:false,attendance_instructions:''},attendees:[outsider.id]})
      assert.equal((await ok(rows(outsider.api,'calendar_events').eq('id',target)))[0].attendance_required,false)
      assert.deepEqual(await ok(rows(member.api,'event_announcements').eq('event_id',target)),[])
      assert.deepEqual(await ok(rows(outsider.api,'event_announcements').eq('event_id',target)),[])
      assert.equal((await ok(rows(head.api,'event_announcements').eq('event_id',target))).length,2)
    })
    await t.test('leave reasons are private, and only approval publishes an all-day calendar block',async()=>{
      const reason='QA private '+prefix
      const type=(await ok(rows(member.api,'leave_types').eq('name','Vacation Leave')))[0].id
      await rpc(head.api,'set_leave_balance',{employee:member.id,leave_type:type,balance_minutes:960})
      const request={target:null,employee:member.id,leave_type:type,first_day:'2026-11-27',last_day:'2026-11-28',
        start_at_minute:null,duration_minutes:null,reason_text:reason}
      assert.ok((await member.api.from('leave_requests').insert({starts_on:request.first_day,ends_on:request.last_day,reason})).error)
      leave=await rpc(member.api,'save_leave_request',request)
      await expectNotification(head.api,'Leave request awaiting review','/leave?view=review&request='+leave)
      assert.equal((await ok(rows(member.api,'leave_balances').eq('type_id',type)))[0].available_minutes,480)
      assert.deepEqual(await ok(rows(outsider.api,'leave_balances').eq('employee_id',member.id)),[])
      assert.equal((await ok(rows(outsider.api,'leave_requests').eq('id',leave))).length,0)
      assert.equal((await ok(rows(head.api,'leave_requests').eq('id',leave)))[0].reason,reason)
      const history=api=>ok(api.from('leave_requests')
        .select('id,starts_on,ends_on,status,type_id,credit_minutes,start_minute,cancellation_requested_at')
        .eq('requester_id',member.id).eq('id',leave))
      assert.equal((await history(member.api))[0].status,'pending')
      assert.equal((await history(head.api))[0].id,leave)
      assert.deepEqual(await history(outsider.api),[])
      assert.equal('reason' in (await history(head.api))[0],false)
      const published=()=>ok(rows(outsider.api,'calendar_events').eq('owner_id',member.id).eq('managed_leave',true))
      assert.equal((await published()).length,0)
      await rpc(head.api,'review_leave',{target:leave,approve:true})
      await expectNotification(member.api,'Leave approved','/leave?request='+leave)
      const report=api=>ok(api.from('leave_requests')
        .select('id,requester_id,type_id,starts_on,ends_on,status,credit_minutes,start_minute,cancellation_requested_at')
        .eq('id',leave).lte('starts_on','2026-11-28').gte('ends_on','2026-11-28'))
      const [summary]=await report(head.api)
      assert.equal(summary.status,'approved')
      assert.equal('reason' in summary,false)
      assert.deepEqual(await report(outsider.api),[])
      const approved=(await published())[0]
      assert.equal(approved.all_day,true)
      assert.equal((await history(member.api))[0].status,'approved')
      assert.equal(approved.description,'')
      assert.equal((await ok(rows(outsider.api,'leave_requests').eq('id',leave))).length,0)
      assert.ok((await head.api.rpc('review_leave',{target:leave,approve:true})).error)
      assert.equal((await published()).length,1)
    })
    await t.test('leave overlap preview respects permissions, boundaries, edits and weekday charging',async()=>{
      const date='2027-01-08'
      const [type]=await ok(rows(member.api,'leave_types').eq('name','Vacation Leave'))
      await rpc(head.api,'set_leave_balance',{employee:member.id,leave_type:type.id,balance_minutes:960})
      const save=(first_day,last_day,start_at_minute,duration_minutes)=>rpc(member.api,'save_leave_request',{
        target:null,employee:member.id,leave_type:type.id,first_day,last_day,start_at_minute,duration_minutes,reason_text:'QA private overlap fixture',
      })
      const hourly=await save(date,date,540,60)
      const base={employee:member.id,exclude_request:null,first_day:date,last_day:date,start_at_minute:570,duration_minutes:60}
      const check=(api,changes={})=>api.rpc('find_leave_overlaps',{...base,...changes})
      const [match]=await ok(check(member.api))
      assert.equal(match.id,hourly)
      assert.equal(match.status,'pending')
      assert.equal('reason' in match,false)
      assert.equal((await ok(check(head.api))).length,1)
      assert.match((await check(outsider.api)).error?.message ?? '',/Permission denied/)
      assert.deepEqual(await ok(check(member.api,{start_at_minute:600})),[])
      assert.deepEqual(await ok(check(member.api,{exclude_request:hourly})),[])
      await rpc(head.api,'review_leave',{target:hourly,approve:true})
      assert.equal((await ok(check(member.api,{start_at_minute:null,duration_minutes:null})))[0].status,'approved')
      const multi=await save('2027-01-15','2027-01-17',null,null)
      assert.equal((await ok(check(member.api,{first_day:'2027-01-15',last_day:'2027-01-15'})))[0].id,multi)
      assert.deepEqual(await ok(check(member.api,{first_day:'2027-01-16',last_day:'2027-01-16'})),[])
      await rpc(head.api,'review_leave',{target:multi,approve:false})
      assert.deepEqual(await ok(check(member.api,{first_day:'2027-01-15',last_day:'2027-01-15'})),[])
      assert.ok((await check(member.api,{duration_minutes:1441})).error)
      // Keep this fixture from changing the baseline approval tests below.
      sql('delete from public.leave_request_approvals where request_id in ('+uid(hourly)+','+uid(multi)+'); '+
        'delete from public.leave_requests where id in ('+uid(hourly)+','+uid(multi)+'); '+
        'delete from public.calendar_events where owner_id='+uid(member.id)+" and managed_leave and starts_at='2027-01-08T09:00:00+08:00';")
    })
    await t.test('hourly leave reserves credits atomically and returns them on denial or cancellation',async()=>{
      const type=await rpc(head.api,'save_leave_type',{target:null,label:prefix+' Wellness',enabled:true})
      try {
        assert.ok((await member.api.rpc('set_leave_balance',{employee:member.id,leave_type:type,balance_minutes:500})).error)
        await rpc(head.api,'set_leave_balance',{employee:member.id,leave_type:type,balance_minutes:120})
        const balance=async()=>(await ok(rows(member.api,'leave_balances').eq('type_id',type)))[0].available_minutes
        const ledger=api=>ok(rows(api,'leave_credit_ledger').eq('employee_id',member.id).eq('type_id',type).order('id'))
        const [grant]=await ledger(member.api)
        assert.equal(grant.entry_kind,'grant')
        assert.equal(grant.actor_id,head.id)
        assert.equal(grant.delta_minutes,120)
        assert.deepEqual(await ledger(outsider.api),[])
        assert.ok((await member.api.from('leave_credit_ledger').insert({employee_id:member.id,type_id:type})).error)
        const request={target:null,employee:member.id,leave_type:type,first_day:'2026-12-07',last_day:'2026-12-07',
          start_at_minute:540,duration_minutes:90,reason_text:'QA hourly '+prefix}
        const responses=await Promise.all([member.api.rpc('save_leave_request',request),member.api.rpc('save_leave_request',request)])
        assert.equal(responses.filter(result=>!result.error).length,1)
        const id=responses.find(result=>!result.error).data
        assert.equal(await balance(),30)
        const reservation=(await ledger(member.api)).at(-1)
        assert.equal(reservation.entry_kind,'reserved')
        assert.equal(reservation.request_id,id)
        assert.equal(reservation.balance_minutes,30)
        assert.equal((await ledger(member.api)).length,2)
        assert.ok((await member.api.rpc('save_leave_request',{...request,target:id,duration_minutes:60})).error)
        await rpc(head.api,'save_leave_request',{...request,target:id,duration_minutes:60})
        assert.equal(await balance(),60)
        const revised=(await ledger(head.api)).at(-1)
        assert.equal(revised.entry_kind,'reservation_changed')
        assert.equal(revised.delta_minutes,30)
        assert.equal(revised.request_id,id)
        await rpc(head.api,'review_leave',{target:id,approve:false})
        assert.equal(await balance(),120)
        assert.equal((await ledger(member.api)).at(-1).entry_kind,'denied')
        assert.ok((await head.api.rpc('review_leave',{target:id,approve:false})).error)
        const approved=await rpc(member.api,'save_leave_request',request)
        await rpc(head.api,'review_leave',{target:approved,approve:true})
        const detail=(await ok(rows(head.api,'leave_requests').eq('id',approved)))[0]
        const block=(await ok(rows(outsider.api,'calendar_events').eq('id',detail.calendar_event_id)))[0]
        assert.equal(block.all_day,false)
        assert.equal(Date.parse(block.ends_at)-Date.parse(block.starts_at),90*60_000)
        const reportDays={from_date:request.first_day,to_date:request.first_day}
        const visibleLeave=(await rpc(head.api,'detailed_activity_records',reportDays)).find(row=>row.reference===block.title)
        assert.deepEqual(visibleLeave,{kind:'Leave',reference:block.title,record_date:request.first_day,status:'Approved'})
        assert.ok(!(await rpc(outsider.api,'detailed_activity_records',reportDays)).some(row=>row.reference===block.title))
        const simulatorLeaveCount=()=>Number(sql(`begin;
          insert into public.office_simulator(id,version,data)
            values(1,1,jsonb_build_object('staff',jsonb_build_array(jsonb_build_object('employeeId','${member.id}'))))
            on conflict(id) do update set data=excluded.data;
          set local role authenticated;
          set local request.jwt.claims='${JSON.stringify({
            sub:outsider.id, session_id:JSON.parse(Buffer.from(outsider.token.split('.')[1],'base64url')).session_id,
          })}';
          select count(*) from public.office_simulator_leave_windows('${request.first_day}') where employee_id=${uid(member.id)};
          rollback;`).trim())
        assert.equal(simulatorLeaveCount(),1)
        assert.ok((await outsider.api.rpc('cancel_leave_request',{target:approved})).error)
        const cancellations=await Promise.all([
          member.api.rpc('cancel_leave_request',{target:approved}),
          member.api.rpc('cancel_leave_request',{target:approved}),
        ])
        assert.equal(cancellations.filter(result=>!result.error).length,1)
        const [queued]=await ok(rows(member.api,'leave_requests').eq('id',approved))
        assert.equal(queued.status,'approved')
        assert.ok(queued.cancellation_requested_at)
        assert.equal(await balance(),30)
        assert.equal((await ok(rows(outsider.api,'calendar_events').eq('id',detail.calendar_event_id))).length,1)
        assert.equal(simulatorLeaveCount(),1)
        const decision={target:approved,requested_at:queued.cancellation_requested_at,confirm:true}
        assert.match((await head.api.rpc('review_leave_cancellation',decision)).error?.message ?? '',/Permission denied/)
        assert.match((await member.api.rpc('review_leave_cancellation',decision)).error?.message ?? '',/Permission denied/)
        assert.match((await head.api.rpc('save_leave_request',{...request,target:approved,duration_minutes:60})).error?.message ?? '',/Resolve the pending cancellation/)

        // Exercise the officer role without changing the configured local officer or the fixture outside this transaction.
        const supervisorClaims=JSON.stringify({sub:head.id,session_id:JSON.parse(Buffer.from(head.token.split('.')[1],'base64url')).session_id})
        const outcomes=sql(`begin;
          update public.profiles set active=false where system_role='admin' and admin_slot=1;
          update public.profiles set system_role='admin',admin_slot=1 where id=${uid(head.id)};
          set local request.jwt.claims='${supervisorClaims}';
          set local role authenticated;
          select public.review_leave_cancellation(${uid(approved)}, '${decision.requested_at}', false);
          select status='approved' and cancellation_requested_at is null from public.leave_requests where id=${uid(approved)};
          select available_minutes=30 from public.leave_balances where employee_id=${uid(member.id)} and type_id=${uid(type)};
          select exists(select from public.calendar_events where id=${uid(detail.calendar_event_id)});
          select public.cancel_leave_request(${uid(approved)});
          do $$ begin
            begin
              perform public.review_leave_cancellation(${uid(approved)}, '${decision.requested_at}', true);
              raise exception 'Stale decision unexpectedly accepted';
            exception when raise_exception then
              if sqlerrm not like 'This cancellation request has already changed%' then raise; end if;
            end;
          end $$;
          select public.review_leave_cancellation(id,cancellation_requested_at,true) from public.leave_requests where id=${uid(approved)};
          select status='cancelled' and cancellation_requested_at is null and calendar_event_id is null
            from public.leave_requests where id=${uid(approved)};
          select available_minutes=120 from public.leave_balances where employee_id=${uid(member.id)} and type_id=${uid(type)};
          select not exists(select from public.calendar_events where id=${uid(detail.calendar_event_id)});
          reset role;
          select count(*)=1 from public.leave_credit_ledger where request_id=${uid(approved)} and entry_kind='cancelled'
            and delta_minutes=90 and balance_minutes=120 and actor_id=${uid(head.id)};
          select count(*)=2 from public.notifications where recipient_id=${uid(member.id)} and href='/leave?request=${approved}'
            and title in ('Leave cancellation confirmed','Leave cancellation declined');
          rollback;`).trim().split(/\r?\n/).filter(Boolean)
        assert.deepEqual(outcomes,Array(8).fill('t'))
        await rpc(head.api,'save_leave_type',{target:type,label:prefix+' Wellness',enabled:false})
        assert.ok((await member.api.rpc('save_leave_request',request)).error)
      } finally {
        sql('delete from public.calendar_events where id in (select calendar_event_id from public.leave_requests where type_id='+uid(type)+'); '+
          "delete from public.notifications where href in (select '/leave?view=review&status=cancellation&request='||id from public.leave_requests where type_id="+uid(type)+'); '+
          'delete from public.leave_request_approvals where request_id in (select id from public.leave_requests where type_id='+uid(type)+'); '+
          'delete from public.leave_requests where type_id='+uid(type)+'; delete from public.leave_balances where type_id='+uid(type)+
          '; delete from public.leave_credit_ledger where type_id='+uid(type)+'; delete from public.leave_types where id='+uid(type)+';')
      }
    })
    await t.test('birthday opt-in shares only month and day, and notices record acknowledgements',async()=>{
      const publicBirthday=async ()=>(await rpc(outsider.api,'directory')).find(row=>row.id===member.id)
      await rpc(member.api,'save_birthday',{month_number:2,day_number:29,visible:false})
      assert.equal((await publicBirthday()).birth_day,null)
      await rpc(member.api,'save_birthday',{month_number:2,day_number:29,visible:true})
      assert.equal((await publicBirthday()).birth_day,29)
      await rpc(member.api,'save_birthday',{month_number:2,day_number:29,visible:false})
      assert.equal((await publicBirthday()).birth_day,null)
      const notice=(await ok(head.api.from('announcements').insert({title:'QA '+prefix,body:'QA notice',acknowledgement_required:true}).select('id').single())).id
      await ok(member.api.from('announcement_acknowledgements').insert({announcement_id:notice}))
      assert.equal((await ok(rows(head.api,'announcement_acknowledgements').eq('announcement_id',notice))).length,1)
      assert.equal((await ok(rows(outsider.api,'announcement_acknowledgements').eq('announcement_id',notice))).length,0)
      await expectNotification(member.api,'New announcement','/announcements?notice='+notice)

      const data={title:'QA schedule '+prefix,body:'QA limited notice',category:'Memorandum',priority:'high',
        acknowledgement_required:true,all_staff:false,pinned:true,publish_at:null,expires_at:null}
      const saveNotice=(target,publish_at)=>rpc(head.api,'save_announcement',{target,data:{...data,publish_at},audience:[member.id]})
      const targeted=await saveNotice(null,null)
      assert.deepEqual(await ok(rows(member.api,'announcements').eq('id',targeted)),[])
      await saveNotice(targeted,new Date(Date.now()+86400_000).toISOString())
      assert.deepEqual(await ok(rows(member.api,'announcements').eq('id',targeted)),[])
      assert.ok((await member.api.from('announcement_acknowledgements').insert({announcement_id:targeted})).error)
      sql(`update public.announcements set publish_at=now()-interval '1 minute' where id=${uid(targeted)};`)
      await rpc(service,'release_due_announcements')
      await rpc(service,'release_due_announcements')
      assert.equal((await ok(rows(member.api,'notifications').eq('dedupe_key',targeted))).length,1)
      assert.equal((await ok(rows(member.api,'announcements').eq('id',targeted)))[0].body,data.body)
      assert.deepEqual(await ok(rows(outsider.api,'announcements').eq('id',targeted)),[])
      assert.deepEqual(await ok(rows(outsider.api,'notifications').eq('dedupe_key',targeted)),[])
      await ok(member.api.from('announcement_acknowledgements').insert({announcement_id:targeted}))
      await rpc(head.api,'archive_announcement',{target:targeted})
      assert.deepEqual(await ok(rows(member.api,'announcements').eq('id',targeted)),[])
    })
    await t.test('administrators manage announcement categories while saved notices keep their labels',async()=>{
      const args={target:null,label:'QA category '+prefix,enabled:true,expected_updated_at:null}
      assert.match((await member.api.rpc('save_announcement_category',args)).error?.message ?? '',/Permission denied/)
      assert.match((await head.api.rpc('save_announcement_category',args)).error?.message ?? '',/Permission denied/)
      assert.ok((await ok(rows(member.api,'announcement_categories'))).some(category=>category.name==='General' && category.active))
      const claims=person=>JSON.stringify({sub:person.id,session_id:JSON.parse(Buffer.from(person.token.split('.')[1],'base64url')).session_id})
      sql(`begin;
        update public.profiles set active=false where system_role='admin' and admin_slot=2;
        update public.profiles set system_role='admin',admin_slot=2 where id=${uid(outsider.id)};
        set local role authenticated;
        do $$
        declare category_key uuid; notice uuid; draft uuid; initial_revision timestamptz; revision timestamptz;
          label text := '${args.label}'; new_label text := '${args.label} changed';
          audience uuid[] := array[${uid(member.id)}];
          payload jsonb := '{"title":"QA catalog notice","body":"QA catalog body","all_staff":false,"priority":"normal"}';
        begin
          perform set_config('request.jwt.claims','${claims(outsider)}',true);
          category_key := public.save_announcement_category(null,label,true,null);
          select updated_at into initial_revision from public.announcement_categories where id=category_key;
          begin
            perform public.save_announcement_category(null,upper(label),true,null);
            raise exception 'duplicate name was accepted';
          exception when raise_exception then
            if sqlerrm <> 'An announcement category already uses that name' then raise; end if;
          end;

          perform set_config('request.jwt.claims','${claims(head)}',true);
          payload := payload||jsonb_build_object('category_id',category_key);
          notice := public.save_announcement(null,payload||jsonb_build_object('publish_at',now()),audience);
          draft := public.save_announcement(null,payload,audience);

          perform set_config('request.jwt.claims','${claims(outsider)}',true);
          perform public.save_announcement_category(category_key,new_label,true,initial_revision);
          begin
            perform public.save_announcement_category(category_key,label,false,initial_revision);
            raise exception 'stale change was accepted';
          exception when raise_exception then
            if sqlerrm not like 'This category changed.%' then raise; end if;
          end;
          select updated_at into revision from public.announcement_categories where id=category_key;
          perform public.save_announcement_category(category_key,new_label,false,revision);

          perform set_config('request.jwt.claims','${claims(head)}',true);
          begin
            perform public.save_announcement(null,payload,audience);
            raise exception 'new draft selected an archived category';
          exception when raise_exception then
            if sqlerrm <> 'Choose an active announcement category' then raise; end if;
          end;
          perform public.save_announcement(draft,payload||jsonb_build_object('body','Updated draft'),audience);
          if (select count(*) from public.announcements where id in (notice,draft) and category_id=category_key and category=label)<>2
            then raise exception 'stored category labels changed'; end if;

          perform set_config('request.jwt.claims','${claims(outsider)}',true);
          select updated_at into revision from public.announcement_categories where id=category_key;
          perform public.save_announcement_category(category_key,new_label,true,revision);
          perform set_config('request.jwt.claims','${claims(head)}',true);
          notice := public.save_announcement(null,payload,audience);
          if not exists(select 1 from public.announcements where id=notice and category_id=category_key and category=new_label)
            then raise exception 'restored category did not use its current name'; end if;
        end $$;
        rollback;`)
    })
    await t.test('private workspace access, subtasks, comments and independent task approval',async()=>{
      engagement=await rpc(head.api,'create_engagement',{data:{title:'Audit of HR (demo)',code:prefix,audited_office:'Human Resources (demo)',lead_id:head.id},members:[member.id]})
      const data={title:'Prepare documents for entrance conference',engagement_id:engagement,reviewer_id:head.id}
      task=await rpc(head.api,'create_task',{data,assignees:[member.id]})
      for (const title of ['Prepare audit report draft','Organize supporting documents']) {
        await rpc(head.api,'create_task',{data:{...data,title,parent_id:task},assignees:[member.id]})
      }
      assert.equal((await ok(rows(outsider.api,'audit_engagements').eq('id',engagement))).length,0)
      assert.equal((await ok(rows(outsider.api,'tasks').eq('engagement_id',engagement))).length,0)
      assert.equal((await ok(rows(member.api,'tasks').eq('parent_id',task))).length,2)
      const privateBucket=await outsider.api.storage.from('cias-private').list()
      assert.ok(privateBucket.error || !privateBucket.data.length)
      await ok(member.api.from('task_comments').insert({task_id:task,body:'QA work note'}))
      assert.equal((await ok(rows(outsider.api,'task_comments').eq('task_id',task))).length,0)
      for (const next_status of ['in_progress','submitted']) await rpc(member.api,'transition_task',{target:task,next_status})
      assert.ok((await member.api.rpc('transition_task',{target:task,next_status:'completed'})).error)
      await rpc(head.api,'transition_task',{target:task,next_status:'completed',note_text:'QA reviewed'})
      const completed=(await ok(rows(member.api,'tasks').eq('id',task)))[0]
      assert.equal(completed.submitted_by,member.id)
      assert.equal(completed.reviewed_by,head.id)
      assert.equal(completed.status,'completed')
      const sourceRange={staff_id:member.id,from_date:'2000-01-01',to_date:'2099-12-31'}
      assert.ok((await rpc(member.api,'accomplishment_draft',sourceRange)).some(row=>row.task_title===data.title))
      assert.deepEqual(await rpc(outsider.api,'accomplishment_draft',sourceRange),[])
      const range={from_date:completed.work_completed_on,to_date:completed.work_completed_on}
      const detailed=await rpc(member.api,'detailed_activity_records',range)
      assert.ok(detailed.some(row=>row.reference===data.title && row.status==='completed'))
      assert.ok(detailed.some(row=>row.reference==='Prepare audit report draft' && row.status==='todo'))
      assert.deepEqual(await rpc(outsider.api,'detailed_activity_records',range),[])
      await rpc(head.api,'set_engagement_members',{target:engagement,members:[]})
      assert.equal((await ok(rows(member.api,'tasks').eq('id',task))).length,0)
    })
    await t.test('workspace conversations use current project and audit membership',async()=>{
      const audit=await rpc(head.api,'create_engagement',{data:{
        title:'QA restricted audit conversation',code:prefix+'-chat',audited_office:'QA office',lead_id:head.id,
      },members:[member.id]})
      const project=await rpc(head.api,'create_project',{data:{title:'QA project conversation'},members:[]})
      const opens=await Promise.all([
        rpc(member.api,'open_workspace_conversation',{target:audit}),
        rpc(head.api,'open_workspace_conversation',{target:audit}),
      ])
      const [auditChat]=opens
      assert.equal(opens[1],auditChat)
      const projectChat=await rpc(head.api,'open_workspace_conversation',{target:project})
      assert.notEqual(projectChat,auditChat)
      assert.ok((await outsider.api.rpc('open_workspace_conversation',{target:audit})).error)
      assert.ok((await head.api.rpc('save_conversation',{target:auditChat,group_name:'QA replaced',members:[outsider.id]})).error)
      const confidential=await rpc(head.api,'send_chat_message',{target:auditChat,message_body:'Restricted audit conversation',
        replied_to:null})
      assert.equal((await ok(rows(member.api,'messages').eq('conversation_id',auditChat)))[0].id,confidential)
      await expectNotification(member.api,'New message','/messages?chat='+auditChat)

      const claims=JSON.stringify({sub:outsider.id,session_id:JSON.parse(Buffer.from(outsider.token.split('.')[1],'base64url')).session_id})
      const administratorCheck=sql(`begin;
        update public.profiles set active=false where system_role='admin' and admin_slot=2;
        update public.profiles set system_role='admin',admin_slot=2 where id=${uid(outsider.id)};
        set local request.jwt.claims='${claims}';
        set local role authenticated;
        select public.can('calendar:manage') and not public.in_conversation(${uid(auditChat)})
          and not exists(select 1 from public.conversations where id=${uid(auditChat)})
          and not exists(select 1 from public.messages where conversation_id=${uid(auditChat)});
        rollback;`).trim()
      assert.equal(administratorCheck,'t')

      await rpc(head.api,'set_engagement_members',{target:audit,members:[]})
      assert.deepEqual(await ok(rows(member.api,'messages').eq('conversation_id',auditChat)),[])
      assert.deepEqual(await ok(rows(member.api,'conversation_members').eq('conversation_id',auditChat)),[])
      assert.ok(!(await rpc(member.api,'conversation_previews')).some(row=>row.conversation_id===auditChat))
      assert.ok(!(await rpc(member.api,'conversation_unread')).some(row=>row.conversation_id===auditChat))
      assert.ok((await member.api.rpc('send_chat_message',{target:auditChat,message_body:'Revoked',replied_to:null})).error)
      assert.ok((await member.api.rpc('edit_chat_message',{target:auditChat,message_id:confidential,message_body:'Revoked'})).error)
      await rpc(head.api,'send_message',{target:auditChat,message_body:'After removal'})
      assert.ok((await ok(rows(member.api,'notifications').eq('dedupe_key','chat:'+auditChat)))[0].read_at)

      await rpc(head.api,'send_message',{target:projectChat,message_body:'Project context'})
      assert.ok((await outsider.api.rpc('open_workspace_conversation',{target:project})).error)
      await rpc(head.api,'create_project_activity',{data:{title:'QA activity assignment',engagement_id:project},assignees:[outsider.id]})
      assert.equal(await rpc(outsider.api,'open_workspace_conversation',{target:project}),projectChat)
      assert.equal((await ok(rows(outsider.api,'messages').eq('conversation_id',projectChat)))[0].body,'Project context')
      assert.equal((await rpc(outsider.api,'conversation_unread')).find(row=>row.conversation_id===projectChat).unread,0)
      await rpc(head.api,'send_message',{target:projectChat,message_body:'New project update'})
      assert.equal((await rpc(outsider.api,'conversation_unread')).find(row=>row.conversation_id===projectChat).unread,1)
      await expectNotification(outsider.api,'New message','/messages?chat='+projectChat)
    })
    await t.test('chat mentions validate members and deliver one notification per message',async()=>{
      const colleague=await provision('mentioncolleague')
      const workspace=await rpc(head.api,'create_engagement',{data:{
        title:'QA mention conversation',code:prefix+'-mention',audited_office:'QA office',lead_id:head.id,
      },members:[member.id,colleague.id]})
      const chatId=await rpc(head.api,'open_workspace_conversation',{target:workspace})
      const send={target:chatId,message_body:'QA member mention',replied_to:null}
      const sendMention=(mentions,overrides={})=>head.api.rpc('send_chat_message_with_mentions',{...send,...overrides,mentions})
      assert.match((await sendMention([outsider.id])).error?.message ?? '',/current conversation members/)
      assert.deepEqual(await ok(rows(head.api,'messages').eq('conversation_id',chatId)),[])
      const message=await ok(sendMention([member.id,member.id]))
      const href='/messages?chat='+chatId+'&message='+message
      const inbox=(api,id=message)=>ok(rows(api,'notifications').eq('dedupe_key','mention:'+id))
      const alerts=await inbox(member.api)
      assert.equal(alerts.length,1)
      assert.equal(alerts[0].title,'You were mentioned')
      assert.equal(alerts[0].href,href)
      assert.deepEqual(await ok(rows(member.api,'notifications').eq('dedupe_key','chat:'+chatId)),[])
      await expectNotification(colleague.api,'New message','/messages?chat='+chatId)
      assert.deepEqual(await ok(rows(outsider.api,'message_mentions').eq('message_id',message)),[])
      assert.deepEqual((await ok(rows(member.api,'message_mentions').eq('message_id',message))).map(row=>row.user_id),[member.id])

      const edit={target:chatId,message_id:message,message_body:'QA edited mention'}
      await rpc(head.api,'edit_chat_message_with_mentions',{...edit,mentions:[member.id,colleague.id]})
      await expectNotification(colleague.api,'You were mentioned',href)
      await rpc(member.api,'mark_conversation',{target:chatId,through_id:message})
      const readAt=(await inbox(member.api))[0].read_at
      assert.ok(readAt)
      await rpc(head.api,'edit_chat_message_with_mentions',{...edit,mentions:[colleague.id]})
      await rpc(head.api,'edit_chat_message_with_mentions',{...edit,mentions:[member.id,colleague.id]})
      assert.equal((await inbox(member.api))[0].read_at,readAt)
      assert.equal((await inbox(member.api)).length,1)

      await rpc(colleague.api,'save_conversation_preferences',{target:chatId,mute:true,archive:null})
      const quiet=await ok(sendMention([colleague.id],{message_body:'QA muted mention'}))
      assert.deepEqual(await inbox(colleague.api,quiet),[])
      const unread=await ok(sendMention([member.id],{message_body:'QA unread mention'}))
      assert.equal((await inbox(member.api,unread))[0].read_at,null)
      await rpc(head.api,'set_engagement_members',{target:workspace,members:[colleague.id]})
      assert.ok((await inbox(member.api,unread))[0].read_at)
      assert.deepEqual(await ok(rows(member.api,'messages').eq('id',unread)),[])
      assert.match((await sendMention([member.id])).error?.message ?? '',/current conversation members/)
    })
    await t.test('private DM/group membership, Realtime delivery, pagination and read state',async()=>{
      chat=await rpc(member.api,'save_conversation',{target:null,group_name:null,members:[head.id]})
      assert.equal(await rpc(head.api,'save_conversation',{target:null,group_name:null,members:[member.id]}),chat)
      const signal=Promise.withResolvers()
      const subscribed=Promise.withResolvers()
      await head.api.realtime.setAuth(head.token)
      const channel=head.api.channel('qa-'+prefix)
        .on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+chat},entry=>signal.resolve(entry.new))
        .subscribe(outcome=>{if(outcome==='SUBSCRIBED') subscribed.resolve();else if(outcome==='CHANNEL_ERROR') subscribed.reject(new Error(outcome))})
      const deadline=AbortSignal.timeout(12000)
      const bounded = (promise,stage)=>Promise.race([promise,new Promise((_,reject)=>{
        const timeout=()=>reject(new Error('Realtime timeout during '+stage))
        if (deadline.aborted) timeout()
        else deadline.addEventListener('abort',timeout,{once:true})
      })])
      try {
        await bounded(subscribed.promise,'subscription')
        const listening=async ()=>{
          while (!deadline.aborted) {
            const count=sql("select count(*) from realtime.subscription where entity='public.messages'::regclass and claims->>'sub'='"+head.id+"'")
            if (Number(count.trim())>0) return
            await delay(150)
          }
        }
        await bounded(listening(),'database registration')
        const message=await rpc(member.api,'send_message',{target:chat,message_body:'QA message'})
        assert.equal((await bounded(signal.promise,'message delivery')).id,message)
        assert.equal((await rpc(head.api,'conversation_unread')).find(row=>row.conversation_id===chat).unread,1)
        await rpc(head.api,'mark_conversation',{target:chat,through_id:message})
        assert.equal((await rpc(head.api,'conversation_unread')).find(row=>row.conversation_id===chat).unread,0)
        assert.equal((await ok(rows(outsider.api,'messages').eq('conversation_id',chat))).length,0)
        assert.ok((await outsider.api.rpc('send_message',{target:chat,message_body:'QA rejected'})).error)
        const second=await rpc(head.api,'send_message',{target:chat,message_body:'QA second'})
        assert.equal((await ok(rows(member.api,'messages').eq('conversation_id',chat).lt('id',second).order('id',{ascending:false}).limit(1)))[0].id,message)
      } finally {
        await head.api.removeChannel(channel)
        head.api.realtime.disconnect()
      }
      group=await rpc(member.api,'save_conversation',{target:null,group_name:'QA private group',members:[head.id,outsider.id]})
      const original=await rpc(member.api,'send_chat_message',{target:chat,message_body:'QA original',replied_to:null})
      assert.ok((await member.api.rpc('send_chat_message',{target:group,message_body:'Invalid reply',replied_to:original})).error)
      await rpc(head.api,'save_conversation_preferences',{target:chat,mute:true,archive:true})
      await rpc(head.api,'mark_conversation',{target:chat,through_id:original})
      const reply=await rpc(member.api,'send_chat_message',{target:chat,message_body:'QA reply',replied_to:original})
      assert.equal((await ok(rows(head.api,'messages').eq('id',reply)))[0].reply_to,original)
      assert.ok((await ok(rows(head.api,'notifications').eq('dedupe_key','chat:'+chat)))[0].read_at)
      assert.ok((await head.api.rpc('edit_chat_message',{target:chat,message_id:reply,message_body:'Unauthorized edit'})).error)
      await rpc(member.api,'edit_chat_message',{target:chat,message_id:reply,message_body:'Edited QA reply'})
      assert.equal((await rpc(head.api,'conversation_previews')).find(item=>item.conversation_id===chat).body,'Edited QA reply')
      assert.ok(!(await rpc(outsider.api,'conversation_previews')).some(item=>item.conversation_id===chat))
      await rpc(head.api,'pin_conversation_message',{target:chat,message_id:reply})
      assert.equal((await ok(rows(member.api,'conversations').eq('id',chat)))[0].pinned_message_id,reply)
      assert.ok((await head.api.rpc('pin_conversation_message',{target:group,message_id:null})).error)
      assert.ok((await member.api.rpc('pin_conversation_message',{target:group,message_id:reply})).error)
      await rpc(head.api,'set_message_reaction',{target:chat,message_id:reply,choice:'👍'})
      assert.equal((await ok(rows(member.api,'message_reactions').eq('message_id',reply)))[0].emoji,'👍')
      assert.deepEqual(await ok(rows(outsider.api,'message_reactions').eq('message_id',reply)),[])
      await rpc(head.api,'set_message_reaction',{target:chat,message_id:reply,choice:null})
      assert.deepEqual(await ok(rows(member.api,'message_reactions').eq('message_id',reply)),[])
      await rpc(member.api,'save_conversation',{target:group,group_name:'QA renamed',members:[head.id]})
      assert.equal((await ok(rows(outsider.api,'conversations').eq('id',group))).length,0)
    })
    await t.test('notification preferences apply to delivery and preserve required notices and source records',async()=>{
      const categories=['messages','task_updates','calendar','announcements','leave_updates']
      const preference=(api,category,enabled)=>api.rpc('set_notification_preference',{category,enabled})
      const inbox=async (title,href)=>ok(rows(member.api,'notifications').eq('title',title).eq('href',href))
      assert.deepEqual(await ok(rows(member.api,'notification_opt_outs')),[])
      for (const category of categories) await ok(preference(member.api,category,false))
      assert.equal((await ok(rows(member.api,'notification_opt_outs'))).length,categories.length)
      assert.deepEqual(await ok(rows(head.api,'notification_opt_outs').eq('user_id',member.id)),[])
      assert.ok((await head.api.from('notification_opt_outs').insert({user_id:member.id,category:'messages'})).error)
      assert.ok((await preference(member.api,'security',false)).error)
      assert.ok((await preference(member.api,'messages',null)).error)
      assert.ok((await preference(client(),'messages',false)).error)

      try {
        const conversation=await rpc(head.api,'save_conversation',{target:null,group_name:'QA preferences '+prefix,members:[member.id,outsider.id]})
        const send=mentions=>rpc(head.api,'send_chat_message_with_mentions',{
          target:conversation,message_body:'QA preferences message',replied_to:null,mentions,
        })
        const chatLink='/messages?chat='+conversation
        await send([])
        assert.deepEqual(await inbox('New message',chatLink),[])
        await expectNotification(outsider.api,'New message',chatLink)
        const message=await send([member.id])
        assert.deepEqual(await inbox('You were mentioned',chatLink+'&message='+message),[])
        assert.equal((await ok(rows(member.api,'message_mentions').eq('message_id',message))).length,1)
        await ok(preference(member.api,'messages',true))
        const received=await send([])
        const [existing]=await inbox('New message',chatLink)
        assert.ok(existing)
        await rpc(member.api,'mark_conversation',{target:conversation,through_id:received})
        await ok(preference(member.api,'messages',false))
        await send([])
        const [afterOptOut]=await inbox('New message',chatLink)
        assert.equal(afterOptOut.created_at,existing.created_at)
        assert.ok(afterOptOut.read_at)
        await ok(preference(member.api,'messages',true))
        await rpc(member.api,'save_conversation_preferences',{target:conversation,mute:true,archive:null})
        const muted=await send([member.id])
        assert.deepEqual(await inbox('You were mentioned',chatLink+'&message='+muted),[])

        const assigned=await rpc(head.api,'create_task',{data:{title:'QA preference task',reviewer_id:head.id},assignees:[member.id]})
        const taskLink='/tasks?task='+assigned
        assert.deepEqual(await inbox('New task assignment',taskLink),[])
        await rpc(member.api,'transition_task',{target:assigned,next_status:'in_progress'})
        await rpc(member.api,'transition_task',{target:assigned,next_status:'submitted'})
        await expectNotification(head.api,'Task ready for review',taskLink)
        await rpc(head.api,'transition_task',{target:assigned,next_status:'completed'})
        assert.deepEqual(await inbox('Your task was reviewed',taskLink),[])

        const start=new Date(Date.now()+86400_000).toISOString()
        const eventData={category_id:'activity',starts_at:start,visibility:'selected',all_day:false}
        for (const required of [false,true]) {
          const target=await rpc(head.api,'save_event',{target:null,attendees:[member.id],
            data:{...eventData,title:'QA preference event',attendance_required:required}})
          const link='/?event='+target
          assert.equal((await inbox('New calendar invitation',link)).length,Number(required))
          assert.equal((await ok(rows(member.api,'calendar_events').eq('id',target))).length,1)
          const announcement=randomUUID()
          await rpc(head.api,'publish_event_announcement',{target,announcement,original_start:start,expected_start:start,
            headline:'QA event update',message_text:'QA announcement body'})
          assert.equal((await ok(rows(member.api,'notifications').eq('dedupe_key','event-announcement:'+announcement))).length,Number(required))
          assert.equal((await ok(rows(member.api,'event_announcements').eq('id',announcement))).length,1)
          sql(`insert into public.event_reminders(event_id,user_id,occurrence_at,notify_at) values (${uid(target)},${uid(member.id)},'${start}',now());`)
          await rpc(service,'deliver_event_reminders')
          assert.equal((await ok(rows(member.api,'notifications').eq('title','Upcoming calendar event').like('href',link+'&occurrence=%'))).length,Number(required))
        }

        const noticeData={title:'QA preference notice',body:'QA notice body',all_staff:false,publish_at:null}
        for (const [acknowledgement_required,priority,required] of [[false,'normal',false],[true,'normal',true],[false,'high',true]]) {
          const target=await rpc(head.api,'save_announcement',{target:null,audience:[member.id],data:{...noticeData,acknowledgement_required,priority}})
          sql(`update public.announcements set publish_at=now()-interval '1 second' where id=${uid(target)};`)
          await rpc(service,'release_due_announcements')
          assert.equal((await ok(rows(member.api,'announcements').eq('id',target))).length,1)
          assert.equal((await inbox('New announcement','/announcements?notice='+target)).length,Number(required))
          assert.deepEqual(await ok(rows(outsider.api,'notifications').eq('dedupe_key',target)),[])
        }

        const [type]=await ok(rows(member.api,'leave_types').eq('name','Vacation Leave'))
        await rpc(head.api,'set_leave_balance',{employee:member.id,leave_type:type.id,balance_minutes:480})
        const target=await rpc(member.api,'save_leave_request',{target:null,employee:member.id,leave_type:type.id,
          first_day:'2027-01-25',last_day:'2027-01-25',start_at_minute:null,duration_minutes:null,reason_text:'QA preference leave'})
        await expectNotification(head.api,'Leave request awaiting review','/leave?view=review&request='+target)
        await rpc(head.api,'review_leave',{target,approve:false})
        assert.deepEqual(await inbox('Leave denied','/leave?request='+target),[])
        assert.equal((await ok(rows(member.api,'leave_requests').eq('id',target)))[0].status,'declined')
      } finally {
        for (const category of categories) await ok(preference(member.api,category,true))
      }
      assert.deepEqual(await ok(rows(member.api,'notification_opt_outs')),[])
    })
    await t.test('task effort keeps personal entries private and allows creator estimates',async()=>{
      const target=await rpc(head.api,'create_task',{data:{title:'QA voluntary effort',reviewer_id:head.id,estimated_minutes:90},
        assignees:[member.id,outsider.id]})
      const effort=(api,actual_minutes)=>api.rpc('save_task_actual_effort',{target,actual_minutes})
      const task=async()=>(await ok(rows(member.api,'tasks').eq('id',target)))[0]
      const mine=api=>ok(rows(api,'task_actual_effort').eq('task_id',target))
      assert.equal((await task()).estimated_minutes,90)
      assert.ok((await effort(head.api,20)).error)
      assert.ok((await effort(member.api,-1)).error)
      await ok(effort(member.api,45))
      await ok(effort(outsider.api,0))
      await ok(effort(member.api,60))
      assert.deepEqual((await mine(member.api)).map(row=>row.minutes),[60])
      assert.deepEqual((await mine(outsider.api)).map(row=>row.minutes),[0])
      assert.deepEqual(await mine(head.api),[])
      assert.ok((await member.api.from('task_actual_effort').update({minutes:15}).eq('task_id',target)).error)
      const estimate={target,estimate:120,expected_estimate:90}
      assert.ok((await member.api.rpc('set_task_estimate',estimate)).error)
      await rpc(head.api,'set_task_estimate',estimate)
      assert.match((await head.api.rpc('set_task_estimate',estimate)).error?.message ?? '',/Estimate changed/)
      assert.equal((await task()).estimated_minutes,120)
      await rpc(head.api,'set_task_estimate',{target,estimate:null,expected_estimate:120})
      assert.equal((await task()).estimated_minutes,null)
      await ok(effort(member.api,null))
      assert.deepEqual(await mine(member.api),[])
      await rpc(member.api,'transition_task',{target,next_status:'in_progress'})
      await rpc(member.api,'transition_task',{target,next_status:'submitted'})
      await rpc(head.api,'transition_task',{target,next_status:'completed'})
      assert.equal((await task()).status,'completed')
    })
    await t.test('employee activity history applies source permissions and omits sensitive content',async()=>{
      const {DateTime}=await import('luxon')
      const today=DateTime.now().setZone('Asia/Manila').toISODate()
      const project=await rpc(head.api,'create_project',{data:{title:'QA employee history project'},members:[member.id]})
      const task=await rpc(head.api,'create_project_activity',{data:{title:'QA employee history task',
        engagement_id:project,reviewer_id:head.id},assignees:[member.id]})
      await rpc(member.api,'transition_task',{target:task,next_status:'in_progress',note_text:'QA confidential note'})
      const event=await rpc(head.api,'save_event',{target:null,attendees:[member.id],data:{
        title:'QA employee history event',category_id:'activity',starts_at:today+'T09:00:00+08:00',visibility:'selected',
      }})
      const current=(await rpc(outsider.api,'employee_directory')).find(row=>row.id===member.id)
      await rpc(outsider.api,'save_employee_directory_details',{target:member.id,supervisor:null,
        unit:'QA private field',position_name:'',classification:'',contact:'',expected_updated_at:current.updated_at})
      const query=(api,employee,category=null)=>api.rpc('employee_activity_history',{
        employee,from_date:today,through_date:today,category,
      })
      const taskRows=(await ok(query(head.api,member.id,'task'))).filter(row=>row.href==='/projects/'+project+'?activity='+task)
      assert.equal(taskRows[0].href,'/projects/'+project+'?activity='+task)
      assert.equal(taskRows[0].action,'in_progress')
      assert.deepEqual(Object.keys(taskRows[0]).sort(),['action','entry_key','happened_at','href','item_kind','title'])
      assert.ok(!(await ok(query(outsider.api,member.id,'task'))).some(row=>row.href==='/projects/'+project+'?activity='+task))
      const managed=await ok(query(member.api,head.id))
      assert.ok(managed.some(row=>row.href==='/projects/'+project))
      assert.ok(managed.some(row=>row.href==='/?event='+event))
      assert.ok(!(await ok(query(outsider.api,head.id,'calendar'))).some(row=>row.href==='/?event='+event))
      assert.equal((await ok(query(member.api,member.id,'profile')))[0].href,null)
      assert.equal((await ok(query(outsider.api,member.id,'profile')))[0].title,'Employee directory details')
      assert.deepEqual(await ok(query(head.api,member.id,'profile')),[])
      assert.ok((await query(client(),member.id)).error)
      assert.ok((await query(head.api,member.id,'account')).error)
      assert.ok((await head.api.rpc('employee_activity_history',{employee:member.id,from_date:'2024-01-01',through_date:today})).error)
    })
    await t.test('leave type policies apply prospectively and validate eligibility and charging',async()=>{
      const employee=await provision('policyworker')
      const config={target:null,label:prefix+' Leave policy',daily_minutes:360,hourly_allowed:false,
        classifications:[' QA Policy Staff '],expected_policy_version:null}
      assert.match((await employee.api.rpc('save_leave_type_policy',config)).error?.message ?? '',/Permission denied/)
      const type=await rpc(head.api,'save_leave_type_policy',config)
      try {
        await rpc(head.api,'set_leave_balance',{employee:employee.id,leave_type:type,balance_minutes:1440})
        const request={target:null,employee:employee.id,leave_type:type,first_day:'2027-03-08',last_day:'2027-03-08',
          start_at_minute:null,duration_minutes:null,reason_text:'QA policy leave'}
        assert.match((await employee.api.rpc('save_leave_request',request)).error?.message ?? '',/classification/)
        await rpc(outsider.api,'save_employee_directory_details',{target:employee.id,supervisor:null,unit:'',position_name:'',
          classification:'Qa Policy Staff',contact:'',expected_updated_at:null})
        assert.match((await employee.api.rpc('save_leave_request',{...request,start_at_minute:540,duration_minutes:60})).error?.message ?? '',/day-based/)
        const id=await rpc(employee.api,'save_leave_request',request)
        const amount=async()=>(await ok(rows(employee.api,'leave_requests').eq('id',id)))[0].credit_minutes
        assert.equal(await amount(),360)
        const [policy]=await ok(rows(employee.api,'leave_types').eq('id',type))
        const update={...config,target:type,daily_minutes:240,expected_policy_version:policy.policy_version}
        await rpc(head.api,'save_leave_type_policy',update)
        assert.match((await head.api.rpc('save_leave_type_policy',update)).error?.message ?? '',/policy changed/)
        await rpc(head.api,'save_leave_request',{...request,target:id,reason_text:'QA revised reason'})
        assert.equal(await amount(),360)
        await rpc(head.api,'save_leave_request',{...request,target:id,last_day:'2027-03-09'})
        assert.equal(await amount(),480)
        const ledger=await ok(rows(employee.api,'leave_credit_ledger').eq('request_id',id).order('id'))
        assert.deepEqual(ledger.map(row=>row.delta_minutes),[-360,-120])
      } finally {
        sql('delete from public.leave_requests where type_id='+uid(type)+'; delete from public.leave_credit_ledger where type_id='+uid(type)+
          '; delete from public.leave_balances where type_id='+uid(type)+'; delete from public.leave_types where id='+uid(type))
      }
    })
    await t.test('audit catalog and engagement phase history respect roles and retain historical names',async()=>{
      const label=prefix+' audit phase'
      const config={target:null,label,phase_order:40,enabled:true,expected_updated_at:null}
      assert.match((await head.api.rpc('save_audit_phase',config)).error?.message ?? '',/Permission denied/)
      const audit=await rpc(head.api,'create_engagement',{data:{title:'QA phased audit',code:prefix+'-phased',
        audited_office:'QA office',lead_id:head.id},members:[member.id]})
      const admin=await provision('phaseadmin')
      const claims=JSON.stringify({sub:admin.id,session_id:JSON.parse(Buffer.from(admin.token.split('.')[1],'base64url')).session_id})
      sql(`begin;
        create temporary table qa_prior_admin on commit drop as select id from public.profiles where active and system_role='admin' and admin_slot=1;
        update public.profiles set active=false where id in (select id from qa_prior_admin);
        update public.profiles set system_role='admin',admin_slot=1 where id=${uid(admin.id)};
        set local request.jwt.claims='${claims}';
        set local role authenticated;
        select public.save_audit_phase(null,'${label}',40,true,null);
        reset role;
        update public.profiles set system_role='employee',admin_slot=null where id=${uid(admin.id)};
        update public.profiles set active=true where id in (select id from qa_prior_admin);
        commit;`)
      const [phase]=await ok(rows(head.api,'audit_phase_catalog').eq('name',label))
      try {
        const set=(api,next_phase,expected_revision)=>api.rpc('set_engagement_phase',{target:audit,next_phase,expected_revision})
        assert.match((await set(member.api,phase.id,0)).error?.message ?? '',/Permission denied/)
        assert.match((await set(outsider.api,phase.id,0)).error?.message ?? '',/Permission denied/)
        await ok(set(head.api,phase.id,0))
        assert.match((await set(head.api,null,0)).error?.message ?? '',/phase changed/)
        const [current]=await ok(rows(member.api,'audit_engagements').eq('id',audit))
        assert.equal(current.phase_id,phase.id)
        const history=api=>rpc(api,'engagement_phase_history',{target:audit})
        assert.equal((await history(member.api))[0].phase_name,label)
        assert.deepEqual(await history(outsider.api),[])
        sql(`update public.audit_phase_catalog set name='${label} renamed',active=false where id=${uid(phase.id)};`)
        assert.equal((await history(member.api))[0].phase_name,label)
        await ok(set(head.api,null,1))
        assert.match((await set(head.api,phase.id,2)).error?.message ?? '',/active audit phase/)
        assert.equal((await history(member.api))[0].phase_name,null)
      } finally {
        sql('update public.audit_engagements set phase_id=null where id='+uid(audit)+'; delete from public.audit_phase_catalog where id='+uid(phase.id))
      }
    })
    await t.test('system-role limits are enforced and role writes are unavailable to Admin',async()=>{
      const denied=await invoke({action:'access',id:outsider.id,system_role:'superadmin'},outsider.token)
      assert.equal(denied.status,403)
      const last=sql(`
        begin;
        update public.profiles set active=false where system_role='admin';
        update public.profiles set system_role='admin',admin_slot=1 where id=${uid(head.id)};
        update public.profiles set system_role='admin',admin_slot=2 where id=${uid(member.id)};
        do $$ begin
          begin
            update public.profiles set system_role='admin',admin_slot=3 where id=${uid(outsider.id)};
            raise exception 'Third slot unexpectedly created';
          exception when check_violation then null; end;
          begin
            update public.profiles set system_role='admin',admin_slot=2 where id=${uid(outsider.id)};
            raise exception 'Duplicate slot unexpectedly created';
          exception when unique_violation then null; end;
        end $$;
        select id as test_session from auth.sessions where user_id=${uid(head.id)} order by created_at desc limit 1 \\gset
        select set_config('request.jwt.claims',json_build_object('sub','${head.id}','session_id',:'test_session')::text,true);
        set local role authenticated;
        select public.can('calendar:manage') and not public.can('security:logs');
        do $$ begin
          begin
            update public.profiles set system_role='superadmin' where id=auth.uid();
            raise exception 'Admin role unexpectedly promoted';
          exception when insufficient_privilege then null; end;
        end $$;
        rollback;
      `)
      assert.ok(last.trim().endsWith('t'))
    })
    await t.test('revoked sessions cannot read protected rows even with an unexpired token',async()=>{
      await rpc(service,'account_session_revoke',{target:outsider.id})
      assert.equal((await ok(rows(outsider.api,'profiles'))).length,0)
      assert.equal((await ok(rows(outsider.api,'calendar_events'))).length,0)
    })
  } finally {
    if (users.length) {
      const ids=users.map(uid).join(',')
      sql("begin; delete from public.notifications where recipient_id in ("+ids+") or dedupe_key in "+
        "(select id::text from public.announcements where author_id in ("+ids+")); "+
        "delete from public.announcements where author_id in ("+ids+"); "+
        "delete from public.activity_logs where actor_id in ("+ids+"); "+
        "delete from public.conversations where creator_id in ("+ids+"); "+
        "delete from public.calendar_events where owner_id in ("+ids+"); "+
        "delete from public.leave_request_approvals where reviewer_id in ("+ids+"); "+
        "delete from public.leave_requests where requester_id in ("+ids+"); "+
        "delete from public.tasks where creator_id in ("+ids+"); "+
        "delete from public.audit_engagements where creator_id in ("+ids+"); "+
        "delete from public.accomplishment_report_drafts where owner_id in ("+ids+"); "+
        "delete from auth.users where id in ("+ids+"); commit;")
    }
  }
})

test('published client assets contain no server credentials',async()=>{
  const files=await readdir(new URL('../dist/assets/',import.meta.url))
  const assets=(await Promise.all(files.map(file=>readFile(new URL('../dist/assets/'+file,import.meta.url),'utf8')))).join('')
  assert.ok(files.length>0)
  for (const secret of [status.SERVICE_ROLE_KEY,status.SECRET_KEY,status.JWT_SECRET].filter(Boolean)) assert.ok(!assets.includes(secret))
  assert.ok(!assets.includes('SUPABASE_SERVICE_ROLE_KEY'))
})

