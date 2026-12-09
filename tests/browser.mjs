import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { DateTime } from 'luxon'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const {service,status} = localConfig()
const token=randomBytes(8).toString('hex')
const username='qa'+token
const starter='Temp'+token
const replacement='Pilot'+token
const person=await service.auth.admin.createUser({email:username+'@identity.cias.invalid',password:starter,email_confirm:true})
assert.equal(person.error,null,person.error?.message)
const id=person.data.user.id
const profile=await service.from('profiles').insert({id,username,full_name:'QA Workspace',designation:'Test Auditor',must_change_password:true})
assert.equal(profile.error,null,profile.error?.message)
const app=process.env.CIAS_APP_URL || 'http://127.0.0.1:5173'
const channel=process.env.CIAS_BROWSER_CHANNEL || 'msedge'
let browser
let privateEvent
let recurringEvent
let sharedEvent
try {
  const event=await service.from('calendar_events').insert({
    title:'QA private calendar '+token,category_id:'activity',starts_at:new Date().toISOString(),
    owner_id:id,visibility:'private',
  }).select('id,title').single()
  assert.equal(event.error,null,event.error?.message)
  privateEvent=event.data
  const series=await service.from('calendar_events').insert({
    title:'QA recurring calendar '+token,category_id:'activity',
    starts_at:DateTime.now().setZone('Asia/Manila').startOf('day').plus({hours:16,minutes:50}).toISO(),
    rrule:'FREQ=WEEKLY', owner_id:id,visibility:'office',
  }).select('id,title').single()
  assert.equal(series.error,null,series.error?.message)
  recurringEvent=series.data
  const shared=await service.from('calendar_events').insert({
    title:'QA shared calendar '+token,category_id:'activity',starts_at:new Date().toISOString(),visibility:'office',
  }).select('id,title').single()
  assert.equal(shared.error,null,shared.error?.message)
  sharedEvent=shared.data
  browser=await chromium.launch({channel,headless:true})
  const page=await browser.newPage({viewport:{width:1440,height:960},colorScheme:'light'})
  const errors=[]
  const requests=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>requests.push(request.url()))
  const snapshots=process.env.CIAS_TEST_SCREENSHOTS
  if (snapshots) await mkdir(snapshots,{recursive:true})
  const screenshot=name=>snapshots ? page.screenshot({path:snapshots+'/'+name+'.png',animations:'disabled'}) : Promise.resolve()
  const signIn=async password=>{
    await page.getByRole('textbox',{name:'Username'}).fill(username)
    await page.getByLabel('Password',{exact:true}).fill(password)
    await page.getByRole('button',{name:'Sign in',exact:true}).click()
  }
  await page.goto(app)
  await page.getByRole('heading',{name:'Calendar',exact:true}).waitFor()
  await page.getByRole('heading',{name:'Sign in to CIAS'}).waitFor()
  const themeToggle=page.getByRole('button',{name:'Dark mode',exact:true})
  assert.equal(await themeToggle.getAttribute('aria-pressed'),'false')
  await themeToggle.click()
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark')
  assert.equal(await page.locator('#staff-sign-in').evaluate(element=>getComputedStyle(element).backgroundColor),'rgb(23, 38, 34)')
  await page.reload()
  await themeToggle.waitFor()
  assert.equal(await themeToggle.getAttribute('aria-pressed'),'true')
  assert.equal(await page.getByText('Preview the recurring office schedules.',{exact:true}).count(),0)
  await page.getByRole('button',{name:'List',exact:true}).click()
  const recurring=page.getByRole('checkbox',{name:'Show recurring events'})
  assert.equal(await recurring.isChecked(),true)
  await page.getByText('No events in this period.',{exact:true}).waitFor()
  assert.equal(await page.getByText(recurringEvent.title,{exact:true}).count(),0)
  assert.equal(await page.getByText(privateEvent.title,{exact:true}).count(),0)
  assert.deepEqual(requests.filter(url=>url.startsWith(status.API_URL+'/rest/v1/')),[])
  await page.getByRole('button',{name:'Month',exact:true}).click()
  await screenshot('calendar-home')
  await signIn(starter)
  await page.getByRole('heading',{name:'Set your password'}).waitFor()
  await page.getByLabel('Current password',{exact:true}).fill(starter)
  await page.getByLabel('New password',{exact:true}).fill(replacement)
  await page.getByLabel('Confirm password',{exact:true}).fill(replacement)
  await page.getByRole('button',{name:'Change password',exact:true}).click()
  await page.getByRole('heading',{name:'Sign in to CIAS'}).waitFor()
  await signIn(replacement)
  await page.getByRole('heading',{name:'Calendar',exact:true}).waitFor()
  assert.equal(new URL(page.url()).pathname,'/')
  assert.equal(await themeToggle.getAttribute('aria-pressed'),'true')
  const nav=page.getByRole('navigation',{name:'Workspace navigation'})
  assert.equal(await nav.getByRole('link',{name:'Administration'}).count(),0)
  await page.getByRole('button',{name:'List',exact:true}).click()
  await page.getByText(privateEvent.title,{exact:true}).waitFor()
  await page.getByText(recurringEvent.title,{exact:true}).first().waitFor()
  await recurring.uncheck()
  await page.getByText(recurringEvent.title,{exact:true}).first().waitFor({state:'hidden'})
  assert.equal(await page.getByText(privateEvent.title,{exact:true}).isVisible(),true)
  await recurring.check()
  await page.getByText(recurringEvent.title,{exact:true}).first().click()
  await page.getByRole('dialog').getByText(/4:50 PM/i).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({state:'hidden'})
  await page.getByRole('link',{name:'Events list',exact:true}).click()
  await page.getByRole('heading',{name:'Events',exact:true}).waitFor()
  const rows=page.getByRole('list',{name:'Saved events'})
  const search=page.getByRole('searchbox',{name:'Search events'})
  await search.fill(token)
  await rows.getByText(recurringEvent.title,{exact:true}).waitFor()
  const readOnly=rows.getByRole('listitem').filter({hasText:sharedEvent.title})
  assert.equal(await readOnly.getByRole('button').count(),0)
  const recurrence=page.getByRole('combobox',{name:'Event recurrence'})
  await recurrence.selectOption('recurring')
  await rows.getByText(privateEvent.title,{exact:true}).waitFor({state:'hidden'})
  await rows.getByRole('button',{name:'Edit series',exact:true}).waitFor()
  await recurrence.selectOption('')
  const privateRow=rows.getByRole('listitem').filter({hasText:privateEvent.title})
  await privateRow.getByRole('button',{name:'Edit event',exact:true}).click()
  const editor=page.getByRole('dialog',{name:'Edit event',exact:true})
  const updatedTitle=privateEvent.title+' edited'
  await editor.getByLabel('Title',{exact:true}).fill(updatedTitle)
  await editor.getByRole('button',{name:'Save event',exact:true}).click()
  const updatedRow=rows.getByRole('listitem').filter({hasText:updatedTitle})
  await updatedRow.waitFor()
  await updatedRow.getByRole('button',{name:'Remove',exact:true}).click()
  const removal=page.getByRole('dialog',{name:'Remove event?',exact:true})
  await removal.getByRole('button',{name:'Keep event',exact:true}).click()
  await updatedRow.getByRole('button',{name:'Remove',exact:true}).click()
  await removal.getByRole('button',{name:'Remove event',exact:true}).click()
  await updatedRow.waitFor({state:'hidden'})
  await page.setViewportSize({width:390,height:844})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  await screenshot('event-list-mobile')
  await page.getByRole('button',{name:'Open navigation'}).click()
  await page.getByRole('dialog').getByRole('link',{name:'Dashboard'}).click()
  await page.getByRole('heading',{name:'Welcome, QA.'}).waitFor()
  await themeToggle.click()
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  await screenshot('dashboard-mobile')
  await page.getByRole('button',{name:'Account menu'}).click()
  await page.getByRole('button',{name:'Sign out'}).click()
  await page.getByRole('heading',{name:'Calendar',exact:true}).waitFor()
  await page.getByRole('link',{name:'Staff sign-in',exact:true}).click()
  await page.getByRole('textbox',{name:'Username'}).waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  await screenshot('calendar-home-mobile')
  assert.deepEqual(errors,[])
  console.log('Browser checks passed: calendar privacy, sign-in, calendar and event list, edit/removal, dashboard, and mobile navigation.')
} finally {
  await browser?.close()
  for (const event of [privateEvent,recurringEvent,sharedEvent].filter(Boolean)) {
    const removedEvent=await service.from('calendar_events').delete().eq('id',event.id)
    assert.equal(removedEvent.error,null,removedEvent.error?.message)
  }
  const deactivate=await service.rpc('account_lock',{target:id,deactivate:true})
  assert.equal(deactivate.error,null,deactivate.error?.message)
  const inbox=await service.from('notifications').delete().eq('recipient_id',id)
  assert.equal(inbox.error,null,inbox.error?.message)
  const eventHistory=await service.from('activity_logs').delete().eq('actor_id',id).eq('entity','event')
  assert.equal(eventHistory.error,null,eventHistory.error?.message)
  const removed=await service.auth.admin.deleteUser(id)
  assert.equal(removed.error,null,removed.error?.message)
}

