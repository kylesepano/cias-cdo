import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DateTime } from 'luxon'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(app.hostname),'Project report checks require a local CIAS app.')
const {service}=localConfig()
const nonce=randomBytes(6).toString('hex')
const password='ProjectQA'+nonce
const fixtures=[]
const projectTitle='QA project report '+nonce
const taskTitle='QA reviewed activity '+nonce
const month=DateTime.now().setZone('Asia/Manila').minus({months:1}).startOf('month')
const plannedStart=month.toISODate()
const completedOn=month.plus({days:3}).toISODate()
const due=month.plus({days:5}).toISODate()
const through=month.endOf('month').toISODate()
const ok=async request=>{
  const {data,error}=await request
  assert.equal(error,null,error?.message)
  return data
}
const heading=(page,title)=>page.getByRole('heading',{name:title,exact:true})
const navigate=(page,path)=>page.goto(new URL(path,app).href)
let browser,managerId

async function tabTo(page,target,{within}={}) {
  await target.waitFor()
  for (let step=0;step<80;step++) {
    if (await target.evaluate(element=>element===document.activeElement)) return
    await page.keyboard.press('Tab')
    if (within) assert.ok(await within.evaluate(dialog=>dialog.contains(document.activeElement) || document.activeElement===document.body))
  }
  assert.fail('Could not reach '+target+' using Tab')
}

const hasVisibleFocus=locator=>locator.evaluate(element=>{
  const style=getComputedStyle(element)
  return element===document.activeElement && element.matches(':focus-visible') && style.outlineStyle!=='none' && parseFloat(style.outlineWidth)>0
})

async function staff(label,capabilities=[]) {
  const username='qaproject'+label.toLowerCase()+nonce
  const name='QA '+label+' '+nonce
  const {user}=await ok(service.auth.admin.createUser({email:username+'@identity.cias.invalid',password,email_confirm:true}))
  fixtures.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username,full_name:name,capabilities,must_change_password:false}))
  return {id:user.id,username,name}
}

async function signIn(person,path,width) {
  const page=await browser.newPage({viewport:{width,height:900}})
  await navigate(page,path)
  await page.getByRole('textbox',{name:'Username'}).fill(person.username)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await page.getByRole('button',{name:'Account menu'}).waitFor()
  return page
}

