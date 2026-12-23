import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const {service,client}=localConfig()
const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5182')
assert.ok(['localhost','127.0.0.1'].includes(app.hostname),'Local app required')
const token=randomBytes(5).toString('hex'),password='KnowledgeQA'+token,bucket='cias-knowledge'
const users=[],files=[],errors=[]
let browser
const ok=async query=>{const{data,error}=await query;assert.equal(error,null,error?.message);return data}
const denied=async query=>assert.ok((await query).error,'Request should be rejected')
async function person(name,capabilities=[]) {
  const email=`qaknowledge${name}${token}@identity.cias.invalid`
  const {user}=await ok(service.auth.admin.createUser({email,password,email_confirm:true}));users.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username:'qaknowledge'+name+token,full_name:'Knowledge QA '+name,capabilities,must_change_password:false}))
  const api=client(),{session}=await ok(api.auth.signInWithPassword({email,password}))
  return {id:user.id,api,session}
}
async function reserve(owner,title='QA knowledge '+token,changes={}) {
  const item=await ok(owner.api.rpc('prepare_knowledge_file',{file_title:title,file_description:'Learning together',original_name:'guide.txt',byte_size:5,content_type:'text/plain',...changes}))
  files.push(item);return item
}
async function open(person,width=1440) {
  const page=await browser.newPage({viewport:{width,height:950}})
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(({key,value})=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},
    {key:person.api.auth.storageKey,value:JSON.stringify(person.session)})
  await page.goto(new URL('knowledge',app).href)
  await page.getByRole('heading',{name:'Knowledge Repository',exact:true}).waitFor()
  return page
}
try {
  const owner=await person('author'),reader=await person('reader'),manager=await person('manager',['notices:manage'])
  await denied(client().rpc('prepare_knowledge_file',{file_title:'No',file_description:'',original_name:'a.txt',byte_size:5,content_type:'text/plain'}))
  for(const change of [{file_title:''},{byte_size:0},{byte_size:20971521},{original_name:'bad.exe'},{original_name:'../guide.txt'},{content_type:'text/html'}]) {
    await denied(owner.api.rpc('prepare_knowledge_file',{file_title:'Invalid',file_description:'',original_name:'guide.txt',byte_size:5,content_type:'text/plain',...change}))
  }
  const item=await reserve(owner)
  assert.equal(item.author_id,owner.id)
  assert.equal((await ok(reader.api.from('knowledge_files').select('*').eq('id',item.id))).length,0)
  assert.equal((await ok(owner.api.from('knowledge_files').select('*').eq('id',item.id))).length,1)
  await denied(owner.api.from('knowledge_files').insert({...item,author_id:reader.id}))
  await denied(owner.api.rpc('publish_knowledge_file',{target:item.id}))
  await denied(reader.api.storage.from(bucket).upload(item.object_path,new Blob(['hello'],{type:'text/plain'}),{contentType:'text/plain'}))
  await ok(owner.api.storage.from(bucket).upload(item.object_path,new Blob(['hello'],{type:'text/plain'}),{contentType:'text/plain'}))
  await denied(reader.api.storage.from(bucket).download(item.object_path))
  await denied(reader.api.rpc('publish_knowledge_file',{target:item.id}))
  await ok(owner.api.rpc('publish_knowledge_file',{target:item.id}))
  await ok(owner.api.rpc('publish_knowledge_file',{target:item.id}))
  assert.equal((await ok(reader.api.from('knowledge_files').select('*').eq('id',item.id))).length,1)
  assert.equal(await (await ok(reader.api.storage.from(bucket).download(item.object_path))).text(),'hello')
  await denied(client().storage.from(bucket).download(item.object_path))
  await denied(owner.api.storage.from(bucket).upload(item.object_path,new Blob(['other'],{type:'text/plain'}),{contentType:'text/plain',upsert:true}))
  await owner.api.storage.from(bucket).remove([item.object_path])
  assert.equal(await (await ok(reader.api.storage.from(bucket).download(item.object_path))).text(),'hello')
  await denied(reader.api.from('knowledge_files').update({title:'Tampered'}).eq('id',item.id))
  await denied(reader.api.from('knowledge_acknowledgements').insert({file_id:item.id,user_id:owner.id}))
  await denied(owner.api.rpc('acknowledge_knowledge_file',{target:item.id}))
  await Promise.all([ok(reader.api.rpc('acknowledge_knowledge_file',{target:item.id})),ok(reader.api.rpc('acknowledge_knowledge_file',{target:item.id}))])
  const receipts=await ok(owner.api.from('knowledge_acknowledgements').select('*').eq('file_id',item.id))
  assert.equal(receipts.length,1);assert.equal(receipts[0].user_id,reader.id)
  await ok(reader.api.rpc('acknowledge_knowledge_file',{target:item.id}))
  assert.equal((await ok(reader.api.from('knowledge_acknowledgements').select('*').eq('file_id',item.id)))[0].acknowledged_at,receipts[0].acknowledged_at)
  await denied(reader.api.from('knowledge_acknowledgements').delete().eq('file_id',item.id))
  const notifications=await ok(reader.api.from('notifications').select('*').eq('dedupe_key','knowledge:'+item.id))
  assert.equal(notifications.length,1);assert.equal(notifications[0].href,'/knowledge?file='+item.id)
  await denied(reader.api.rpc('archive_knowledge_file',{target:item.id,archive:true}))
  await ok(manager.api.rpc('archive_knowledge_file',{target:item.id,archive:true}))
  await denied(reader.api.storage.from(bucket).download(item.object_path))
  await denied(manager.api.rpc('acknowledge_knowledge_file',{target:item.id}))
  assert.equal((await ok(reader.api.from('knowledge_acknowledgements').select('*').eq('file_id',item.id))).length,1)
  await ok(owner.api.rpc('archive_knowledge_file',{target:item.id,archive:false}))
  await denied(owner.api.rpc('discard_knowledge_upload',{target:item.id}))
  const pending=await reserve(owner,'QA unfinished '+token)
  await ok(owner.api.storage.from(bucket).upload(pending.object_path,new Blob(['hello'],{type:'text/plain'}),{contentType:'text/plain'}))
  await denied(owner.api.rpc('discard_knowledge_upload',{target:pending.id}))
  await denied(reader.api.rpc('discard_knowledge_upload',{target:pending.id}))
  await ok(owner.api.storage.from(bucket).remove([pending.object_path]))
  await ok(owner.api.rpc('discard_knowledge_upload',{target:pending.id}))
  const mismatch=await reserve(owner,'QA incomplete '+token,{byte_size:8})
  await ok(owner.api.storage.from(bucket).upload(mismatch.object_path,new Blob(['hello'],{type:'text/plain'}),{contentType:'text/plain'}))
  await denied(owner.api.rpc('publish_knowledge_file',{target:mismatch.id}))
  await ok(owner.api.storage.from(bucket).remove([mismatch.object_path]));await ok(owner.api.rpc('discard_knowledge_upload',{target:mismatch.id}))
  const racing=await reserve(owner,'QA publication race '+token)
  await ok(owner.api.storage.from(bucket).upload(racing.object_path,new Blob(['hello'],{type:'text/plain'}),{contentType:'text/plain'}))
  await Promise.all([owner.api.rpc('publish_knowledge_file',{target:racing.id}),owner.api.storage.from(bucket).remove([racing.object_path])])
  const afterRace=await ok(owner.api.from('knowledge_files').select('*').eq('id',racing.id).single())
  if(afterRace.published_at) assert.equal(await (await ok(reader.api.storage.from(bucket).download(racing.object_path))).text(),'hello')
  else {await denied(reader.api.rpc('acknowledge_knowledge_file',{target:racing.id}));await ok(owner.api.storage.from(bucket).remove([racing.object_path]));await ok(owner.api.rpc('discard_knowledge_upload',{target:racing.id}))}
  for(const state of [{active:false},{active:true,must_change_password:true}]) {
    await ok(service.from('profiles').update(state).eq('id',manager.id))
    assert.equal((await ok(manager.api.from('knowledge_files').select('*').eq('id',item.id))).length,0)
    await denied(manager.api.storage.from(bucket).download(item.object_path))
    await denied(manager.api.rpc('acknowledge_knowledge_file',{target:item.id}))
    await denied(manager.api.rpc('prepare_knowledge_file',{file_title:'Gated',file_description:'',original_name:'guide.txt',byte_size:5,content_type:'text/plain'}))
  }
  await ok(service.from('profiles').update({active:true,must_change_password:false}).eq('id',manager.id))
  console.log('PASS API: private storage, owned pending uploads, publication checks, immutable files, idempotent acknowledgments, notifications, archive/restore permissions, interrupted-upload cleanup.')

  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})
  const author=await open(owner)
  await author.getByRole('button',{name:'Share a file',exact:true}).click()
  const form=author.getByRole('dialog',{name:'Share a knowledge file',exact:true}),title='Browser knowledge '+token
  await form.getByLabel('Title',{exact:true}).fill(title)
  await form.getByLabel('Description',{exact:true}).fill('Practical knowledge shared by an employee.')
  await form.getByLabel('File',{exact:true}).setInputFiles({name:'browser-guide.txt',mimeType:'text/plain',buffer:Buffer.from('Browser training content')})
  await form.getByRole('button',{name:'Upload & share',exact:true}).click()
  await form.waitFor({state:'hidden'})
  const uploaded=await ok(service.from('knowledge_files').select('*').eq('title',title).single());files.push(uploaded)
  await author.getByRole('searchbox',{name:'Search file titles'}).fill(title)
  await author.getByRole('heading',{name:title,exact:true}).waitFor()
  await author.getByRole('button',{name:'View file & acknowledgments',exact:true}).click()
  assert.equal(await author.getByRole('button',{name:'Acknowledge reading',exact:true}).count(),0)
  const viewer=await open(reader,390)
  await viewer.getByRole('searchbox',{name:'Search file titles'}).fill(title)
  await viewer.getByRole('heading',{name:title,exact:true}).waitFor()
  await viewer.getByRole('button',{name:'View file & acknowledgments',exact:true}).click()
  const dialog=viewer.getByRole('dialog',{name:'Shared knowledge',exact:true})
  assert.equal(await dialog.getByRole('button',{name:'Archive file',exact:true}).count(),0)
  const acknowledge=dialog.getByRole('button',{name:'Acknowledge reading',exact:true})
  assert.equal(await acknowledge.isDisabled(),true)
  const downloaded=viewer.waitForEvent('download')
  await dialog.getByRole('button',{name:'Download file',exact:true}).click()
  assert.equal((await downloaded).suggestedFilename(),'browser-guide.txt')
  await dialog.getByLabel('I have read the shared file.').check()
  await acknowledge.click()
  await dialog.getByText(/You acknowledged this file on/).waitFor()
  await viewer.reload();await viewer.getByText(/You acknowledged this file on/).waitFor()
  assert.equal((await ok(service.from('knowledge_acknowledgements').select('*').eq('file_id',uploaded.id).eq('user_id',reader.id))).length,1)
  assert.ok((await ok(service.from('notifications').select('read_at').eq('dedupe_key','knowledge:'+uploaded.id).eq('recipient_id',reader.id).single())).read_at)
  for(const width of [390,320,1440]) {
    await viewer.setViewportSize({width,height:850})
    assert.equal(await viewer.evaluate(width=>document.documentElement.scrollWidth>width+1,width),false)
    assert.ok(await viewer.getByRole('dialog').evaluate(element=>element.getBoundingClientRect().right<=innerWidth+1))
  }
  await viewer.getByRole('button',{name:'Close',exact:true}).click()
  await viewer.getByRole('button',{name:'Dark mode',exact:true}).click()
  await viewer.screenshot({path:process.env.TEMP+'/cias-knowledge-repository.png',fullPage:true})
  await author.getByRole('button',{name:'Archive file',exact:true}).click()
  await author.getByRole('dialog',{name:'Archive shared file?',exact:true}).getByRole('button',{name:'Archive file',exact:true}).click()
  await author.getByRole('button',{name:'Restore file',exact:true}).waitFor()
  await author.getByRole('button',{name:'Restore file',exact:true}).click()
  await author.getByRole('dialog',{name:'Restore shared file?',exact:true}).getByRole('button',{name:'Restore file',exact:true}).click()
  await author.getByRole('button',{name:'Download file',exact:true}).waitFor()
  await author.getByRole('button',{name:'Close',exact:true}).click()
  await author.getByRole('combobox',{name:'Repository view'}).selectOption('mine')
  await author.getByRole('heading',{name:title,exact:true}).waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS browser: employee upload, search, download, read confirmation, persistent acknowledgment, owner actions, mobile/dark layout and archive/restore.')
} finally {
  await browser?.close()
  // All cleanup is restricted to test-owned files and users; no workspace reset.
  const owned=users.length ? await ok(service.from('knowledge_files').select('*').in('author_id',users)) : []
  if(owned.length) {
    await ok(service.storage.from(bucket).remove(owned.map(file=>file.object_path)))
    await ok(service.from('notifications').delete().in('dedupe_key',owned.map(file=>'knowledge:'+file.id)))
    await ok(service.from('knowledge_files').delete().in('id',owned.map(file=>file.id)))
  }
  if(users.length) {
    await ok(service.from('activity_logs').delete().in('actor_id',users))
    await ok(service.from('notifications').delete().in('recipient_id',users))
  }
  for(const id of users.reverse()) await ok(service.auth.admin.deleteUser(id))
}
