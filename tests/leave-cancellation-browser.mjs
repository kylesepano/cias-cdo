import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'
import { originalDesign } from '../src/office-simulator/data/officeDesign.js'
import { employees } from '../src/office-simulator/data/employees.js'

const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(app.hostname),'Leave checks require a local CIAS app.')
const {service,client}=localConfig()
const ok=async request=>{
  const {data,error}=await request
  assert.equal(error,null,error?.message)
  return data
}
const api=client()
const token=randomBytes(7).toString('hex')
const username='qacancel'+token
const name='QA Leave '+token
const password='LeaveQA'+token
const leaveDate='2030-04-02'
const reason='QA cancellation '+token
const button=(area,name)=>area.getByRole('button',{name,exact:true})
const statuses=page=>page.getByRole('navigation',{name:'Leave request status'})
const requestRow=page=>page.locator('article.leave-row').filter({hasText:reason})

async function checkLayout(page,container,...controls) {
  await container.waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  for (const control of controls) {
    await control.waitFor()
    await control.scrollIntoViewIfNeeded()
    const [outer,inner]=await Promise.all([container.boundingBox(),control.boundingBox()])
    assert.ok(inner && outer && inner.x>=outer.x-1 && inner.x+inner.width<=outer.x+outer.width+1,
      `${control} must fit horizontally in ${container}`)
  }
}
const supervisor=await ok(service.from('profiles').select('id,capabilities').eq('active',true)
  .eq('must_change_password',false).eq('system_role','admin').eq('admin_slot',1).single())
