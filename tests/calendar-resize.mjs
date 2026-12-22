import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {chromium} from 'playwright-core'
import {localConfig} from '../scripts/local-config.mjs'
const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Calendar resize QA requires a local app.')
const suffix=randomBytes(5).toString('hex'),password='ResizeQA'+suffix,date='2027-02-15',title='Resize event '+suffix
const ok=async q=>{const{data,error}=await q;assert.equal(error,null,error?.message);return data}
let browser,userId,eventId
try{
  const email='qaresize'+suffix+'@identity.cias.invalid'
  const{user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));userId=user.id
  await ok(service.from('profiles').insert({id:userId,username:'qaresize'+suffix,full_name:'Calendar resize QA',capabilities:['calendar:manage'],must_change_password:false}))
  const api=client(),{session}=await ok(api.auth.signInWithPassword({email,password}))
  eventId=await ok(api.rpc('save_event',{target:null,data:{title,description:'Resize regression fixture',category_id:'activity',starts_at:date+'T01:00:00Z',ends_at:date+'T02:00:00Z',all_day:false,rrule:null,visibility:'office',public_calendar:true},attendees:[]}))
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})
  const contexts=[]
  for(const authenticated of[false,true]){
    const context=await browser.newContext({viewport:{width:1440,height:1000}});contexts.push(context)
    if(authenticated)await context.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},{key:api.auth.storageKey,value:JSON.stringify(session)})
    const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message))
    await page.goto(app.origin+'/');await page.getByLabel('Jump to calendar date',{exact:true}).fill(date);await page.getByRole('button',{name:'Go to date',exact:true}).click()
    await page.locator('.calendar-toolbar').getByRole('heading',{name:'February 2027',exact:true}).waitFor()
    const check=async(width,height)=>{
      await page.setViewportSize({width,height})
      await page.waitForFunction(mobile=>{
        const root=document.querySelector('.calendar-card')
        if(!root || root.classList.contains('calendar-compact')!==mobile)return false
        const cells=[...root.querySelectorAll('.fc-daygrid-day')]
        return cells.length>0 && cells.every(cell=>{
          const number=cell.querySelector('.fc-daygrid-day-number')
          const expected=String(Number(cell.getAttribute('data-date').slice(-2)))
          return number && (mobile ? number.querySelectorAll('.calendar-date-number').length===1 : number.querySelectorAll('.calendar-date-content').length===0 && number.textContent.trim()===expected)
        })
      },width<=650,{timeout:10000})
      assert.equal(await page.locator('.calendar-toolbar').getByRole('heading',{name:'February 2027',exact:true}).count(),1,'Resize preserves the navigated month')
      assert.ok(await page.evaluate(width=>document.documentElement.scrollWidth<=width+1,width),'Calendar fits the physical viewport')
      if(width<=650){
        await page.locator('.fc-daygrid-day[data-date="'+date+'"] .fc-daygrid-day-number').click()
        await page.getByRole('region',{name:'Selected day agenda',exact:true}).getByText(title,{exact:true}).waitFor()
      }else await page.locator('.fc-daygrid-event').filter({hasText:title}).waitFor()
    }
    for(const [width,height]of[[1440,1000],[390,844],[1440,1000],[650,700],[651,700],[899,700],[900,650],[1024,520],[390,600],[1440,1000]])await check(width,height)
    // Repeated breakpoint toggles must not accumulate old portal nodes.
    for(let i=0;i<3;i++){await check(390,700);await check(1440,1000)}
    await page.getByRole('button',{name:'Dark mode',exact:true}).click();await check(390,700);await check(1440,1000)
    await page.getByRole('group',{name:'Calendar view',exact:true}).getByRole('button',{name:'Week',exact:true}).click()
    await page.locator('.fc-timeGridWeek-view').waitFor();await page.setViewportSize({width:390,height:700});await page.locator('.fc-listWeek-view').waitFor();await page.setViewportSize({width:1440,height:1000});await page.locator('.fc-timeGridWeek-view').waitFor()
    await page.getByRole('group',{name:'Calendar view',exact:true}).getByRole('button',{name:'Month',exact:true}).click();await check(1440,1000)
    assert.equal(errors.length,0,'No browser rendering errors')
    if(authenticated)await page.screenshot({path:process.env.TEMP+'/cias-calendar-resize-fixed.png'})
    console.log('PASS '+(authenticated?'staff':'signed-out')+' calendar: single date per cell, repeated mobile/desktop/height transitions, month retention, events/agenda, week switching and dark mode.')
  }
}finally{
  await browser?.close()
  if(eventId){await ok(service.from('event_attendees').delete().eq('event_id',eventId));await ok(service.from('calendar_events').delete().eq('id',eventId))}
  if(userId){await ok(service.from('notifications').delete().eq('recipient_id',userId));await ok(service.from('activity_logs').delete().eq('actor_id',userId));await ok(service.auth.admin.deleteUser(userId))}
}
