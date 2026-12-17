import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const {service,client}=localConfig()
const ok=async result=>{
  const {data,error}=await result
  assert.equal(error,null,error?.message)
  return data
}
const admin=await ok(service.from('profiles').select('id').eq('system_role','superadmin').eq('active',true).single())
const {user}=await ok(service.auth.admin.getUserById(admin.id))
const api=client()
const {properties}=await ok(service.auth.admin.generateLink({type:'magiclink',email:user.email}))
const {session}=await ok(api.auth.verifyOtp({type:'magiclink',token_hash:properties.hashed_token}))
let browser
const fixtureType='qa_'+randomUUID()
const otherType=fixtureType+'_other'
const fixtureName='QA Office '+fixtureType.slice(3,11)
const readOffice=()=>ok(api.from('app_settings').select('office_display_name,office_locality,office_revision').single())
let originalOffice
try {
  const databaseTime=await ok(api.rpc('administration_database_health'))
  const serviceCheck=await ok(api.functions.invoke('accounts',{body:{action:'health'}}))
  assert.ok(Number.isFinite(Date.parse(databaseTime)))
  assert.deepEqual(Object.keys(serviceCheck),['checked_at'])
  assert.ok(Number.isFinite(Date.parse(serviceCheck.checked_at)))
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})
  const page=await browser.newPage({viewport:{width:390,height:844}})
  await page.addInitScript(({key,value})=>{
    if (!localStorage.getItem(key)) localStorage.setItem(key,value)
  },{key:api.auth.storageKey,value:JSON.stringify(session)})
  await page.goto((process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')+'/administration')
  const health=page.locator('section.card').filter({has:page.getByRole('heading',{name:'System health',exact:true})})
  const database=health.getByRole('listitem').filter({hasText:'Database connectivity'})
  const accounts=health.getByRole('listitem').filter({hasText:'Account service'})
  const refresh=health.getByRole('button',{name:'Check again',exact:true})
  await database.getByText('Reachable',{exact:true}).waitFor()
  await accounts.getByText('Reachable',{exact:true}).waitFor()
  const stamp=await accounts.locator('time').getAttribute('datetime')

  const accountsRoute='**/functions/v1/accounts'
  const blockHealth=route=>route.request().postDataJSON()?.action==='health' ? route.abort() : route.continue()
  await page.route(accountsRoute,blockHealth)
  await refresh.click()
  await accounts.getByText('Check failed',{exact:true}).waitFor()
  await database.getByText('Reachable',{exact:true}).waitFor()
  await page.unroute(accountsRoute,blockHealth)

  const databaseRoute='**/rest/v1/rpc/administration_database_health'
  await page.route(databaseRoute,route=>route.abort())
  await refresh.click()
  await database.getByText('Check failed',{exact:true}).waitFor()
  await accounts.getByText('Reachable',{exact:true}).waitFor()
  assert.notEqual(await accounts.locator('time').getAttribute('datetime'),stamp)
  await page.unroute(databaseRoute)
  await refresh.click()
  await database.getByText('Reachable',{exact:true}).waitFor()
  await accounts.getByText('Reachable',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  console.log('Verified live Superadmin health checks, timestamps, independent failures and recovery in Edge.')

  const entry=(action,created_at,entity=fixtureType)=>({action,created_at,entity,actor_id:admin.id})
  await ok(service.from('activity_logs').insert([
    entry('Outside start','2026-12-10T15:59:59Z'),
    ...Array.from({length:30},(_,index)=>entry(`Page record ${String(index).padStart(2,'0')}`,'2026-12-10T16:00:00Z')),
    entry('Inclusive end','2026-12-11T15:59:59Z'),
    entry('Outside end','2026-12-11T16:00:00Z'),
    entry('Other type','2026-12-11T03:00:00Z',otherType),
  ]))
  await page.reload()
  const log=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Activity log',exact:true})})
  const recordType=log.getByLabel('Record type')
  const from=log.getByLabel('From',{exact:true})
  const through=log.getByLabel('Through',{exact:true})
  const apply=log.getByRole('button',{name:'Apply filters'})
  const older=log.getByRole('button',{name:'Next',exact:true})
  const previous=log.getByRole('button',{name:'Previous',exact:true})
  await recordType.selectOption(fixtureType)
  await from.fill('2026-12-12')
  await through.fill('2026-12-11')
  await apply.click()
  await log.getByRole('alert').filter({hasText:'end on or after the start'}).waitFor()
  await from.fill('2026-12-11')
  await apply.click()
  await log.getByText('Page 1',{exact:true}).waitFor()
  await log.getByText('Inclusive end').waitFor()
  assert.equal(await log.getByText('Page record 00').count(),0)
  assert.match(await log.locator('time').first().innerText(),/Dec 11, 2026, 11:59 PM/)
  await ok(service.from('activity_logs').insert(entry('New entry after first page','2026-12-11T12:00:00Z')))
  const seen=[]
  for (let pageNumber=1;pageNumber<=4;pageNumber++) {
    await log.getByText('Page '+pageNumber,{exact:true}).waitFor()
    const pageRows=await log.locator('.record-row strong').allTextContents()
    assert.equal(pageRows.length,pageNumber===4 ? 1 : 10)
    seen.push(...pageRows)
    if (pageNumber<4) await older.click()
  }
  await log.getByText('Page record 00').waitFor()
  for (const action of ['Outside start','Outside end','Other type','New entry after first page']) {
    assert.equal(await log.getByText(action).count(),0)
  }
  assert.ok(await older.isDisabled())
  assert.equal(new Set(seen).size,31)
  assert.ok(seen.every(action=>!action.includes('New entry after first page')))
  await previous.click()
  await log.getByText('Page 3',{exact:true}).waitFor()

  await from.fill('2026-12-13')
  await through.fill('')
  await apply.click()
  await log.getByText('No matching activity',{exact:true}).waitFor()
  await log.getByRole('button',{name:'Clear filters'}).click()
  assert.equal(await recordType.inputValue(),'')
  assert.equal(await from.inputValue(),'')
  await log.getByText('Other type').waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  console.log('Verified mobile activity log filters, Philippine date boundaries, and stable pagination with a concurrent insert.')

  originalOffice=await readOffice()
  const appUrl=process.env.CIAS_APP_URL || 'http://127.0.0.1:5173'
  const editOffice=page.getByRole('button',{name:'Edit office information',exact:true})
  await editOffice.click()
  const editor=page.getByRole('dialog',{name:'Edit office information'})
  const name=editor.getByLabel('Office display name')
  const locality=editor.getByLabel('Locality')
  const save=editor.getByRole('button',{name:'Save office information'})
  assert.equal(await name.inputValue(),originalOffice.office_display_name)
  await name.fill('   ')
  await save.click()
  await editor.getByRole('alert').filter({hasText:'Enter an office display name'}).waitFor()
  await name.fill(' '+fixtureName+' ')
  await locality.fill(' QA Locality ')
  await save.click()
  await editor.waitFor({state:'hidden'})
  const saved=await readOffice()
  assert.deepEqual(saved,{office_display_name:fixtureName,office_locality:'QA Locality',office_revision:originalOffice.office_revision+1})
  const stale=await api.rpc('save_office_information',{display_name:'Stale office',locality:'Stale locality',expected_revision:originalOffice.office_revision})
  assert.match(stale.error?.message ?? '',/Office information changed/)
  assert.deepEqual(await readOffice(),saved)
  await log.getByText('Office information · updated',{exact:true}).first().waitFor()
  await page.reload()
  await page.getByText(fixtureName,{exact:true}).waitFor()

  const visitor=await browser.newPage({viewport:{width:1280,height:900}})
  await visitor.goto(appUrl)
  await visitor.locator('.calendar-home-header').getByText(fixtureName,{exact:false}).waitFor()
  await visitor.locator('#staff-sign-in').getByText(fixtureName+' · QA Locality',{exact:true}).waitFor()
  await visitor.setViewportSize({width:390,height:844})
  assert.equal(await visitor.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  await visitor.locator('#staff-sign-in').getByText(fixtureName+' · QA Locality',{exact:true}).waitFor()
  await visitor.route('**/rest/v1/rpc/public_office_information',route=>route.abort())
  await visitor.reload()
  await visitor.locator('#staff-sign-in').getByText('City Internal Audit Services · Cagayan de Oro',{exact:true}).waitFor()
  console.log('Verified office information saves, validation, conflict rejection, activity logging, public branding and fallback in Edge.')
} finally {
  await browser?.close()
  try {
    if (originalOffice) {
      const current=await readOffice()
      if (current.office_display_name===fixtureName && current.office_revision===originalOffice.office_revision+1) {
        await ok(api.rpc('save_office_information',{display_name:originalOffice.office_display_name,
          locality:originalOffice.office_locality,expected_revision:current.office_revision}))
      }
    }
  } finally {
    await ok(api.auth.signOut({scope:'local'}))
    execFileSync('docker',['exec','-i','supabase_db_cias-cdo','psql','-U','postgres','-v','ON_ERROR_STOP=1','-q'],{
      input:`delete from public.activity_logs where entity in ('${fixtureType}','${otherType}');`,
    })
  }
}
