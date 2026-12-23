import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'

const app=new URL(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1','localhost','[::1]'].includes(app.hostname),'Announcement checks require a local CIAS app.')
const {service}=localConfig()
const nonce=randomBytes(6).toString('hex')
const password='NoticeQA'+nonce
const title='QA targeted announcement '+nonce
const body='QA confidential notice '+nonce
const fixtures=[]
let browser,publisherId
const ok=async request=>{
  const {data,error}=await request
  assert.equal(error,null,error?.message)
  return data
}
const navigate=(page,path)=>page.goto(new URL(path,app).href)
const heading=(page,name)=>page.getByRole('heading',{name,exact:true})
const focused=locator=>locator.evaluate(element=>element===document.activeElement)

async function checkHeaderKeyboard(page,path) {
  const header=page.getByRole('banner')
  const bell=header.getByRole('button',{name:/^Notifications/})
  const account=header.getByRole('button',{name:'Account menu'})
  const notices=header.getByRole('region',{name:'Notifications',exact:true})
  const shortcuts=header.getByRole('region',{name:'Account shortcuts'})
  await bell.focus()
  await page.keyboard.press('Enter')
  assert.equal(await bell.getAttribute('aria-expanded'),'true')
  assert.ok(await focused(bell))
  await page.keyboard.press('Tab')
  assert.ok(await focused(notices.getByRole('button',{name:'Mark all as read'})))
  await page.keyboard.press('Tab')
  assert.ok(await focused(notices.locator(`a[href="${path}"]`)))
  await page.keyboard.press('Escape')
  await notices.waitFor({state:'hidden'})
  assert.ok(await focused(bell))
  await page.keyboard.press('Tab')
  assert.ok(await focused(account))
  await page.keyboard.press('Space')
  assert.equal(await account.getAttribute('aria-controls'),await shortcuts.getAttribute('id'))
  assert.ok(await focused(account))
  await page.keyboard.press('Tab')
  assert.ok(await focused(shortcuts.getByRole('link',{name:'My profile',exact:true})))
  await page.keyboard.press('Tab')
  assert.ok(await focused(shortcuts.getByRole('link',{name:'Settings',exact:true})))
  await page.keyboard.press('Tab')
  assert.ok(await focused(shortcuts.getByRole('button',{name:'Sign out'})))
  await page.keyboard.press('Escape')
  await shortcuts.waitFor({state:'hidden'})
  assert.ok(await focused(account))
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await shortcuts.waitFor({state:'hidden'})
  assert.ok(await focused(bell))
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
}

async function provision(role,capabilities=[]) {
  const username='qanotice'+role.toLowerCase()+nonce
  const name='QA '+role+' '+nonce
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
  const publisher=await provision('Publisher',['notices:manage'])
  publisherId=publisher.id
  const intended=await provision('Recipient')
  const excluded=await provision('Excluded')
  browser=await chromium.launch({channel:process.env.CIAS_BROWSER_CHANNEL || 'msedge'})

  const sender=await signIn(publisher,'/announcements',1280)
  await sender.getByRole('button',{name:'Post notice',exact:true}).click()
  const composer=sender.getByRole('dialog',{name:'Post announcement'})
  await composer.getByLabel('Title',{exact:true}).fill(title)
  await composer.getByLabel('Announcement',{exact:true}).fill(body)
  await composer.getByLabel('Audience',{exact:true}).selectOption('selected')
  await composer.getByRole('textbox',{name:'Search intended recipients'}).fill(intended.name)
  await composer.getByRole('checkbox',{name:intended.name,exact:true}).check()
  await composer.getByRole('checkbox',{name:'Require acknowledgment'}).check()
  await composer.getByRole('button',{name:'Publish',exact:true}).click()
  await composer.waitFor({state:'hidden'})
  await heading(sender,title).waitFor()
  const notice=await ok(service.from('announcements').select('id,released_at,all_staff,acknowledgement_required')
    .eq('author_id',publisher.id).eq('title',title).single())
  assert.ok(notice.released_at)
  assert.equal(notice.all_staff,false)
  assert.equal(notice.acknowledgement_required,true)
  const path='/announcements?notice='+notice.id
  const deliveries=await ok(service.from('notifications').select('recipient_id,read_at').eq('href',path))
  assert.deepEqual(deliveries,[{recipient_id:intended.id,read_at:null}])
  const noticeCard=page=>page.locator('section.announcement').filter({has:heading(page,title)})
  const senderCard=noticeCard(sender)
  await senderCard.getByText('Acknowledgments (0 recorded)',{exact:true}).click()
  const recipientRow=senderCard.getByRole('listitem').filter({hasText:intended.name})
  await recipientRow.getByText('Awaiting acknowledgment',{exact:true}).waitFor()
  assert.equal(await senderCard.getByRole('listitem').count(),1)

  const recipient=await signIn(intended,'/notifications',390)
  const alert=recipient.locator('main').getByRole('link',{name:/New announcement/}).and(recipient.locator(`a[href="${path}"]`))
  await alert.waitFor()
  for (const width of [1280,390]) {
    await recipient.setViewportSize({width,height:900})
    await checkHeaderKeyboard(recipient,path)
  }
  await recipient.keyboard.press('Enter')
  const popover=recipient.getByRole('banner').getByRole('region',{name:'Notifications',exact:true})
  await recipient.keyboard.press('Tab')
  await recipient.keyboard.press('Tab')
  assert.ok(await focused(popover.locator(`a[href="${path}"]`)))
  await recipient.keyboard.press('Enter')
  await recipient.waitForURL(new URL(path,app).href)
  await popover.waitFor({state:'hidden'})
  await noticeCard(recipient).getByText(body,{exact:true}).waitFor()
  await navigate(recipient,'/notifications')
  await alert.and(recipient.locator('[data-unread="false"]')).waitFor()
  await ok(service.from('notifications').insert({recipient_id:intended.id,title:'QA follow-up '+nonce,href:path}))
  await recipient.reload()
  const unreadBell=recipient.getByRole('button',{name:'Notifications, 1 unread',exact:true})
  await unreadBell.focus()
  await recipient.keyboard.press('Enter')
  await recipient.keyboard.press('Tab')
  const markAll=popover.getByRole('button',{name:'Mark all as read'})
  assert.ok(await focused(markAll))
  await recipient.keyboard.press('Enter')
  await markAll.and(recipient.locator('[aria-disabled="true"]')).waitFor()
  await recipient.getByRole('button',{name:'Notifications',exact:true}).waitFor()
  assert.ok(await focused(markAll))
  await recipient.keyboard.press('Escape')
  assert.ok(await focused(recipient.getByRole('button',{name:'Notifications',exact:true})))
  await navigate(recipient,'/dashboard')
  await recipient.getByRole('link',{name:new RegExp(title)}).click()
  await recipient.waitForURL(new URL(path,app).href)
  await noticeCard(recipient).getByRole('button',{name:'Acknowledge',exact:true}).click()
  await noticeCard(recipient).getByText('Acknowledged',{exact:true}).waitFor()
  await recipient.reload()
  await noticeCard(recipient).getByText('Acknowledged',{exact:true}).waitFor()
  assert.equal(await noticeCard(recipient).getByRole('button',{name:'Acknowledge',exact:true}).count(),0)

  await sender.reload()
  await senderCard.getByText('Acknowledgments (1 recorded)',{exact:true}).click()
  await recipientRow.getByText(/\d{4} · \d{1,2}:\d{2}/).waitFor()
  assert.equal(await recipientRow.getByText('Awaiting acknowledgment',{exact:true}).count(),0)
  const acknowledgments=await ok(service.from('announcement_acknowledgements').select('user_id').eq('announcement_id',notice.id))
  assert.deepEqual(acknowledgments,[{user_id:intended.id}])

  const outsider=await signIn(excluded,path,1280)
  await outsider.getByText('Announcement unavailable',{exact:true}).waitFor()
  assert.equal(await outsider.getByText(body,{exact:true}).count(),0)
  assert.equal(await outsider.getByRole('button',{name:'Acknowledge',exact:true}).count(),0)
  await navigate(outsider,'/dashboard')
  await outsider.getByRole('link',{name:/View all/}).and(outsider.locator('a[href="/announcements"].text-link')).waitFor()
  assert.equal(await outsider.getByRole('link',{name:new RegExp(title)}).count(),0)
  console.log('Verified targeted publication, notification and dashboard links, persisted acknowledgment, sender summary, and excluded access in Edge.')
} finally {
  await browser?.close()
  if (publisherId) await ok(service.from('announcements').delete().eq('author_id',publisherId))
  if (fixtures.length) await ok(service.from('notifications').delete().in('recipient_id',fixtures))
  for (const id of fixtures) await ok(service.auth.admin.deleteUser(id))
}
