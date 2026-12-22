import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import Papa from 'papaparse'
import {allowedInventorySmokeRequest,smokeOrigin} from '../scripts/inventory-smoke-policy.mjs'
const app=smokeOrigin(process.env.CIAS_STAGING_APP_URL,'CIAS_STAGING_APP_URL')
const backend=smokeOrigin(process.env.CIAS_STAGING_SUPABASE_URL,'CIAS_STAGING_SUPABASE_URL')
assert.equal(app.local,backend.local,'Use either two loopback or two HTTPS origins.')
assert.notEqual(app.origin,backend.origin,'App and Supabase origins must differ.')
const preflight=process.argv.includes('--preflight')
const username=process.env.CIAS_STAGING_USERNAME,password=process.env.CIAS_STAGING_PASSWORD
if(!preflight)assert.ok(username && password,'Set CIAS_STAGING_USERNAME and CIAS_STAGING_PASSWORD for the approved account.')
const browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})
const blocked=[],failures=[],downloads=[],empty=[]
let accessToken,apiKey,loginUsed=false
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},serviceWorkers:'block'})
  await page.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url()),method=request.method()
    let body
    if(method==='POST')try{body=request.postDataJSON()}catch{}
    const allowed=allowedInventorySmokeRequest({url:url.href,method,body,app:app.origin,supabase:backend.origin,loginUsed})
    if(!allowed){if(!['GET','HEAD','OPTIONS'].includes(method))blocked.push(method+' '+url.pathname);return route.abort()}
    if(method==='POST' && url.pathname==='/functions/v1/accounts')loginUsed=true
    return route.continue()
  })
  page.on('response',response=>{
    const url=new URL(response.url())
    if(url.origin===backend.origin && url.pathname.startsWith('/rest/v1/') && response.status()>=400)failures.push(url.pathname+' HTTP '+response.status())
  })
  const open=async()=>{const response=await page.goto(app.origin+'/inventory');assert.ok(response?.ok(),'Inventory deep link must return HTTP 200.')}
  await open();await page.getByRole('heading',{name:'Sign in to CIAS',exact:true}).waitFor()
  const cors=await page.request.fetch(backend.origin+'/functions/v1/accounts',{method:'OPTIONS',maxRedirects:0,headers:{Origin:app.origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,apikey,content-type,x-client-info'}})
  assert.ok(cors.ok(),'Accounts CORS preflight failed (HTTP '+cors.status()+').')
  assert.ok(['*',app.origin].includes(cors.headers()['access-control-allow-origin']),'Account service must allow this origin.')
  console.log('PASS public inventory deep link and account CORS preflight.')
  if(!preflight){
    await page.getByRole('textbox',{name:'Username',exact:true}).fill(username)
    await page.getByLabel('Password',{exact:true}).fill(password)
    const responsePromise=page.waitForResponse(response=>response.url()===backend.origin+'/functions/v1/accounts' && response.request().method()==='POST',{timeout:20000})
    await page.getByRole('button',{name:'Sign in',exact:true}).click()
    const response=await responsePromise
    apiKey=response.request().headers().apikey
    assert.ok(response.ok(),'Username sign-in failed (HTTP '+response.status()+'). No retries were performed.')
    const session=await response.json();accessToken=session.access_token
    assert.ok(accessToken && apiKey,'The sign-in response must establish an authenticated session.')
    await page.getByRole('heading',{name:'Office Inventory',exact:true}).waitFor({timeout:20000})
    const auth={apikey:apiKey,authorization:'Bearer '+accessToken}
    async function read(path){const response=await page.request.get(backend.origin+path,{headers:auth,maxRedirects:0});assert.ok(response.ok(),'Authenticated schema/read check failed: '+path.split('?')[0]+' HTTP '+response.status());return response.json()}
    const fields={inventory_categories:'id,name,track_equipment',inventory_items:'id,description,remarks,reorder_threshold',inventory_equipment:'id,condition,last_maintained_on,next_maintenance_on,returned_at',inventory_movements:'id,kind,recipient_id,recipient_name,movement_date',inventory_equipment_history:'id,event_type,event_date,notes,condition_after'}
    for(const [table,select]of Object.entries(fields))await read('/rest/v1/'+table+'?select='+select+'&limit=1')
    const userId=JSON.parse(Buffer.from(accessToken.split('.')[1],'base64url').toString()).sub
    const profile=await read('/rest/v1/profiles?select=system_role,capabilities&id=eq.'+encodeURIComponent(userId))
    assert.equal(profile.length,1,'Authenticated account must have a visible active profile.')
    const mayEdit=['admin','superadmin'].includes(profile[0].system_role)||profile[0].capabilities.includes('directory:edit')
    assert.equal(await page.getByRole('button',{name:'Add category',exact:true}).count(),mayEdit?1:0)
    assert.ok((await page.reload())?.ok(),'Refreshing the inventory deep link must succeed.')
    await page.getByRole('heading',{name:'Office Inventory',exact:true}).waitFor()
    const nav=page.getByRole('navigation',{name:'Inventory sections',exact:true});await nav.waitFor()
    console.log('PASS username sign-in, inventory schema reads, session restoration and creation-control permissions.')
    async function settled(){
      await page.waitForFunction(()=>{
        const root=document.querySelector('.inventory-workspace')
        return root && !root.querySelector('.loading') && ![...root.querySelectorAll('p')].some(node=>node.textContent?.startsWith('Waiting for inventory'))
      },null,{timeout:30000})
      assert.equal(failures.length,0,'Hosted inventory read errors: '+[...new Set(failures)].join(', '))
      assert.equal(await page.locator('.inventory-workspace [role=alert]').count(),0,'Inventory must not show an error alert.')
    }
    async function checkCSV(area,label,headers){
      await settled()
      const button=area.getByRole('button',{name:'Export CSV',exact:true})
      if(await button.isDisabled()){
        if(await area.locator('tbody tr').count())await page.waitForFunction(element=>!element.disabled,await button.elementHandle(),{timeout:15000})
        else{
          assert.ok(await area.locator('.empty').count(),label+' is disabled without a confirmed empty result.')
          empty.push(label);console.log('EMPTY: '+label+'; no hosted data was created to enable an export.');return
        }
      }
      const waiting=page.waitForEvent('download');await button.click();const file=await waiting
      const stream=await file.createReadStream();let content='';for await(const part of stream)content+=part.toString()
      const parsed=Papa.parse(content,{header:true,skipEmptyLines:true})
      assert.equal(parsed.errors.length,0,label+' CSV must parse without errors.')
      for(const field of headers)assert.ok(parsed.meta.fields.includes(field),label+' is missing a required CSV column.')
      assert.ok(parsed.data.length>0,label+' export must contain records.')
      downloads.push(label);console.log('PASS CSV: '+label+' (content checked in memory; office records were not logged).')
    }
    const card=name=>page.getByRole('heading',{name,exact:true}).locator('xpath=ancestor::section')
    await nav.getByRole('button',{name:'Stock history',exact:true}).click();await checkCSV(card('Stock movement history'),'stock history',['Item','Change','Recorded by'])
    await nav.getByRole('button',{name:'Equipment reports',exact:true}).click();const equipment=card('Equipment reports')
    await checkCSV(equipment,'equipment register',['Equipment ID','Current category','Condition'])
    await equipment.getByRole('button',{name:'Maintenance history',exact:true}).click();await checkCSV(equipment,'maintenance history',['Equipment ID','Event date','Recorded by'])
    await nav.getByRole('button',{name:'Supply summaries',exact:true}).click();const summaries=card('Supply summaries')
    await checkCSV(summaries,'monthly consumption',['Month','Issued (consumption)','Unit'])
    await summaries.getByRole('button',{name:'Reorder planning',exact:true}).click();await checkCSV(summaries,'reorder planning',['Current stock','Reorder threshold','Gap to recorded usage'])
    await summaries.getByRole('button',{name:'Employee issuance',exact:true}).click();await settled()
    // Widen an empty default month without creating any records on the hosted system.
    if(await summaries.getByRole('button',{name:'Export CSV',exact:true}).isDisabled()){
      const clear=summaries.getByRole('button',{name:'Clear issuance filters',exact:true})
      if(await clear.count())await clear.click()
    }
    await checkCSV(summaries,'employee issuance',['Issue ID','Recipient','Purpose'])
    for(const width of[1440,1024,390]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Inventory must fit viewport width '+width)}
    await page.getByRole('button',{name:'Dark mode',exact:true}).click();await settled()
    console.log('PASS hosted inventory report navigation, desktop/tablet/mobile fit and theme toggle.')
  }
  assert.equal(blocked.length,0,'Unexpected writes were blocked: '+[...new Set(blocked)].join(', '))
  if(!preflight)console.log(`Hosted smoke complete. CSVs checked: ${downloads.length}; empty report exports unverified: ${empty.length}. Mutation workflows and other roles were not exercised on hosted data.`)
}finally{
  try{
    if(accessToken && apiKey){
      // Deliberately bypass page routing for this single scoped cleanup request only.
      const response=await browser.contexts()[0].request.post(backend.origin+'/auth/v1/logout?scope=local',{headers:{apikey:apiKey,authorization:'Bearer '+accessToken},maxRedirects:0})
      assert.ok(response.ok(),'The test session could not be closed locally; no global logout was attempted.')
    }
  }finally{await browser.close()}
}
