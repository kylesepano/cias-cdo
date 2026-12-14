import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'
import { employees } from '../src/office-simulator/data/employees.js'
import { originalDesign } from '../src/office-simulator/data/officeDesign.js'
import { activities } from '../src/office-simulator/sim/engine.js'

const {service}=localConfig()
const token=randomBytes(6).toString('hex')
const username='simprofile'+token
const password='OfficeQA'+token
const fullName='QA Linked Employee '+token
const officeDate='2030-04-02'
const ok=async response=>{
  const result=await response
  assert.equal(result.error,null,result.error?.message)
  return result.data
}
const {user}=await ok(service.auth.admin.createUser({email:username+'@identity.cias.invalid',password,email_confirm:true}))
let browser
let event
let colleague
const extraEvents=[]
const tasks=[]
try {
  await ok(service.from('profiles').insert({id:user.id,username,full_name:fullName,designation:'QA Auditor',must_change_password:false}))
  event=await ok(service.from('calendar_events').insert({owner_id:user.id,title:'QA approved leave '+token,visibility:'office',
    category_id:'leave',managed_leave:true,all_day:true,starts_at:officeDate+'T00:00:00+08:00',
    ends_at:'2030-04-03T00:00:00+08:00'}).select('id').single())
  const colleagueName='QA Colleague '+token
  colleague=(await ok(service.auth.admin.createUser({email:username+'peer@identity.cias.invalid',password,email_confirm:true}))).user
  await ok(service.from('profiles').insert({id:colleague.id,username:username+'peer',full_name:colleagueName,designation:'QA Auditor',must_change_password:false}))
  for (const visibility of ['private','office']) {
    const row=await ok(service.from('calendar_events').insert({owner_id:colleague.id,title:'QA '+visibility+' event '+token,
      category_id:'activity',visibility,starts_at:'2030-04-03T10:00:00+08:00'}).select('id').single())
    extraEvents.push(row.id)
  }
  for (const [creator,status] of [[colleague.id,'todo'],[user.id,'todo'],[user.id,'completed']]) {
    const row=await ok(service.from('tasks').insert({title:'QA '+(creator===colleague.id ? 'restricted' : status)+' task '+token,
      creator_id:creator,status,due_on:'2030-04-04'}).select('id').single())
    tasks.push(row.id)
    await ok(service.from('task_assignees').insert({task_id:row.id,user_id:colleague.id}))
  }
  const [first,second,third]=employees
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge',
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2})
  await page.route('**/rest/v1/office_simulator?*',route=>route.fulfill({json:{
    version:1,data:{design:originalDesign,defaultDesign:originalDesign,
      staff:[{...first,name:'QA avatar',employeeId:user.id},{...second,name:'Unlinked QA avatar'},
        {...third,name:'QA colleague avatar',employeeId:colleague.id}]},
  }}))
  const app=process.env.CIAS_APP_URL || 'http://127.0.0.1:5173'
  await page.goto(app)
  await page.getByRole('textbox',{name:'Username'}).fill(username)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await page.getByRole('button',{name:'Account menu'}).waitFor()
  await page.goto(app+'/office-simulator?employee=me')
  const panel=page.getByRole('region',{name:'CIAS employee information'})
  await panel.getByRole('heading',{name:fullName,exact:true}).waitFor()
  await panel.getByText('QA Auditor',{exact:true}).waitFor()
  assert.equal(await panel.getByRole('link',{name:'Message',exact:true}).count(),0)
  const canvas=page.locator('.office-simulator canvas')
  await canvas.waitFor()
  await page.waitForFunction(()=>{
    const canvas=document.querySelector('.office-simulator canvas')
    return canvas?.clientWidth>0 && canvas.width/canvas.clientWidth>1.4
  })
  await page.getByRole('button',{name:'Pause',exact:true}).click()
  const clock=await page.locator('.office-clock').innerText()
  const originalCanvas=await canvas.elementHandle()
  const simulator=page.locator('.office-simulator')
  const resume=page.getByRole('button',{name:'Resume',exact:true})
  const progress=await page.getByRole('progressbar',{name:'Day progress'}).getAttribute('aria-valuenow')
  const selectedSpeed=await simulator.locator('.speed-set [aria-pressed="true"]').getAttribute('aria-label')
  for (const viewport of [{width:1280,height:480},{width:320,height:568}]) {
    await page.setViewportSize(viewport)
    await page.waitForFunction(()=>{
      const canvas=document.querySelector('.office-simulator canvas')
      const area=canvas?.closest('.viewport')
      return area && Math.abs(area.clientWidth-canvas.clientWidth)<2 && Math.abs(area.clientHeight-canvas.clientHeight)<2
    })
    assert.ok(await canvas.evaluate(node=>node.clientHeight>=100 && node.clientWidth>=200))
    assert.equal(await originalCanvas.evaluate(node=>node===document.querySelector('.office-simulator canvas')),true)
    assert.equal(await simulator.locator('.speed-set [aria-pressed="true"]').getAttribute('aria-label'),selectedSpeed)
    assert.equal(await page.getByRole('progressbar',{name:'Day progress'}).getAttribute('aria-valuenow'),progress)
    assert.equal(await page.locator('.office-clock').innerText(),clock)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth || document.documentElement.scrollHeight>innerHeight),false)
    for (const name of ['Zoom in','Pan down','Resume','Office settings','Employee status legend']) {
      const control=simulator.getByRole('button',{name,exact:true})
      const bounds=await control.evaluate(button=>{
        const rect=button.getBoundingClientRect()
        const parent=button.closest('.viewport')?.getBoundingClientRect()
        return {rect:rect.toJSON(),clipBottom:parent?.bottom ?? innerHeight}
      })
      const {rect,clipBottom}=bounds
      assert.ok(rect.width>0 && rect.height>0 && rect.left>=0 && rect.right<=viewport.width && rect.top>=0 &&
        rect.bottom<=viewport.height && rect.bottom<=clipBottom+1,
      `${name} must fit at ${viewport.width} × ${viewport.height} (${JSON.stringify(bounds)})`)
    }
    await simulator.getByRole('button',{name:'Office settings',exact:true}).click()
    const resizedSettings=page.getByRole('dialog',{name:'Office settings'})
    await resizedSettings.getByLabel('Attendance date').waitFor()
    await resizedSettings.getByRole('button',{name:'Close',exact:true}).click()
    await panel.getByRole('heading',{name:fullName,exact:true}).waitFor()
    await resume.waitFor()
  }
  await page.setViewportSize({width:390,height:844})
  await page.getByRole('button',{name:'Office settings'}).click()
  const settings=page.getByRole('dialog',{name:'Office settings'})
  const graphics=settings.getByRole('checkbox',{name:'Low graphics'})
  await graphics.check()
  await page.waitForFunction(()=>{
    const canvas=document.querySelector('.office-simulator canvas')
    return canvas?.clientWidth>0 && canvas.width/canvas.clientWidth<0.8
  })
  assert.equal(await originalCanvas.evaluate(node=>node===document.querySelector('.office-simulator canvas')),true)
  assert.equal(await page.locator('.office-clock').innerText(),clock)
  await settings.getByRole('button',{name:'Close',exact:true}).click()
  await page.getByRole('button',{name:'Resume',exact:true}).waitFor()
  const enterFullscreen=page.getByRole('button',{name:'Enter fullscreen',exact:true})
  const exitFullscreen=page.getByRole('button',{name:'Exit fullscreen',exact:true})
  await enterFullscreen.click()
  await exitFullscreen.waitFor()
  assert.equal(await exitFullscreen.getAttribute('aria-pressed'),'true')
  assert.equal(await page.evaluate(()=>document.fullscreenElement?.classList.contains('office-simulator')),true)
  assert.equal(await originalCanvas.evaluate(node=>node===document.querySelector('.office-simulator canvas')),true)
  const legendButton=page.getByRole('button',{name:'Employee status legend',exact:true})
  await legendButton.click()
  const legend=page.getByRole('dialog',{name:'Employee status legend',exact:true})
  const activity=legend.getByRole('region',{name:'Simulated activity',exact:true})
  const availability=legend.getByRole('region',{name:'Scheduled availability',exact:true})
  assert.deepEqual(await activity.getByRole('listitem').allTextContents(),Object.values(activities).map(entry=>entry.label))
  assert.deepEqual(await activity.locator('.activity-badge').evaluateAll(badges=>badges.map(badge=>badge.classList[1])),
    Object.values(activities).map(entry=>'tone-'+entry.tone))
  await availability.getByText('On approved leave',{exact:true}).waitFor()
  await activity.getByText(/do not verify physical attendance/).waitFor()
  await page.keyboard.press('Escape')
  await legend.waitFor({state:'hidden'})
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Employee status legend')
  await page.getByRole('button',{name:'Zoom in',exact:true}).click()
  await exitFullscreen.click()
  await enterFullscreen.waitFor()
  assert.equal(await enterFullscreen.getAttribute('aria-pressed'),'false')
  assert.equal(await page.locator('.office-clock').innerText(),clock)
  await panel.getByRole('heading',{name:fullName,exact:true}).waitFor()
  await enterFullscreen.click()
  await exitFullscreen.waitFor()
  await page.evaluate(()=>document.exitFullscreen())
  await enterFullscreen.waitFor()
  assert.equal(await originalCanvas.evaluate(node=>node===document.querySelector('.office-simulator canvas')),true)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  await page.reload()
  await page.getByRole('button',{name:'Office settings'}).click()
  assert.equal(await graphics.isChecked(),true)
  await graphics.uncheck()
  await page.waitForFunction(()=>{
    const canvas=document.querySelector('.office-simulator canvas')
    return canvas?.clientWidth>0 && canvas.width/canvas.clientWidth>1.4
  })
  await page.getByLabel('Attendance date').fill(officeDate)
  await page.getByRole('dialog',{name:'Office settings'}).getByRole('button',{name:'Close',exact:true}).click()
  await panel.getByText('On approved leave',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  await panel.getByRole('link',{name:'View employee schedule'}).click()
  const profile=page.getByRole('dialog',{name:fullName,exact:true})
  const schedule=profile.getByRole('region',{name:'Employee schedule'})
  assert.equal(await schedule.getByLabel('Schedule date').inputValue(),officeDate)
  await schedule.getByRole('link',{name:/QA approved leave/}).waitFor()
  await profile.getByRole('button',{name:'Close',exact:true}).click()
  assert.equal(new URL(page.url()).searchParams.has('employee'),false)
  await page.goto(app+'/office-simulator?employee=me')
  await panel.getByRole('link',{name:'View employee profile'}).click()
  await profile.getByRole('button',{name:'Overview',exact:true,pressed:true}).waitFor()
  await page.goto(app+'/office-simulator')
  await page.getByRole('button',{name:/^Unlinked QA avatar/}).click()
  await page.getByRole('heading',{name:'Unlinked QA avatar',exact:true}).waitFor()
  assert.equal(await panel.count(),0)
  await page.setViewportSize({width:320,height:568})
  await page.getByRole('button',{name:'Team directory',exact:true}).click()
  const search=page.getByRole('searchbox',{name:'Search office team'})
  await search.waitFor()
  await page.getByRole('button',{name:'Locate QA avatar',exact:true}).scrollIntoViewIfNeeded()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth || document.documentElement.scrollHeight>innerHeight),false)
  await page.setViewportSize({width:1280,height:480})
  await search.waitFor()
  await page.getByRole('button',{name:'Locate QA avatar',exact:true}).scrollIntoViewIfNeeded()
  await page.setViewportSize({width:1440,height:960})
  await search.fill('no fixture matches this')
  await page.getByText('No matching employees.',{exact:true}).waitFor()
  await search.fill(fullName.toUpperCase())
  await page.getByRole('button',{name:'Locate QA avatar',exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'Locate Unlinked QA avatar',exact:true}).count(),0)
  await page.getByRole('button',{name:'Office settings'}).click()
  await page.getByLabel('Attendance date').fill(officeDate)
  await page.getByRole('dialog',{name:'Office settings'}).getByRole('button',{name:'Close',exact:true}).click()
  await page.getByRole('button',{name:'Go to time'}).waitFor()
  await page.getByRole('button',{name:'Locate QA avatar',exact:true}).click()
  await panel.getByRole('heading',{name:fullName,exact:true}).waitFor()
  await page.locator('.follow-state').getByText(/^QA avatar · /).waitFor()
  await page.getByRole('button',{name:'Close profile',exact:true}).click()
  await panel.waitFor({state:'hidden'})
  assert.equal(await search.inputValue(),fullName.toUpperCase())
  await search.fill('qa auditor')
  await page.getByRole('button',{name:'Locate QA colleague avatar',exact:true}).waitFor()
  await page.getByLabel('Preview time').fill('10:00')
  await page.getByRole('button',{name:'Go to time'}).click()
  const avatarLabel=page.getByRole('button',{name:'View QA colleague avatar in office',exact:true})
  await avatarLabel.waitFor()
  await page.getByRole('button',{name:'Locate QA colleague avatar',exact:true}).click()
  await page.locator('.follow-state').getByText('Located QA colleague avatar',{exact:true}).waitFor()
  await page.waitForFunction(()=>{
    const view=document.querySelector('.viewport').getBoundingClientRect()
    const label=document.querySelector('[aria-label="View QA colleague avatar in office"]').getBoundingClientRect()
    return Math.abs(label.left+label.width/2-view.left-view.width/2)<30
  })
  await page.getByRole('button',{name:'Reset camera',exact:true}).click()
  await page.locator('.follow-state').waitFor({state:'hidden'})
  await page.goto(app+'/office-simulator?employee='+colleague.id)
  await panel.getByRole('heading',{name:colleagueName,exact:true}).waitFor()
  await page.getByRole('button',{name:'Office settings'}).click()
  await page.getByLabel('Attendance date').fill(officeDate)
  await page.getByRole('dialog',{name:'Office settings'}).getByRole('button',{name:'Close',exact:true}).click()
  const upcoming=panel.getByRole('region',{name:'Upcoming work'})
  await upcoming.getByRole('link',{name:'QA office event '+token,exact:true}).waitFor()
  const taskLink=upcoming.getByRole('link',{name:new RegExp('QA todo task '+token)})
  assert.equal(await taskLink.getAttribute('href'),'/tasks?task='+tasks[1])
  assert.doesNotMatch(await upcoming.innerText(),/QA private event|QA restricted task|QA completed task/)
  await panel.getByRole('link',{name:'Message',exact:true}).click()
  await page.waitForURL(url=>url.pathname==='/messages' && url.searchParams.get('person')===colleague.id)
  const composer=page.getByRole('dialog',{name:'New conversation'})
  const recipient=composer.locator('option[value="'+colleague.id+'"]')
  await recipient.waitFor({state:'attached'})
  assert.equal(await recipient.evaluate(option=>option.selected),true)
  console.log('Verified simulator status legend, fullscreen, graphics, playback, search and locate, employee links, and Message shortcut in Edge.')
  console.log('Verified canvas sizing, primary controls, directory access and paused playback across 1280 × 480 and 320 × 568 viewports.')
} finally {
  await browser?.close()
  if (event) await ok(service.from('calendar_events').delete().eq('id',event.id))
  if (extraEvents.length) await ok(service.from('calendar_events').delete().in('id',extraEvents))
  if (tasks.length) await ok(service.from('tasks').delete().in('id',tasks))
  await ok(service.from('notifications').delete().in('recipient_id',[user.id,...(colleague ? [colleague.id] : [])]))
  if (colleague) await ok(service.auth.admin.deleteUser(colleague.id))
  await ok(service.auth.admin.deleteUser(user.id))
}
