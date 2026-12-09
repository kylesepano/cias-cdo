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
      assert.equal((await ok(rows(member.api,'profiles')))[0].must_change_password,true)
      assert.equal((await invoke({action:'password',current:password,password:newPassword},member.token)).status,200)
      assert.equal((await ok(rows(member.api,'profiles'))).length,0)
      Object.assign(member,await login(member.username.toUpperCase(),newPassword))
      assert.equal((await ok(rows(member.api,'event_categories'))).length,10)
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
      const csvRow={...input,title:'Imported '+prefix}
      assert.equal(await rpc(head.api,'import_events',{records:[csvRow,csvRow]}),1)
      assert.equal(await rpc(head.api,'import_events',{records:[csvRow]}),0)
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
      const published=()=>ok(rows(outsider.api,'calendar_events').eq('owner_id',member.id).eq('managed_leave',true))
      assert.equal((await published()).length,0)
      await rpc(head.api,'review_leave',{target:leave,approve:true})
      await expectNotification(member.api,'Leave approved','/leave?request='+leave)
      const approved=(await published())[0]
      assert.equal(approved.all_day,true)
      assert.equal(approved.description,'')
      assert.equal((await ok(rows(outsider.api,'leave_requests').eq('id',leave))).length,0)
      assert.ok((await head.api.rpc('review_leave',{target:leave,approve:true})).error)
      assert.equal((await published()).length,1)
    })
    await t.test('hourly leave reserves credits atomically and returns them on denial or cancellation',async()=>{
      const type=await rpc(head.api,'save_leave_type',{target:null,label:prefix+' Wellness',enabled:true})
      try {
        assert.ok((await member.api.rpc('set_leave_balance',{employee:member.id,leave_type:type,balance_minutes:500})).error)
        await rpc(head.api,'set_leave_balance',{employee:member.id,leave_type:type,balance_minutes:120})
        const balance=async()=>(await ok(rows(member.api,'leave_balances').eq('type_id',type)))[0].available_minutes
        const request={target:null,employee:member.id,leave_type:type,first_day:'2026-12-07',last_day:'2026-12-07',
          start_at_minute:540,duration_minutes:90,reason_text:'QA hourly '+prefix}
        const responses=await Promise.all([member.api.rpc('save_leave_request',request),member.api.rpc('save_leave_request',request)])
        assert.equal(responses.filter(result=>!result.error).length,1)
        const id=responses.find(result=>!result.error).data
        assert.equal(await balance(),30)
        assert.ok((await member.api.rpc('save_leave_request',{...request,target:id,duration_minutes:60})).error)
        await rpc(head.api,'save_leave_request',{...request,target:id,duration_minutes:60})
        assert.equal(await balance(),60)
        await rpc(head.api,'review_leave',{target:id,approve:false})
        assert.equal(await balance(),120)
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
          select count(*)=2 from public.notifications where recipient_id=${uid(member.id)} and href='/leave?request=${approved}'
            and title in ('Leave cancellation confirmed','Leave cancellation declined');
          rollback;`).trim().split(/\r?\n/).filter(Boolean)
        assert.deepEqual(outcomes,Array(7).fill('t'))
        await rpc(head.api,'save_leave_type',{target:type,label:prefix+' Wellness',enabled:false})
        assert.ok((await member.api.rpc('save_leave_request',request)).error)
      } finally {
        sql('delete from public.calendar_events where id in (select calendar_event_id from public.leave_requests where type_id='+uid(type)+'); '+
          "delete from public.notifications where href in (select '/leave?view=review&status=cancellation&request='||id from public.leave_requests where type_id="+uid(type)+'); '+
          'delete from public.leave_request_approvals where request_id in (select id from public.leave_requests where type_id='+uid(type)+'); '+
          'delete from public.leave_requests where type_id='+uid(type)+'; delete from public.leave_balances where type_id='+uid(type)+
          '; delete from public.leave_types where id='+uid(type)+';')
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
      await rpc(member.api,'save_conversation',{target:group,group_name:'QA renamed',members:[head.id]})
      assert.equal((await ok(rows(outsider.api,'conversations').eq('id',group))).length,0)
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

