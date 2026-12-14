import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DateTime } from 'luxon'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(app.hostname),'Audit checks require a local CIAS app.')
const {service}=localConfig()
const nonce=randomBytes(6).toString('hex')
const password='AuditQA'+nonce
const title='QA standalone audit '+nonce
const taskTitle='QA audit task '+nonce
const milestoneTitle='QA audit milestone '+nonce
const today=DateTime.now().setZone('Asia/Manila').toISODate()
const fixtures=[]
let browser,leadId

const ok=async request=>{
  const {data,error}=await request
  assert.equal(error,null,error?.message)
  return data
}
const navigate=(page,path)=>page.goto(new URL(path,app).href)
const heading=(page,name)=>page.getByRole('heading',{name,exact:true})
const tab=(page,name)=>page.getByRole('navigation',{name:'Audit workspace'}).getByRole('link',{name,exact:true})
const button=(page,name)=>page.getByRole('button',{name,exact:true})

async function provision(role,capabilities=[]) {
  const username='qaaudit'+role.toLowerCase()+nonce
  const name='QA Audit '+role+' '+nonce
  const {user}=await ok(service.auth.admin.createUser({email:username+'@identity.cias.invalid',password,email_confirm:true}))
  fixtures.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username,full_name:name,capabilities,must_change_password:false}))
  return {id:user.id,username,name}
}

async function signIn(person,path,width=1280) {
  const page=await browser.newPage({viewport:{width,height:900}})
  await navigate(page,path)
  await page.getByRole('textbox',{name:'Username'}).fill(person.username)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await button(page,'Sign in').click()
  await button(page,'Account menu').waitFor()
  return page
}

async function calendar(page,category) {
  await navigate(page,'/?from='+today+'&through='+today)
  await button(page,'List').click()
  await page.getByLabel('Category',{exact:true}).selectOption(category)
}

try {
  const lead=await provision('Lead',['engagement:create','task:create','task:review'])
  leadId=lead.id
  const member=await provision('Member')
  const outsider=await provision('Outsider',['task:review'])
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})
  const manager=await signIn(lead,'/engagements')
  await button(manager,'New engagement').click()
  const engagement=manager.getByRole('dialog',{name:'New audit engagement'})
  await engagement.getByLabel('Engagement title').fill(title)
  await engagement.getByLabel('Audited office').fill('QA Office')
  await engagement.getByLabel('Reference code').fill('QA-'+nonce)
  await engagement.getByLabel('Lead auditor').selectOption(lead.id)
  await engagement.getByLabel('Planned start').fill(today)
  await engagement.getByLabel('Planned end').fill(today)
  await engagement.getByRole('checkbox',{name:member.name,exact:true}).check()
  await button(engagement,'Create engagement').click()
  await manager.getByRole('link',{name:title,exact:true}).click()
  await heading(manager,title).waitFor()
  const workspace=new URL(manager.url()).pathname
  const id=workspace.split('/').at(-1)

  await button(manager,'New task').click()
  const assignment=manager.getByRole('dialog',{name:'New task'})
  await assignment.getByLabel('Task title').fill(taskTitle)
  await assignment.getByLabel('Start date').fill(today)
  await assignment.getByLabel('Due date').fill(today)
  const reviewer=assignment.getByLabel('Independent reviewer',{exact:true})
  await reviewer.selectOption(lead.id)
  assert.deepEqual(await reviewer.locator('option').evaluateAll(options=>options.map(option=>option.value)),['',lead.id])
  await assignment.getByRole('checkbox',{name:member.name,exact:true}).check()
  await button(assignment,'Assign task').click()
  await assignment.waitFor({state:'hidden'})
  const createdTask=await ok(service.from('tasks').select('id,reviewer_id').eq('engagement_id',id).single())
  assert.equal(createdTask.reviewer_id,lead.id)

  await tab(manager,'Milestones').click()
  await button(manager,'New milestone').click()
  const milestone=manager.getByRole('dialog',{name:'New milestone'})
  await milestone.getByLabel('Milestone title').fill(milestoneTitle)
  await milestone.getByLabel('Target date').fill(today)
  await milestone.getByLabel('Description',{exact:true}).fill('Verify milestone access.')
  await button(milestone,'Save milestone').click()
  await button(manager,milestoneTitle).waitFor()

  const worker=await signIn(member,workspace,390)
  await heading(worker,title).waitFor()
  await worker.getByText('0 of 1 tasks completed',{exact:true}).waitFor()
  await tab(worker,'Schedule').click()
  await worker.getByRole('button',{name:new RegExp(milestoneTitle)}).waitFor()
  await worker.getByRole('button',{name:new RegExp(taskTitle)}).waitFor()
  await calendar(worker,'audit-milestone')
  await worker.getByText('Audit milestone: '+milestoneTitle,{exact:true}).click()
  const details=worker.getByRole('dialog',{name:milestoneTitle,exact:true})
  await details.getByText('Verify milestone access.',{exact:true}).waitFor()
  assert.equal(new URL(worker.url()).pathname,workspace)
  assert.equal(await button(details,'Save milestone').count(),0)
  const milestonePath=new URL(worker.url()).pathname+new URL(worker.url()).search

  await navigate(worker,'/tasks?queue=mine')
  await worker.getByRole('button',{name:new RegExp(taskTitle)}).waitFor()
  await calendar(worker,'task-deadline')
  await worker.getByText('Task due · '+taskTitle,{exact:true}).click()
  const task=worker.getByRole('dialog',{name:taskTitle,exact:true})
  await button(task,'Start work').click()
  assert.equal(new URL(worker.url()).searchParams.get('task'),createdTask.id)
  await button(task,'Submit for review').click()
  await button(task,'Submit for review').waitFor({state:'hidden'})
  await navigate(manager,'/notifications')
  await manager.getByRole('link',{name:/Task ready for review/}).click()
  const review=manager.getByRole('dialog',{name:taskTitle,exact:true})
  await button(review,'Approve completion').click()
  await button(review,'Approve completion').waitFor({state:'hidden'})
  await navigate(worker,workspace)
  await worker.getByText('1 of 1 tasks completed',{exact:true}).waitFor()
  assert.equal(await worker.getByRole('progressbar',{name:'Visible task progress'}).getAttribute('value'),'100')

  const excluded=await signIn(outsider,milestonePath)
  await heading(excluded,'Engagement unavailable').waitFor()
  assert.equal(await excluded.getByText(milestoneTitle,{exact:true}).count(),0)
  await navigate(excluded,'/tasks?task='+createdTask.id)
  await excluded.getByText('This task is unavailable',{exact:true}).waitFor()
  await calendar(excluded,'audit-milestone')
  await excluded.getByText('No events in this period.',{exact:true}).waitFor()
  assert.equal(await excluded.getByText('Audit milestone: '+milestoneTitle,{exact:true}).count(),0)
  console.log('Verified standalone audit creation, eligible reviewer choices, member task and milestone links, progress, and nonmember denial in Edge.')
} finally {
  await browser?.close()
  if (leadId) {
    await ok(service.from('tasks').delete().eq('creator_id',leadId))
    await ok(service.from('audit_engagements').delete().eq('creator_id',leadId))
    await ok(service.from('activity_logs').delete().eq('actor_id',leadId))
  }
  if (fixtures.length) await ok(service.from('notifications').delete().in('recipient_id',fixtures))
  for (const id of fixtures) await ok(service.auth.admin.deleteUser(id))
}
