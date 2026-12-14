import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(app.hostname),'Messages checks require a local CIAS app.')
const {service}=localConfig()
const nonce=randomBytes(6).toString('hex')
const password='MessagesQA'+nonce
const title='QA conversation '+nonce.repeat(7)
const firstMessage='Initial message '+nonce
const secondMessage='Searchable response '+nonce
const fixtures=[]
let browser,senderId

const ok=async request=>{
  const {data,error}=await request
  assert.equal(error,null,error?.message)
  return data
}
const button=(area,name)=>area.getByRole('button',{name,exact:true})

async function provision(role) {
  const username='qachat'+role+nonce
  const name='QA Chat '+role+' '+nonce
  const {user}=await ok(service.auth.admin.createUser({email:username+'@identity.cias.invalid',password,email_confirm:true}))
  fixtures.push(user.id)
  await ok(service.from('profiles').insert({id:user.id,username,full_name:name,must_change_password:false}))
  return {id:user.id,username,name}
}

async function signIn(person,width,height) {
  const page=await browser.newPage({viewport:{width,height}})
  await page.goto(new URL('/messages',app).href)
  await page.getByRole('textbox',{name:'Username'}).fill(person.username)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await button(page,'Sign in').click()
  await page.getByRole('heading',{name:'Messages',exact:true}).waitFor()
  return page
}

async function send(page,text) {
  const input=page.getByRole('textbox',{name:'Message',exact:true})
  await input.fill(text)
  await button(page,'Send message').click()
  await page.locator('.chat-history').getByText(text,{exact:true}).waitFor()
  assert.equal(await input.inputValue(),'')
}

async function fits(page,controls) {
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  for (const control of controls) {
    await control.waitFor()
    assert.ok(await control.evaluate(element=>{
      const rect=element.getBoundingClientRect()
      const card=element.closest('.messages-layout').getBoundingClientRect()
      return rect.left>=card.left && rect.right<=card.right && rect.top>=card.top && rect.bottom<=card.bottom
    }),`${control} must fit inside Messages`)
  }
}

try {
  const sender=await provision('sender')
  senderId=sender.id
  const recipient=await provision('recipient')
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})
  const phone=await signIn(sender,320,568)
  await button(phone,'New conversation').click()
  const composer=phone.getByRole('dialog',{name:'New conversation'})
  await composer.getByRole('combobox',{name:'Type',exact:true}).selectOption('group')
  await composer.getByLabel('Group name').fill(title)
  await composer.getByRole('checkbox',{name:recipient.name,exact:true}).check()
  await button(composer,'Create group').click()
  const back=button(phone,'Back to conversations')
  const manage=button(phone,'Manage group')
  const search=phone.getByRole('searchbox',{name:'Search message content'})
  const list=phone.getByRole('complementary',{name:'Conversations'})
  const group=list.getByRole('button',{name:new RegExp(nonce.repeat(7))})
  await manage.waitFor()
  const chatId=new URL(phone.url()).searchParams.get('chat')
  assert.ok(chatId)
  await list.waitFor({state:'hidden'})
  await fits(phone,[back,manage,search,button(phone,'Mute'),button(phone,'Archive conversation'),button(phone,'Send message')])
  await send(phone,firstMessage)
  await manage.click()
  const edit=phone.getByRole('dialog',{name:'Manage private group'})
  assert.equal(await edit.getByLabel('Group name').inputValue(),title)
  await edit.getByRole('button',{name:'Close',exact:true}).click()
  await back.click()
  await list.waitFor()
  await phone.getByRole('textbox',{name:'Search conversations'}).fill('missing '+nonce)
  await list.getByText('No matching conversations',{exact:true}).waitFor()
  await phone.getByRole('textbox',{name:'Search conversations'}).fill(nonce)
  await group.click()
  assert.equal(new URL(phone.url()).searchParams.get('chat'),chatId)
  await phone.locator('.chat-history').getByText(firstMessage,{exact:true}).waitFor()

  const desktop=await signIn(recipient,1440,900)
  const desktopList=desktop.getByRole('complementary',{name:'Conversations'})
  await desktopList.getByRole('button',{name:new RegExp(nonce.repeat(7))}).click()
  assert.equal(new URL(desktop.url()).searchParams.get('chat'),chatId)
  assert.equal(await desktopList.isVisible(),true)
  assert.equal(await button(desktop,'Back to conversations').count(),0)
  await fits(desktop,[desktop.getByRole('searchbox',{name:'Search message content'}),button(desktop,'Mute'),
    button(desktop,'Archive conversation'),button(desktop,'Send message')])
  await desktop.locator('.chat-history').getByText(firstMessage,{exact:true}).waitFor()
  await send(desktop,secondMessage)
  await phone.locator('.chat-history').getByText(secondMessage,{exact:true}).waitFor()
  await search.fill('Searchable response')
  await button(phone,'Search').click()
  await phone.locator('.chat-history').getByText(firstMessage,{exact:true}).waitFor({state:'hidden'})
  await phone.locator('.chat-history').getByText(secondMessage,{exact:true}).waitFor()
  await fits(phone,[search,button(phone,'Clear search'),button(phone,'Send message')])
  await button(phone,'Clear search').click()
  await phone.locator('.chat-history').getByText(firstMessage,{exact:true}).waitFor()
  await button(phone,'Mute').click()
  await button(phone,'Unmute').waitFor()
  await button(phone,'Archive conversation').click()
  await button(phone,'Restore conversation').waitFor()
  await back.click()
  await group.waitFor({state:'hidden'})
  await phone.getByRole('checkbox',{name:'Archived conversations'}).check()
  await group.click()
  await button(phone,'Restore conversation').click()
  await button(phone,'Archive conversation').waitFor()
  await phone.setViewportSize({width:1440,height:900})
  await list.waitFor()
  assert.equal(new URL(phone.url()).searchParams.get('chat'),chatId)
  await phone.setViewportSize({width:320,height:568})
  await list.waitFor({state:'hidden'})
  await fits(phone,[back,manage,search,button(phone,'Send message')])
  const settings=await ok(service.from('conversation_members').select('muted,archived')
    .eq('conversation_id',chatId).eq('user_id',sender.id).single())
  assert.deepEqual(settings,{muted:true,archived:false})
  console.log('Verified 320 px and desktop Messages navigation, sending, search, group actions, mute, and archive/restore in Edge.')
} finally {
  await browser?.close()
  if (senderId) await ok(service.from('conversations').delete().eq('creator_id',senderId))
  if (fixtures.length) await ok(service.from('notifications').delete().in('recipient_id',fixtures))
  for (const id of fixtures) await ok(service.auth.admin.deleteUser(id))
}