assert.ok(supervisor.capabilities.includes('leave:approve'),'The local Supervising Administrative Officer must have leave approval access.')
const {user:officer}=await ok(service.auth.admin.getUserById(supervisor.id))
const email=username+'@identity.cias.invalid'
let browser,employee,request,block
try {
  const type=await ok(service.from('leave_types').select('id,daily_charge_minutes').eq('name','Vacation Leave').eq('active',true).single())
  const charge=type.daily_charge_minutes
  const startingBalance=2*charge
  ;({user:employee}=await ok(service.auth.admin.createUser({email,password,email_confirm:true})))
  await ok(service.from('profiles').insert({id:employee.id,username,full_name:name,must_change_password:false}))
  await ok(service.from('leave_balances').insert({employee_id:employee.id,type_id:type.id,available_minutes:startingBalance}))
  const balance=async()=>(await ok(service.from('leave_balances').select('available_minutes')
    .eq('employee_id',employee.id).eq('type_id',type.id).single())).available_minutes
  const {properties}=await ok(service.auth.admin.generateLink({type:'magiclink',email:officer.email}))
  const {session}=await ok(api.auth.verifyOtp({type:'magiclink',token_hash:properties.hashed_token}))

  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge',
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:1280,height:900}})
  const reviewer=await browser.newPage({viewport:{width:1280,height:900}})
  const navigate=(tab,path)=>tab.goto(new URL(path,app).href)
  const heading=(tab,title)=>tab.getByRole('heading',{name:title,exact:true})
  await reviewer.addInitScript(({origin,key,value})=>{
    if (location.origin===origin && !localStorage.getItem(key)) localStorage.setItem(key,value)
  },{origin:app.origin,key:api.auth.storageKey,value:JSON.stringify(session)})
  // Isolate the avatar fixture from the shared layout. Availability and leave requests use live Supabase.
  await page.route('**/rest/v1/office_simulator?*',route=>route.fulfill({json:{
    version:1,data:{design:originalDesign,defaultDesign:originalDesign,staff:[{...employees[0],employeeId:employee.id}]},
  }}))
  await navigate(page,'/leave')
  await page.getByRole('textbox',{name:'Username'}).fill(username)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await heading(page,'Leave').waitFor()
  await page.getByRole('button',{name:'Request leave',exact:true}).click()
  const form=page.getByRole('dialog',{name:'Request leave',exact:true})
  for (const width of [1280,320]) {
    await page.setViewportSize({width,height:width===320 ? 568 : 900})
    await checkLayout(page,form,form.getByLabel('Leave type'),form.getByLabel('First day'),form.getByLabel('Last day'),
      form.getByLabel(/Reason/),button(form,'Submit request'))
  }
  await form.getByLabel('Leave type').selectOption(type.id)
  await form.getByLabel('Last day').fill(leaveDate)
  await form.getByLabel('First day').fill(leaveDate)
  await form.getByLabel(/Reason/).fill(reason)
  await form.getByRole('button',{name:'Submit request',exact:true}).click()
  await form.waitFor({state:'hidden'})
  request=await ok(service.from('leave_requests').select('id').eq('requester_id',employee.id).single())
  const ownPath='/leave?request='+request.id
  const reviewPath='/leave?view=review&request='+request.id
  for (const width of [320,1280]) {
    await page.setViewportSize({width,height:width===320 ? 568 : 900})
    await checkLayout(page,page.locator('.leave-requests'),button(statuses(page),'Pending'),button(statuses(page),'Awaiting cancellation'))
    const ledger=page.locator('.leave-credit-ledger')
    assert.ok(await ledger.evaluate(card=>card.getBoundingClientRect().top-card.previousElementSibling.getBoundingClientRect().bottom>=12))
    await button(statuses(page),'Pending').click()
    await requestRow(page).waitFor()
    assert.equal(await button(statuses(page),'Pending').getAttribute('aria-pressed'),'true')
    await button(statuses(page),'Approved').click()
    await page.getByText('No approved requests',{exact:true}).waitFor()
  }
  await navigate(reviewer,'/leave?view=review&status=pending')
  const reviewTabs=reviewer.getByRole('navigation',{name:'Leave views'})
  for (const width of [1280,320]) {
    await reviewer.setViewportSize({width,height:width===320 ? 568 : 900})
    await checkLayout(reviewer,reviewTabs,button(reviewTabs,'My leave'),reviewTabs.getByRole('button',{name:/^Review requests/}),
      button(reviewTabs,'Manage credits'),button(reviewTabs,'Leave types'),button(reviewTabs,'Leave summary'))
    const row=requestRow(reviewer)
    await checkLayout(reviewer,row,button(row,'Approve'),button(row,'Deny'),button(row,'Edit'),button(row,'Cancel request'))
  }
  await navigate(reviewer,reviewPath)
  await reviewer.getByRole('button',{name:'Approve',exact:true}).click()
  await reviewer.getByText('Approved',{exact:true}).waitFor()
  const current=()=>ok(service.from('leave_requests').select('status,cancellation_requested_at,calendar_event_id').eq('id',request.id).single())
  const approved=await current()
  assert.equal(approved.status,'approved')
  block=await ok(service.from('calendar_events').select('id,title').eq('id',approved.calendar_event_id).single())
  const calendarPath='/?event='+block.id+'&from='+leaveDate+'&through='+leaveDate

  async function checkVisibility(onLeave) {
    await navigate(page,calendarPath)
    if (onLeave) await page.getByRole('dialog',{name:block.title,exact:true}).waitFor()
    else {
      await page.getByText('Event unavailable',{exact:true}).waitFor()
      assert.equal(await page.getByText(block.title,{exact:true}).count(),0)
    }
    await navigate(page,'/office-simulator?employee=me')
    const panel=page.getByRole('region',{name:'CIAS employee information'})
    await heading(panel,name).waitFor()
    await page.getByRole('button',{name:'Office settings'}).click()
    await page.getByLabel('Attendance date').fill(leaveDate)
    await page.getByRole('dialog',{name:'Office settings'}).getByRole('button',{name:'Close',exact:true}).click()
    await panel.getByText(onLeave ? 'On approved leave' : 'No leave scheduled',{exact:true}).waitFor()
  }

  await checkVisibility(true)
  await navigate(page,ownPath)
  await page.getByRole('button',{name:'Request cancellation',exact:true}).click()
  await page.getByRole('dialog',{name:'Request leave cancellation'}).getByRole('button',{name:'Submit cancellation request'}).click()
  await page.getByText('Awaiting confirmation from the Supervising Administrative Officer.',{exact:true}).waitFor()
  const queued=await current()
  assert.equal(queued.status,'approved')
  assert.equal(queued.calendar_event_id,block.id)
  assert.ok(queued.cancellation_requested_at)
  assert.equal(await balance(),startingBalance-charge)
  await checkVisibility(true)

  await navigate(reviewer,'/notifications')
  await reviewer.getByRole('link',{name:/Leave cancellation awaiting confirmation/})
    .and(reviewer.locator(`a[href$="request=${request.id}"]`)).click()
  await button(reviewer,'Back to requests').click()
  await checkLayout(reviewer,reviewer.locator('.leave-requests'),statuses(reviewer).getByRole('button',{name:/^Awaiting cancellation/}))
  const pendingCancellation=requestRow(reviewer)
  await checkLayout(reviewer,pendingCancellation,button(pendingCancellation,'Confirm cancellation'),button(pendingCancellation,'Decline cancellation'))
  await button(pendingCancellation,'Confirm cancellation').click()
  const confirm=reviewer.getByRole('dialog',{name:'Confirm leave cancellation'})
  await checkLayout(reviewer,confirm,button(confirm,'Go back'),button(confirm,'Confirm cancellation'))
  await confirm.getByRole('button',{name:'Confirm cancellation',exact:true}).click()
  await reviewer.getByText('Cancellation confirmed. Leave credits returned.',{exact:true}).waitFor()
  assert.deepEqual(await current(),{status:'cancelled',cancellation_requested_at:null,calendar_event_id:null})
  const replay=await api.rpc('review_leave_cancellation',{target:request.id,requested_at:queued.cancellation_requested_at,confirm:true})
  assert.match(replay.error?.message ?? '',/already changed/)
  assert.equal(await balance(),startingBalance)
  const ledger=await ok(service.from('leave_credit_ledger').select('entry_kind,delta_minutes,balance_minutes')
    .eq('request_id',request.id).order('id'))
  assert.deepEqual(ledger,[
    {entry_kind:'reserved',delta_minutes:-charge,balance_minutes:startingBalance-charge},
    {entry_kind:'cancelled',delta_minutes:charge,balance_minutes:startingBalance},
  ])
  await checkVisibility(false)
  await navigate(page,ownPath)
  await page.getByText('Cancelled',{exact:true}).waitFor()
  await button(page,'Back to requests').click()
  await button(statuses(page),'Cancelled').click()
  await requestRow(page).waitFor()
  console.log('Verified supervisor-confirmed cancellation, Calendar and Simulator availability, and a single leave credit return in Edge.')
  console.log('Verified leave forms, status filters, and supervisor review controls at 320 px and 1280 px.')
} finally {
  await browser?.close()
  try {
    if (employee) {
      // The local approval table has a non-cascading foreign key back to the fixture request.
      execFileSync('docker',['exec','-i','supabase_db_cias-cdo','psql','-U','postgres','-v','ON_ERROR_STOP=1','-q'],{
        input:`begin;
          delete from public.notifications n using public.leave_requests r
            where r.requester_id='${employee.id}' and n.href like '%request=' || r.id::text;
          delete from public.activity_logs where entity='leave_request' and entity_id in (select id from public.leave_requests where requester_id='${employee.id}');
          delete from public.leave_request_approvals where request_id in (select id from public.leave_requests where requester_id='${employee.id}');
          delete from public.leave_requests where requester_id='${employee.id}';
          delete from public.calendar_events where owner_id='${employee.id}' and managed_leave;
          commit;`,
      })
      await ok(service.auth.admin.deleteUser(employee.id))
    }
  } finally {
    const {session}=await ok(api.auth.getSession())
    if (session) await ok(api.auth.signOut({scope:'local'}))
  }
}
