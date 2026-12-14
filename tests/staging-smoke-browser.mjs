import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright-core'

function originFrom(name) {
  const url = new URL(process.env[name] || 'https://invalid.invalid')
  assert.ok(process.env[name], `Set ${name} to the approved test origin.`)
  const local = url.protocol === 'http:' && url.hostname === '127.0.0.1'
  assert.ok((local || url.protocol === 'https:') && url.href === `${url.origin}/`, `${name} must be a bare HTTPS or loopback origin.`)
  return { origin: url.origin, local }
}

const app = originFrom('CIAS_STAGING_APP_URL')
const supabase = originFrom('CIAS_STAGING_SUPABASE_URL')
const preflightOnly = process.argv.includes('--preflight')
const { CIAS_STAGING_USERNAME: username, CIAS_STAGING_PASSWORD: password } = process.env
assert.equal(app.local, supabase.local, 'Use either two loopback origins or two HTTPS origins.')
assert.notEqual(app.origin, supabase.origin, 'Use separate app and Supabase origins.')
if (!preflightOnly) {
  assert.ok(username && password, 'Set CIAS_STAGING_USERNAME and CIAS_STAGING_PASSWORD for a dedicated test account.')
}

const browser = await chromium.launch({ channel: process.env.CIAS_BROWSER_CHANNEL || 'msedge',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === app.origin || url.origin === supabase.origin) return route.continue()
    return route.abort()
  })
  const open = async path => {
    const response = await page.goto(app.origin + path)
    assert.ok(response?.ok(), `${path} returned HTTP ${response?.status()}`)
  }
  const account = page.getByRole('button', { name: 'Account menu' })
  const officePath = '/office-simulator?employee=me'
  const accountsUrl = `${supabase.origin}/functions/v1/accounts`
  const officeInformationUrl = `${supabase.origin}/rest/v1/rpc/public_office_information`
  const [publicOffice] = await Promise.all([
    page.waitForResponse(response => response.url() === officeInformationUrl && response.request().method() === 'POST', { timeout: 15000 }),
    open(officePath),
  ])
  assert.ok(publicOffice.ok(), `Public office information returned HTTP ${publicOffice.status()}`)
  await page.getByRole('heading', { name: 'Sign in to CIAS', exact: true }).waitFor()
  assert.equal(await account.count(), 0)
  const cors = await page.request.fetch(accountsUrl, { method: 'OPTIONS', maxRedirects: 0, timeout: 15000, headers: {
    Origin: app.origin,
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'authorization,apikey,content-type,x-client-info',
  } })
  assert.ok(cors.ok(), `Accounts CORS preflight returned HTTP ${cors.status()}`)
  const headers = cors.headers()
  assert.ok(['*', app.origin].includes(headers['access-control-allow-origin']), 'Accounts CORS must allow the preview origin.')
  assert.ok(headers['access-control-allow-methods']?.split(',').some(method => method.trim() === 'POST'), 'Accounts CORS must allow POST.')
  const allowedHeaders = headers['access-control-allow-headers']?.toLowerCase().split(',').map(header => header.trim()) ?? []
  for (const header of ['authorization', 'apikey', 'content-type', 'x-client-info']) {
    assert.ok(allowedHeaders.includes(header), `Accounts CORS must allow ${header}.`)
  }
  console.log('Verified the signed-out deep link, configured Supabase connection, and accounts CORS.')
  if (!preflightOnly) await checkSignedIn()

  async function checkSignedIn() {
    await page.getByRole('textbox', { name: 'Username' }).fill(username)
    await page.getByLabel('Password', { exact: true }).fill(password)
    const [login] = await Promise.all([
      page.waitForResponse(response => response.url() === accountsUrl && response.request().method() === 'POST', { timeout: 15000 }),
      page.getByRole('button', { name: 'Sign in', exact: true }).click(),
    ])
    assert.ok(login.ok(), `Staging accounts function returned HTTP ${login.status()}`)
    await account.waitFor()
    await open(officePath)
    const canvas = page.getByRole('region', { name: 'Interactive 3D office' }).locator('canvas')
    await canvas.waitFor()
    assert.ok(await canvas.evaluate(element => element.width > 0 && element.height > 0), 'Simulator canvas must have a drawable area.')
    assert.ok((await page.reload())?.ok(), 'Refreshing the Simulator deep link must succeed.')
    await account.waitFor()
    await canvas.waitFor()
    assert.equal(page.url(), app.origin + officePath)
    console.log('Verified protected deep link, username sign-in, session restoration, and Simulator canvas.')

    await open('/reports')
    await page.getByRole('heading', { name: 'Reports', exact: true }).waitFor()
    for (const annex of ['A', 'B']) {
      await page.getByRole('button', { name: new RegExp(`^Annex ${annex} `) }).click()
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 30000 }),
        page.getByRole('button', { name: 'Download Word', exact: true }).click(),
      ])
      assert.match(download.suggestedFilename(), new RegExp(`^CIAS-Annex-${annex}-.*\\.docx$`))
      const archive = unzipSync(await readFile(await download.path()))
      assert.match(strFromU8(archive['word/document.xml']), /<w:document\b/)
    }
    console.log('Verified Annex A and B Word downloads. No reports were saved or submitted.')
  }
} finally {
  await browser.close()
}
