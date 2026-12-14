import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const {service,client}=localConfig()
const nonce=randomBytes(8).toString('hex')
const password='Report'+nonce
const ids=[]
let browser
let attendanceEvent
const ok=async promise=>{
  const result=await promise
  assert.equal(result.error,null,result.error?.message)
  return result.data
}
async function person(suffix, name, capabilities=[]) {
  const username='qareport'+nonce+suffix
  const email=username+'@identity.cias.invalid'
  const created=await ok(service.auth.admin.createUser({email,password,email_confirm:true}))
  ids.push(created.user.id)
  await ok(service.from('profiles').insert({id:created.user.id,username,full_name:name,designation:'Auditor',capabilities,must_change_password:false}))
  return {id:created.user.id,username,email}
}
const folder=process.env.CIAS_REPORT_QA_DIR || await mkdtemp(join(tmpdir(),'cias-report-test-'))
await mkdir(folder,{recursive:true})

async function signIn(page, username) {
  await page.goto(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
  await page.getByRole('textbox',{name:'Username'}).fill(username)
  await page.getByLabel('Password',{exact:true}).fill(password)
  const [response]=await Promise.all([
    page.waitForResponse(reply=>new URL(reply.url()).pathname==='/functions/v1/accounts' && reply.request().method()==='POST'),
    page.getByRole('button',{name:'Sign in',exact:true}).click(),
  ])
  assert.ok(response.ok(),`Accounts sign-in returned HTTP ${response.status()}`)
  await page.getByRole('button',{name:'Account menu'}).waitFor()
}

async function checkReportLayout(page,...controls) {
  for (const control of controls) await control.waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Reports page overflows horizontally')
  for (const control of controls) assert.ok(await control.evaluate(element=>{
    const box=element.getBoundingClientRect()
    const card=element.closest('.card').getBoundingClientRect()
    return box.width>0 && box.left>=card.left-1 && box.right<=card.right+1 && box.right<=innerWidth
  }),`${control} must fit inside its report card`)
}

try {
  const author=await person('a','Casey Example')
  const colleague=await person('b','Taylor Example',['reports:view','calendar:manage'])
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:1280,height:900}})
  await signIn(page,author.username)
  await page.getByRole('link',{name:'Reports',exact:true}).click()
  await page.getByRole('heading',{name:'My accomplishment draft'}).waitFor()
  const from=page.getByLabel('From',{exact:true})
  const through=page.getByLabel('Through',{exact:true})
  const applyDates=page.getByRole('button',{name:'Apply dates',exact:true})
  const annexA=page.getByRole('button',{name:/^Annex A/})
  const annexB=page.getByRole('button',{name:/^Annex B/})
  const saveDraft=page.getByRole('button',{name:'Save draft',exact:true})
  const downloadWord=page.getByRole('button',{name:'Download Word',exact:true})
  await checkReportLayout(page,from,through,applyDates,annexA,annexB,saveDraft,downloadWord)
  await page.setViewportSize({width:320,height:568})
  await checkReportLayout(page,from,through,applyDates,annexA,annexB,saveDraft,downloadWord)
  await page.getByLabel('From',{exact:true}).fill('2026-10-01')
  await page.getByLabel('Through',{exact:true}).fill('2026-10-31')
  await page.getByRole('button',{name:'Apply dates'}).click()
  assert.equal(await page.getByRole('heading',{name:'Office report',exact:true}).count(),0)
  await page.getByLabel('Division or section').fill('Audit Operations')
  await page.getByLabel('Date prepared').fill('2026-11-05')
  await page.getByLabel('Reviewer name').fill('Jordan Sample')
  await page.getByLabel('Reviewer position').fill('Audit Supervisor')
  await page.getByRole('button',{name:'Add task',exact:true}).click()
  await page.getByLabel('Task or responsibility').fill('Reviewed controls & prepared documentation.')
  await page.getByLabel('Target output').fill('1')
  await page.getByLabel('Actual accomplishment').fill('1')
  await page.getByLabel('Remarks',{exact:true}).fill('Completed')
  await checkReportLayout(page,page.getByLabel('Task or responsibility'),page.getByLabel('Actual accomplishment'),
    page.getByRole('button',{name:'Remove task 1'}))
  await page.getByLabel('Total task groups accomplished').fill('1')
  await page.getByLabel('Total tasks ongoing').fill('None reported')
  await page.getByLabel('Summary',{exact:true}).fill('Reviewed process documentation.\nSubmitted the working notes.')
  await page.getByLabel('Issues and challenges',{exact:true}).fill('Some records arrived after the scheduled review.')
  await page.getByLabel('Recommendations and action plans',{exact:true}).fill('Confirm document availability before the next review.')
  await page.getByRole('button',{name:'Annex B',exact:false}).click()
  await page.getByRole('button',{name:'Add activity',exact:true}).click()
  await page.getByLabel('Activity date',{exact:true}).fill('2026-10-08')
  await page.getByLabel('Activity',{exact:true}).fill('Discussed the documented controls with process owners.')
  await checkReportLayout(page,page.getByLabel('Activity date',{exact:true}),page.locator('.draft-activity textarea'),
    page.getByRole('button',{name:'Remove activity 1'}),saveDraft)
  await page.getByRole('button',{name:'Save draft',exact:true}).click()
  await page.getByText('Draft saved',{exact:true}).waitFor()

  const other=client()
  await ok(other.auth.signInWithPassword({email:colleague.email,password}))
  assert.deepEqual(await ok(other.from('accomplishment_report_drafts').select('content').eq('owner_id',author.id)),[])
  await ok(other.auth.signOut({scope:'local'}))
  const own=client()
  await ok(own.auth.signInWithPassword({email:author.email,password}))
  const saved=await ok(own.from('accomplishment_report_drafts').select('*').single())
  assert.equal(saved.revision,1)
  const stale=await own.rpc('save_accomplishment_report',{
    from_date:saved.period_start,to_date:saved.period_end,draft:saved.content,expected_revision:0,
  })
  assert.match(stale.error?.message || '',/changed in another tab/i)
  await ok(own.auth.signOut({scope:'local'}))

  await page.reload()
  await page.getByLabel('Saved reports').selectOption('2026-10-01|2026-10-31')
  await page.getByLabel('Task or responsibility').waitFor()
  assert.equal(await page.getByLabel('Task or responsibility').inputValue(),'Reviewed controls & prepared documentation.')
  await annexB.click()
  assert.equal(await page.getByLabel('Activity date',{exact:true}).inputValue(),'2026-10-08')
  assert.equal(await page.locator('.draft-activity textarea').inputValue(),'Discussed the documented controls with process owners.')
  await checkReportLayout(page,page.getByLabel('Saved reports'),page.getByLabel('Activity date',{exact:true}),downloadWord)
  for (const [annex,tab] of [['A',annexA],['B',annexB]]) {
    await tab.click()
    const downloaded=page.waitForEvent('download')
    await downloadWord.click()
    const file=await downloaded
    assert.equal(file.suggestedFilename(),`CIAS-Annex-${annex}-2026-10-01-to-2026-10-31.docx`)
    const xml=strFromU8(unzipSync(await readFile(await file.path()))['word/document.xml'])
    assert.match(xml,annex==='A' ? /Reviewed controls &amp; prepared documentation/ : /Discussed the documented controls/)
  }
  await page.setViewportSize({width:1280,height:900})
  await annexA.click()
  await checkReportLayout(page,from,through,applyDates,annexA,annexB,downloadWord,page.getByLabel('Task or responsibility'))
  await page.getByRole('textbox',{name:/Recommendations and action plans/}).fill('Confirm record availability before the next review.')
  assert.ok(await page.getByRole('button',{name:'Submit report',exact:true}).isDisabled())
  await page.getByRole('button',{name:'Save draft',exact:true}).click()
  await page.getByText('Draft saved',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Submit report',exact:true}).click()
  const confirmation=page.getByRole('dialog',{name:'Submit accomplishment report'})
  await confirmation.getByRole('button',{name:'Keep draft'}).click()
  await page.getByText('Draft saved',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Submit report',exact:true}).click()
  await confirmation.getByRole('button',{name:'Confirm submission'}).click()
  await page.getByRole('heading',{name:'My accomplishment report',exact:true}).waitFor()
  await page.getByRole('option',{name:/Submitted/}).waitFor({state:'attached'})
  await page.reload()
  await page.getByLabel('Saved reports').selectOption('2026-10-01|2026-10-31')
  await page.getByRole('heading',{name:'My accomplishment report',exact:true}).waitFor()
  assert.ok(await page.getByLabel('Task or responsibility').isDisabled())
  assert.equal(await page.getByRole('button',{name:'Save draft',exact:true}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Submit report',exact:true}).count(),0)
  for (const annex of ['A','B']) {
    await page.getByRole('button',{name:'Annex '+annex,exact:false}).click()
    await checkReportLayout(page,downloadWord,annex==='A' ? page.getByLabel('Task or responsibility') : page.getByLabel('Activity date',{exact:true}))
    const [download]=await Promise.all([
      Promise.race([
        page.waitForEvent('download',{timeout:30000}),
        page.getByRole('alert').waitFor().then(async()=>{throw new Error(await page.getByRole('alert').innerText())}),
      ]),
      page.getByRole('button',{name:'Download Word',exact:true}).click(),
    ])
    assert.equal(download.suggestedFilename(),'CIAS-Annex-'+annex+'-2026-10-01-to-2026-10-31.docx')
    const name=join(folder,'generated-'+annex+'.docx')
    await download.saveAs(name)
    const parts=unzipSync(await readFile(name))
    const body=strFromU8(parts['word/document.xml'])
    assert.match(body,/CASEY EXAMPLE/)
    assert.match(body,/October 1–31, 2026/)
    assert.doesNotMatch(body,/\{\{\w+\}\}|AGIS|DACALOS/)
    assert.match(body,annex==='A' ? /Reviewed controls &amp; prepared documentation/ : /Discussed the documented controls/)
    if (annex==='A') assert.match(body,/Confirm record availability before the next review/)
    if (annex==='B') {
      assert.match(body,/>Oct 1</)
      assert.match(body,/>Oct 30</)
      assert.doesNotMatch(body,/>Oct 3</)
      assert.match(body,/>Oct 8<.*?>Thu<.*?Discussed the documented controls/s)
    }
  }
  await page.getByLabel('Choose report reviewer').selectOption(colleague.id)
  await page.getByRole('button',{name:'Assign reviewer',exact:true}).click()
  await page.getByText('Assigned reviewer Taylor Example',{exact:true}).waitFor()
  const reviewerPage=await browser.newPage({viewport:{width:390,height:844}})
  await signIn(reviewerPage,colleague.username)
  const reviewerNotice=async title=>{
    await reviewerPage.goto(new URL('/notifications',reviewerPage.url()).href)
    await reviewerPage.getByRole('link',{name:new RegExp(title)}).click()
  }
  await reviewerNotice('Accomplishment report assigned for review')
  const queue=reviewerPage.locator('.card').filter({has:reviewerPage.getByRole('heading',{name:'Reports assigned to me'})})
  const report=reviewerPage.getByRole('dialog',{name:'Accomplishment report review'})
  await report.getByText('Reviewed controls & prepared documentation.',{exact:true}).waitFor()
  await report.getByRole('button',{name:'Start review'}).click()
  await report.getByRole('status').getByText('Under review',{exact:true}).waitFor()
  await page.reload()
  await page.getByLabel('Saved reports').selectOption('2026-10-01|2026-10-31')
  await page.getByRole('status').getByText(/Under review/).waitFor()
  assert.equal(await page.getByRole('button',{name:'Assign reviewer',exact:true}).count(),0)
  await report.getByRole('button',{name:'Return for revision'}).waitFor()
  assert.ok(await report.getByRole('button',{name:'Return for revision'}).isDisabled())
  await report.getByLabel('Revision note').fill('Clarify the results in the summary.')
  await report.getByRole('button',{name:'Return for revision'}).click()
  await report.waitFor({state:'hidden'})
  await queue.getByText('No reports assigned to you',{exact:true}).waitFor()
  await reviewerNotice('Accomplishment report assigned for review')
  await report.getByText('Report unavailable',{exact:true}).waitFor()
  await report.getByRole('button',{name:'Close',exact:true}).click()
  await page.goto(new URL('/notifications',page.url()).href)
  await page.getByRole('link',{name:/Accomplishment report returned for revision/}).click()
  await page.getByRole('status').getByText(/Returned for revision/).waitFor()
  await page.getByText('Clarify the results in the summary.',{exact:true}).waitFor()
  await page.getByRole('button',{name:/^Annex A/}).click()
  await page.getByRole('textbox',{name:'Summary',exact:true}).fill('Updated results for review.')
  assert.ok(await page.getByRole('button',{name:'Resubmit report',exact:true}).isDisabled())
  await page.getByRole('button',{name:'Save revisions',exact:true}).click()
  await page.getByText('Revisions saved',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Resubmit report',exact:true}).click()
  await page.getByRole('dialog',{name:'Resubmit accomplishment report'}).getByRole('button',{name:'Confirm submission'}).click()
  await page.getByRole('status').getByText(/^Submitted/).waitFor()
  await reviewerNotice('Accomplishment report resubmitted')
  await report.getByText('Updated results for review.',{exact:true}).waitFor()
  await report.getByRole('button',{name:'Start review'}).click()
  await report.getByRole('status').getByText('Under review',{exact:true}).waitFor()
  await report.getByRole('button',{name:'Approve report',exact:true}).click()
  await report.getByRole('button',{name:'Cancel approval'}).click()
  await report.getByRole('status').getByText('Under review',{exact:true}).waitFor()
  await report.getByRole('button',{name:'Approve report',exact:true}).click()
  await report.getByRole('button',{name:'Confirm approval'}).click()
  await report.getByRole('status').getByText('Approved',{exact:true}).waitFor()
  await report.getByText(/^Approved on /).waitFor()
  const workflow=surface=>surface.getByRole('region',{name:'Report workflow history'})
  await workflow(report).getByText('Approved',{exact:true}).waitFor()
  await report.getByRole('button',{name:'Close',exact:true}).click()
  await report.waitFor({state:'hidden'})
  await reviewerPage.reload()
  const statusFilters=queue.getByRole('group',{name:'Review report status'})
  await statusFilters.getByRole('button',{name:'All 1',exact:true}).waitFor()
  await statusFilters.getByRole('button',{name:'Submitted 0',exact:true}).click()
  await queue.getByText('No reports match the selected filters',{exact:true}).waitFor()
  await statusFilters.getByRole('button',{name:'Approved 1',exact:true}).click()
  const reviewDates=queue.getByRole('form',{name:'Review reporting period'})
  await reviewDates.getByLabel('Review period from').fill('2026-11-01')
  await reviewDates.getByLabel('Review period through').fill('2026-11-30')
  await reviewDates.getByRole('button',{name:'Filter reports'}).click()
  await statusFilters.getByRole('button',{name:'Approved 0',exact:true}).waitFor()
  await reviewDates.getByLabel('Review period from').fill('2026-10-31')
  await reviewDates.getByLabel('Review period through').fill('2026-11-01')
  await reviewDates.getByRole('button',{name:'Filter reports'}).click()
  await statusFilters.getByRole('button',{name:'Approved 1',exact:true}).waitFor()
  await reviewDates.getByLabel('Review period through').fill('2026-10-30')
  await reviewDates.getByRole('button',{name:'Filter reports'}).click()
  await queue.getByRole('alert').getByText(/end on or after the start/).waitFor()
  await reviewDates.getByRole('button',{name:'Clear review dates'}).click()
  await statusFilters.getByRole('button',{name:'Approved 1',exact:true}).waitFor()
  await queue.getByRole('button',{name:/Casey Example.*Approved/}).click()
  await report.getByText('Updated results for review.',{exact:true}).waitFor()
  assert.equal(await report.getByRole('button',{name:'Approve report',exact:true}).count(),0)
  await page.goto(new URL('/notifications',page.url()).href)
  await page.getByRole('link',{name:/Accomplishment report approved/}).click()
  await page.getByRole('status').getByText(/^Approved/).waitFor()
  await workflow(page).getByText('Submitted',{exact:true}).waitFor()
  assert.deepEqual(await workflow(page).locator('li strong').allTextContents(),[
    'Approved','Review started','Resubmitted','Returned for revision','Review started','Reviewer assigned · Taylor Example','Submitted',
  ])
  assert.ok(await page.getByRole('textbox',{name:'Summary',exact:true}).isDisabled())
  const approvedDownload=page.waitForEvent('download')
  await page.getByRole('button',{name:'Download Word',exact:true}).click()
  const approvedFile=unzipSync(await readFile(await (await approvedDownload).path()))
  assert.match(strFromU8(approvedFile['word/document.xml']),/Updated results for review/)
  await ok(own.auth.signInWithPassword({email:author.email,password}))
  const extraPeriod={from_date:'2026-10-30',to_date:'2026-11-02'}
  const extraDraft=await ok(own.rpc('save_accomplishment_report',{...extraPeriod,draft:{summary:'Private second report contents'},expected_revision:0}))
  const extraSubmitted=await ok(own.rpc('submit_accomplishment_report',{...extraPeriod,expected_revision:extraDraft.revision}))
  await ok(own.rpc('assign_accomplishment_reviewer',{...extraPeriod,assigned_reviewer:colleague.id,expected_revision:extraSubmitted.revision}))
  await reviewerPage.reload()
  await statusFilters.getByRole('button',{name:'All 2',exact:true}).waitFor()
  await statusFilters.getByRole('button',{name:'Approved 1',exact:true}).click()
  await reviewDates.getByLabel('Review period from').fill('2026-10-31')
  await reviewDates.getByLabel('Review period through').fill('2026-10-31')
  await reviewDates.getByRole('button',{name:'Filter reports'}).click()
  await statusFilters.getByRole('button',{name:'Approved 1',exact:true}).waitFor()
  await reviewerPage.emulateMedia({media:'print'})
  await reviewerPage.evaluate(()=>{
    window.print=()=>{
      const sheet=document.querySelector('.review-summary-print')
      document.body.dataset.printCheck=JSON.stringify({
        text:sheet.innerText,
        rows:[...sheet.querySelectorAll('tbody tr')].map(row=>row.cells.length),
        sheetVisible:getComputedStyle(sheet).display!=='none',
        appHidden:getComputedStyle(document.getElementById('root')).display==='none',
      })
    }
  })
  await queue.getByRole('button',{name:'Print review summary'}).click()
  await reviewerPage.waitForFunction(()=>document.body.dataset.printCheck)
  const print=JSON.parse(await reviewerPage.locator('body').getAttribute('data-print-check'))
  assert.deepEqual(print.rows,[3])
  assert.ok(print.sheetVisible && print.appHidden)
  assert.match(print.text,/Submitted 1/)
  assert.match(print.text,/Approved 1/)
  assert.match(print.text,/Report list · Approved/)
  assert.match(print.text,/Casey Example/)
  assert.doesNotMatch(print.text,/Private second report contents|Updated results for review|Clarify the results/)
  await reviewerPage.emulateMedia({media:'screen'})
  assert.equal(await reviewerPage.locator('.review-summary-print').count(),0)
  console.log('Verified report submission, revision, approval, Word exports, and the filtered print summary in Edge.')
  console.log('Verified report editing, reopened draft fields, and both Word downloads at 320 px and desktop widths.')

  const originalTitle='QA recurring attendance '+nonce
  const revisedTitle='QA revised schedule '+nonce
  const occurrence='2020-12-04T09:00:00+08:00'
  // Seed the old schedule so the test can verify completed attendance at any time of year.
  attendanceEvent=await ok(service.from('calendar_events').insert({owner_id:colleague.id,title:originalTitle,
    category_id:'meeting',visibility:'selected',all_day:false,starts_at:'2020-11-27T09:00:00+08:00',
    ends_at:'2020-11-27T10:00:00+08:00',rrule:'FREQ=WEEKLY;BYDAY=FR;COUNT=3'}).select('id').single())
  await ok(service.from('event_attendees').insert({event_id:attendanceEvent.id,user_id:author.id}))
  const eventUrl=new URL('/?event='+attendanceEvent.id+'&occurrence='+Date.parse(occurrence)/1000,page.url()).href
  await page.goto(eventUrl)
  const invitation=page.getByRole('dialog',{name:originalTitle,exact:true})
  await invitation.getByRole('button',{name:'Going',exact:true}).click()
  await invitation.getByText('accepted',{exact:true}).waitFor()
  const attendancePeriod='2020-12-01|2020-12-31'
  const openAttendanceDraft=async()=>{
    await page.goto(new URL('/reports?from=2020-12-01&through=2020-12-31',page.url()).href)
    await page.getByRole('button',{name:/^Annex B/}).click()
  }
  await openAttendanceDraft()
  assert.equal(await page.getByLabel('Activity date',{exact:true}).count(),0,'RSVP alone must not enter the draft')

  await reviewerPage.goto(eventUrl)
  const eventDetails=reviewerPage.getByRole('dialog',{name:originalTitle,exact:true})
  await eventDetails.getByRole('button',{name:'Record attendance'}).click()
  const verify=reviewerPage.getByRole('dialog',{name:'Verify event attendance'})
  await verify.getByLabel('Attendance for Casey Example').selectOption('true')
  await verify.getByLabel('Completion summary').fill('Checked the attendance sheet.')
  await verify.getByRole('button',{name:'Save completion'}).click()
  await verify.waitFor({state:'hidden'})
  await eventDetails.getByText('Checked the attendance sheet.',{exact:true}).waitFor()

  const expectActivity=async()=>{
    const date=page.getByLabel('Activity date',{exact:true})
    await date.waitFor()
    assert.deepEqual(await date.evaluateAll(inputs=>inputs.map(input=>input.value)),['2020-12-04'])
    assert.equal(await page.locator('.draft-activity textarea').inputValue(),'Participated in '+originalTitle)
  }
  await openAttendanceDraft()
  await expectActivity()

  await eventDetails.getByRole('button',{name:'Edit entire series'}).click()
  const series=reviewerPage.getByRole('dialog',{name:'Edit event series'})
  await series.getByLabel('Title',{exact:true}).fill(revisedTitle)
  await series.getByLabel('Starts (Philippine time)',{exact:true}).fill('2020-11-30T09:00')
  await series.getByLabel('Ends (optional)',{exact:true}).fill('2020-11-30T10:00')
  await series.getByRole('checkbox',{name:'Fri',exact:true}).uncheck()
  await series.getByRole('checkbox',{name:'Mon',exact:true}).check()
  await series.getByRole('button',{name:'Save event',exact:true}).click()
  const saveDespiteConflicts=series.getByRole('button',{name:'Save despite conflicts',exact:true})
  const savedOrOverlap=await Promise.race([
    series.waitFor({state:'hidden'}).then(()=> 'saved'),
    saveDespiteConflicts.waitFor().then(()=> 'overlap'),
  ])
  if (savedOrOverlap==='overlap') await saveDespiteConflicts.click()
  await series.waitFor({state:'hidden'})
  const updated=await ok(service.from('calendar_events').select('title,rrule').eq('id',attendanceEvent.id).single())
  assert.equal(updated.title,revisedTitle)
  assert.match(updated.rrule,/BYDAY=MO/)

  await openAttendanceDraft()
  await expectActivity()
  await page.getByRole('button',{name:'Save draft',exact:true}).click()
  await page.getByText('Draft saved',{exact:true}).waitFor()
  await page.reload()
  await page.getByLabel('Saved reports').selectOption(attendancePeriod)
  await page.getByRole('button',{name:/^Annex B/}).click()
  await expectActivity()
  const [attendanceDownload]=await Promise.all([
    page.waitForEvent('download',{timeout:30000}),
    page.getByRole('button',{name:'Download Word',exact:true}).click(),
  ])
  assert.equal(attendanceDownload.suggestedFilename(),'CIAS-Annex-B-2020-12-01-to-2020-12-31.docx')
  const attendanceFile=join(folder,'recurring-attendance-annex-b.docx')
  await attendanceDownload.saveAs(attendanceFile)
  const attendanceXml=strFromU8(unzipSync(await readFile(attendanceFile))['word/document.xml'])
  const matchingRows=[...attendanceXml.matchAll(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g)]
    .map(([row])=>row).filter(row=>row.includes('Participated in '+originalTitle))
  assert.equal(matchingRows.length,1)
  assert.match(matchingRows[0],/>Dec 4<.*?>Fri</s)
  assert.ok(!attendanceXml.includes(revisedTitle))
  console.log('Verified organizer-confirmed recurring attendance, stable draft dates after a series edit, and the Annex B Word row.')
} finally {
  await browser?.close()
  if (attendanceEvent) {
    await ok(service.from('activity_logs').delete().eq('entity','event').eq('entity_id',attendanceEvent.id))
    await ok(service.from('calendar_events').delete().eq('id',attendanceEvent.id))
  }
  for (const id of ids) {
    await ok(service.rpc('account_lock',{target:id,deactivate:true}))
    await ok(service.from('notifications').delete().eq('recipient_id',id))
    await ok(service.auth.admin.deleteUser(id))
  }
}
