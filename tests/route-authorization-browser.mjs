import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(app.hostname),'Route checks require a local CIAS app.')
const {service,client,status}=localConfig()
const fixtures=[]
const sessions=[]
const suffix=randomBytes(6).toString('hex')
const ok=async request=>{
  const {data,error}=await request
  assert.equal(error,null,error?.message)
  return data
}

async function provision(label,capabilities=[]) {
  const username='qaroute'+label+suffix
  const password='RouteQa'+randomBytes(12).toString('hex')
  const email=username+'@identity.cias.invalid'
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}))
  fixtures.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username,full_name:'QA Route '+label,capabilities,must_change_password:false}))
  const api=client()
  await ok(api.auth.signInWithPassword({email,password}))
  sessions.push(api)
  return api
}

async function existingRoleSession(id) {
  const {user}=await ok(service.auth.admin.getUserById(id))
  const {properties}=await ok(service.auth.admin.generateLink({type:'magiclink',email:user.email}))
  const api=client()
  await ok(api.auth.verifyOtp({type:'magiclink',token_hash:properties.hashed_token}))
  sessions.push(api)
  return api
}

async function signedInPage(browser,api) {
  const page=await browser.newPage({viewport:{width:1280,height:900}})
  const {session}=await ok(api.auth.getSession())
  await page.addInitScript(({origin,key,value})=>{
    if (location.origin===origin && !localStorage.getItem(key)) localStorage.setItem(key,value)
  },{origin:app.origin,key:api.auth.storageKey,value:JSON.stringify(session)})
  return page
}

const routes=[['/tasks','My tasks'],['/projects','Projects'],['/engagements','Audit engagements'],
  ['/messages','Messages'],['/employees','Employees'],['/leave','Leave'],['/reports','Reports'],['/settings','Settings'],['/profile','My profile']]
const privilegedSections=['System health','Office information','Staff accounts','Activity log','Reset workspace data']
const configurationSections=['Announcement categories','Project and task workflows','Audit phases']
const heading=(page,name)=>page.getByRole('heading',{name,exact:true})
const navigate=(page,path)=>page.goto(new URL(path,app).href)