try {
  const manager=await staff('Manager',['task:create'])
  managerId=manager.id
  const assignee=await staff('Assignee')
  const secondAssignee=await staff('Partner')
  const reviewer=await staff('Reviewer')
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})

  const projects=await signIn(manager,'/projects',1280)
  await projects.getByRole('button',{name:'New project',exact:true}).click()
  const newProject=projects.getByRole('dialog',{name:'New project'})
  await newProject.getByLabel('Project title').fill(projectTitle)
  await newProject.getByLabel('Planned start').fill(plannedStart)
  await newProject.getByLabel('Planned end').fill(due)
  await newProject.getByRole('button',{name:'Create project',exact:true}).click()
  await heading(projects,projectTitle).waitFor()
  const projectPath=new URL(projects.url()).pathname
  const checkPageWidth=async()=>assert.equal(await projects.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  const openProjectCard=async()=>{
    await navigate(projects,'/projects')
    await projects.getByLabel('Search projects').fill(projectTitle)
    const card=projects.getByRole('link',{name:new RegExp(projectTitle)})
    await card.waitFor()
    await checkPageWidth()
    await card.click()
    await heading(projects,projectTitle).waitFor()
    assert.equal(new URL(projects.url()).pathname,projectPath)
  }
  await openProjectCard()
  await projects.setViewportSize({width:320,height:568})
  await openProjectCard()
  const activityTrigger=projects.getByRole('button',{name:'New activity',exact:true})
  await tabTo(projects,activityTrigger)
  await projects.keyboard.press('Enter')
  const newActivity=projects.getByRole('dialog',{name:'New activity'})
  await newActivity.getByLabel('Activity title').fill(taskTitle)
  await newActivity.getByLabel('Start date').fill(plannedStart)
  await newActivity.getByLabel('Due date').fill(due)
  await newActivity.getByLabel('Search assign employees').fill(assignee.name)
  await newActivity.getByRole('checkbox',{name:assignee.name,exact:true}).check()
  await newActivity.getByLabel('Search assign employees').fill(secondAssignee.name)
  await newActivity.getByRole('checkbox',{name:secondAssignee.name,exact:true}).check()
  await newActivity.getByText(/2 selected/).waitFor()
  const picker=newActivity.getByRole('combobox',{name:'Independent reviewer'})
  await tabTo(projects,picker,{within:newActivity})
  assert.ok(await hasVisibleFocus(picker))
  await projects.keyboard.type(assignee.name)
  const unavailable=newActivity.getByRole('option',{name:assignee.name,exact:true})
  assert.equal(await unavailable.getAttribute('aria-disabled'),'true')
  await projects.keyboard.press('ArrowDown')
  assert.equal(await picker.getAttribute('aria-activedescendant'),null)
  await projects.keyboard.press('Enter')
  await newActivity.waitFor()
  await projects.keyboard.press('Escape')
  assert.equal(await picker.getAttribute('aria-expanded'),'false')
  await newActivity.waitFor()
  assert.ok(await hasVisibleFocus(picker))
  await projects.keyboard.type(reviewer.name)
  await projects.keyboard.press('ArrowDown')
  const option=newActivity.getByRole('option',{name:reviewer.name,exact:true})
  assert.equal(await picker.getAttribute('aria-activedescendant'),await option.getAttribute('id'))
  assert.equal(await option.getAttribute('data-highlighted'),'true')
  await projects.keyboard.press('Enter')
  assert.equal(await picker.inputValue(),reviewer.name)
  const assign=newActivity.getByRole('button',{name:'Assign activity',exact:true})
  await tabTo(projects,assign,{within:newActivity})
  assert.ok(await assign.evaluate(control=>{
    const bounds=control.getBoundingClientRect(), modal=control.closest('dialog').getBoundingClientRect()
    return bounds.left>=modal.left && bounds.right<=modal.right && bounds.top>=modal.top && bounds.bottom<=modal.bottom
  }))
  await projects.keyboard.press('Enter')
  await newActivity.waitFor({state:'hidden'})
  await activityTrigger.and(projects.locator(':focus-visible')).waitFor()
  await projects.keyboard.press('Enter')
  await newActivity.waitFor()
  await projects.keyboard.press('Escape')
  await newActivity.waitFor({state:'hidden'})
  await activityTrigger.and(projects.locator(':focus-visible')).waitFor()
  const progress=projects.getByRole('progressbar',{name:'Completed activities',exact:true})
  await progress.waitFor()
  assert.equal(await progress.getAttribute('aria-valuenow'),'0')

  await projects.getByRole('button',{name:'Timeline',exact:true}).click()
  const timeline=projects.getByRole('region',{name:'Project schedule',exact:true})
  const timelineTask=timeline.getByRole('button',{name:taskTitle,exact:true})
  await timelineTask.waitFor()
  await checkPageWidth()
  assert.ok(await timeline.evaluate(element=>element.scrollWidth>element.clientWidth))
  await timeline.focus()
  await projects.keyboard.press('ArrowRight')
  await projects.waitForFunction(()=>document.querySelector('.project-timeline').scrollLeft>0)
  await timelineTask.click()
  const timelineDetails=projects.getByRole('dialog',{name:taskTitle,exact:true})
  await timelineDetails.getByText(new RegExp(assignee.name+'.*'+secondAssignee.name+'|'+secondAssignee.name+'.*'+assignee.name)).waitFor()
  await projects.keyboard.press('Escape')
  await timelineDetails.waitFor({state:'hidden'})
  await projects.setViewportSize({width:1280,height:900})
  await checkPageWidth()
  assert.ok(await timeline.evaluate(element=>element.scrollWidth<=element.clientWidth+1))
  await timelineTask.click()
  await timelineDetails.waitFor()
  await projects.keyboard.press('Escape')
  await timelineDetails.waitFor({state:'hidden'})

  const work=await signIn(assignee,'/tasks',1280)
  const taskQueue=work.getByRole('navigation',{name:'Task queues'})
  await taskQueue.getByText('Assigned to me',{exact:true}).click()
  await work.getByRole('button',{name:new RegExp(taskTitle)}).click()
  const task=work.getByRole('dialog',{name:taskTitle,exact:true})
  await task.waitFor()
  const taskId=new URL(work.url()).searchParams.get('task')
  assert.ok(taskId)
  const assigned=await ok(service.from('task_assignees').select('user_id').eq('task_id',taskId))
  assert.deepEqual(new Set(assigned.map(row=>row.user_id)),new Set([assignee.id,secondAssignee.id]))
  const checkStatus=async status=>{
    const row=await ok(service.from('tasks').select('status').eq('id',taskId).single())
    assert.equal(row.status,status)
  }
  await navigate(work,'/?from='+due+'&through='+due)
  await work.getByRole('button',{name:'List',exact:true}).click()
  await work.getByLabel('Category',{exact:true}).selectOption('task-deadline')
  await work.getByText('Task due · '+taskTitle,{exact:true}).click()
  await task.waitFor()
  assert.equal(new URL(work.url()).searchParams.get('task'),taskId)
  await task.getByRole('button',{name:'Start work',exact:true}).click()
  await task.getByLabel('Work completed on').fill(completedOn)
  await task.getByRole('button',{name:'Submit for review',exact:true}).click()
  await task.getByRole('button',{name:'Submit for review',exact:true}).waitFor({state:'hidden'})
  await checkStatus('submitted')

  const reportPath='/reports?from='+plannedStart+'&through='+through
  await navigate(work,reportPath)
  await work.getByRole('button',{name:/^Annex B/}).click()
  assert.equal(await work.getByLabel('Activity date',{exact:true}).count(),0,'A submitted activity must wait for approval')
  await navigate(projects,projectPath)
  await progress.waitFor()
  assert.equal(await progress.getAttribute('aria-valuenow'),'0')

  const review=await signIn(reviewer,'/notifications',390)
  await review.getByRole('link',{name:/Task ready for review/}).click()
  const reviewTask=review.getByRole('dialog',{name:taskTitle,exact:true})
  await reviewTask.waitFor()
  await navigate(review,'/tasks?queue=review')
  const reviewTrigger=review.getByRole('button',{name:new RegExp(taskTitle)})
  await tabTo(review,reviewTrigger)
  await review.keyboard.press('Enter')
  await reviewTask.waitFor()
  await review.keyboard.press('Escape')
  await reviewTask.waitFor({state:'hidden'})
  await reviewTrigger.and(review.locator(':focus-visible')).waitFor()
  await review.keyboard.press('Enter')
  const begin=reviewTask.getByRole('button',{name:'Begin review',exact:true})
  await tabTo(review,begin,{within:reviewTask})
  assert.ok(await hasVisibleFocus(begin))
  await review.keyboard.press('Enter')
  await reviewTask.getByRole('button',{name:'Begin review',exact:true}).waitFor({state:'hidden'})
  await checkStatus('under_review')
  const approve=reviewTask.getByRole('button',{name:'Approve completion',exact:true})
  await tabTo(review,approve,{within:reviewTask})
  assert.ok(await hasVisibleFocus(approve))
  await review.keyboard.press('Enter')
  await reviewTask.getByRole('button',{name:'Approve completion',exact:true}).waitFor({state:'hidden'})
  await checkStatus('completed')
  await projects.reload()
  await projects.getByRole('progressbar',{name:'Completed activities',exact:true})
    .and(projects.locator('[aria-valuenow="100"]')).waitFor()

  await navigate(work,reportPath)
  await work.getByRole('button',{name:/^Annex B/}).click()
  const activityDate=work.getByLabel('Activity date',{exact:true})
  await activityDate.waitFor()
  assert.equal(await activityDate.inputValue(),completedOn)
  assert.equal(await work.locator('.draft-activity textarea').inputValue(),taskTitle)
  await work.getByRole('button',{name:'Save draft',exact:true}).click()
  await work.getByText('Draft saved',{exact:true}).waitFor()
  await work.reload()
  await work.getByLabel('Saved reports').selectOption(plannedStart+'|'+through)
  await work.getByRole('button',{name:/^Annex B/}).click()
  assert.equal(await activityDate.inputValue(),completedOn)
  assert.equal(await work.locator('.draft-activity textarea').inputValue(),taskTitle)
  console.log('Verified project assignment, task and calendar links, independent review, progress, and the saved monthly draft in Edge.')
  console.log('Verified project cards, timeline containment, and multi-employee assignment at 320 px and 1280 px.')
} finally {
  await browser?.close()
  if (managerId) {
    await ok(service.from('tasks').delete().eq('creator_id',managerId))
    await ok(service.from('audit_engagements').delete().eq('creator_id',managerId))
    await ok(service.from('activity_logs').delete().eq('actor_id',managerId))
  }
  if (fixtures.length) await ok(service.from('notifications').delete().in('recipient_id',fixtures))
  for (const id of fixtures) await ok(service.auth.admin.deleteUser(id))
}