let browser
let privateProject
try {
  const employee=await provision('employee')
  const calendarManager=await provision('calendar',['calendar:manage'])
  const admins=await ok(service.from('profiles').select('id,system_role')
    .in('system_role',['admin','superadmin']).eq('active',true).eq('must_change_password',false).order('id'))
  const superadmin=admins.find(person=>person.system_role==='superadmin')
  const officeAdmin=admins.find(person=>person.system_role==='admin')
  assert.ok(superadmin,'Provision an active local Superadmin before running the route checks.')
  assert.ok(officeAdmin,'Provision an active local Admin before running the route checks.')

  const creator=fixtures[1]
  privateProject=await ok(service.from('audit_engagements').insert({kind:'project',title:'QA private project '+suffix,
    audited_office:'',code:'qa-route-'+suffix,creator_id:creator,lead_id:creator}).select('id,title').single())
  await ok(service.from('audit_engagement_members').insert({engagement_id:privateProject.id,user_id:creator}))
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})

  const visitor=await browser.newPage()
  const publicRequests=new Set()
  visitor.on('request',request=>{
    const url=request.url()
    if (url.startsWith(status.API_URL+'/rest/v1/')) publicRequests.add(new URL(url).pathname)
  })
  for (const [path] of [...routes,['/administration'],['/office-simulator'],['/projects/'+privateProject.id]]) {
    const [calendarResponse]=await Promise.all([
      visitor.waitForResponse(response=>response.url().startsWith(status.API_URL+'/rest/v1/rpc/public_calendar_events?')),
      navigate(visitor,path),
    ])
    assert.ok(calendarResponse.ok(),path)
    await heading(visitor,'Sign in to CIAS').waitFor()
    assert.equal(await visitor.locator('.app-shell').count(),0,path)
  }
  assert.deepEqual([...publicRequests].sort(),['/rest/v1/rpc/public_calendar_events','/rest/v1/rpc/public_office_information'])
  await visitor.close()

  const staff=await signedInPage(browser,employee)
  for (const [path,title] of routes) {
    await navigate(staff,path)
    await heading(staff,title).waitFor()
  }
  await staff.setViewportSize({width:390,height:844})
  await staff.getByRole('button',{name:'Account menu'}).click()
  await staff.getByRole('link',{name:'My profile',exact:true}).click()
  assert.equal(await staff.getByRole('button',{name:'Edit employee details',exact:true}).count(),0)
  await staff.getByRole('button',{name:'Training & certificates',exact:true}).click()
  await staff.getByRole('button',{name:'Add training record'}).click()
  await staff.getByRole('combobox',{name:'Record type'}).selectOption('certificate')
  await staff.getByLabel('Title',{exact:true}).fill('QA personal certificate')
  await staff.getByLabel('Issue date',{exact:true}).fill('2026-10-10')
  await staff.getByRole('button',{name:'Save record'}).click()
  await staff.getByText('QA personal certificate',{exact:true}).waitFor()
  await staff.reload()
  await staff.getByRole('button',{name:'Edit QA personal certificate'}).click()
  await staff.getByLabel('Title',{exact:true}).fill('QA updated certificate')
  await staff.getByRole('button',{name:'Save record'}).click()
  await staff.getByText('QA updated certificate',{exact:true}).waitFor()
  await staff.getByRole('button',{name:'Edit QA updated certificate'}).click()
  await staff.getByRole('button',{name:'Archive record'}).click()
  await staff.getByRole('button',{name:'Confirm archive'}).click()
  await staff.getByText('No training or certificate records',{exact:true}).waitFor()
  assert.equal(await staff.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  await navigate(staff,'/administration')
  await staff.waitForURL(new URL('/',app).href)
  await heading(staff,'Calendar').waitFor()
  assert.equal(await staff.getByRole('link',{name:'Administration',exact:true}).count(),0)
  await navigate(staff,'/projects/'+privateProject.id)
  await staff.getByText('Project unavailable',{exact:true}).waitFor()
  assert.equal(await staff.getByText(privateProject.title,{exact:true}).count(),0)
  assert.deepEqual(await ok(employee.from('audit_engagements').select('id').eq('id',privateProject.id)),[])
  await staff.close()

  const calendar=await signedInPage(browser,calendarManager)
  await navigate(calendar,'/projects/'+privateProject.id)
  await heading(calendar,privateProject.title).waitFor()
  await navigate(calendar,'/administration')
  await heading(calendar,'Calendar categories').waitFor()
  await calendar.locator('.category-row select').first().waitFor()
  for (const title of [...privilegedSections,...configurationSections]) assert.equal(await heading(calendar,title).count(),0,title)
  await calendar.close()

  const adminApi=await existingRoleSession(officeAdmin.id)
  const admin=await signedInPage(browser,adminApi)
  await navigate(admin,'/administration')
  for (const title of ['Calendar categories',...configurationSections]) await heading(admin,title).waitFor()
  for (const title of privilegedSections) assert.equal(await heading(admin,title).count(),0,title)
  assert.equal(await admin.getByRole('button',{name:'Add account',exact:true}).count(),0)
  assert.deepEqual(await ok(adminApi.from('activity_logs').select('id').limit(1)),[])
  assert.equal((await adminApi.functions.invoke('accounts',{body:{action:'list'}})).error?.context?.status,403)
  await admin.close()

  const superApi=await existingRoleSession(superadmin.id)
  const management=await signedInPage(browser,superApi)
  await navigate(management,'/administration')
  for (const title of [...privilegedSections,...configurationSections]) await heading(management,title).waitFor()
  const accountRow=management.getByRole('table').getByText('qarouteemployee'+suffix,{exact:true})
  const nextAccounts=management.getByRole('navigation',{name:'Staff accounts pagination'}).getByRole('button',{name:'Next'})
  await Promise.race([accountRow.waitFor(),nextAccounts.waitFor()])
  while (!(await accountRow.count()) && await nextAccounts.isEnabled()) await nextAccounts.click()
  await accountRow.waitFor()
  await management.getByRole('button',{name:'Add account',exact:true}).click()
  await management.getByRole('dialog',{name:'Add staff account'}).waitFor()
  await management.keyboard.press('Escape')
  await management.getByRole('dialog',{name:'Add staff account'}).waitFor({state:'hidden'})
  console.log('Verified public and staff routes, project membership, Administration permissions, and account controls in Edge.')
} finally {
  const cleanup=await Promise.allSettled([
    (async()=>{await browser?.close()})(),
    ...sessions.map(api=>ok(api.auth.signOut({scope:'local'}))),
    (async()=>{
      if (privateProject) await ok(service.from('audit_engagements').delete().eq('id',privateProject.id))
      for (const id of fixtures) {
        await ok(service.from('activity_logs').delete().eq('entity','employee_training').eq('actor_id',id))
        await ok(service.auth.admin.deleteUser(id))
      }
    })(),
  ])
  for (const result of cleanup) if (result.status==='rejected') throw result.reason
}
