import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright-core'
import { localConfig } from '../scripts/local-config.mjs'
import { employees } from '../src/office-simulator/data/employees.js'
import { originalDesign } from '../src/office-simulator/data/officeDesign.js'

const { service, client } = localConfig()
const existing = await service.from('office_simulator').select('id').maybeSingle()
assert.equal(existing.error, null)
assert.equal(existing.data, null, 'Use a local database without shared simulator data for this test.')
const token = randomBytes(5).toString('hex')
const password = 'OfficeQA' + token
const date = '2030-04-02'
const people = []
const errors = []
const holidays = []
let browser

async function read(result) {
  const { data, error } = await result
  assert.equal(error, null, error?.message)
  return data
}

async function provision(suffix, full_name, capabilities = []) {
  const username = 'oqa' + token + suffix
  const email = username + '@identity.cias.invalid'
  const { user } = await read(service.auth.admin.createUser({ email, password, email_confirm: true }))
  const fixture = { id: user.id, username, email }
  people.push(fixture)
  await read(service.from('profiles').insert({
    id: user.id, username, full_name, designation: 'QA', capabilities, must_change_password: false,
  }))
  return fixture
}

async function open(person, viewport) {
  const page = await browser.newPage({ viewport, colorScheme: 'light' })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(process.env.CIAS_APP_URL || 'http://127.0.0.1:5173')
  await page.getByRole('textbox', { name: 'Username' }).fill(person.username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const openNavigation = page.getByRole('button', { name: 'Open navigation' })
  await page.getByRole('button', { name: 'Account menu' }).waitFor()
  if (await openNavigation.isVisible()) await openNavigation.click()
  await page.getByRole('link', { name: 'Office Simulator', exact: true }).click()
  await page.getByRole('heading', { name: 'Office Simulator', exact: true }).waitFor()
  return page
}

const openSettings = page => page.getByRole('button', { name: 'Office settings' }).click()
const closeSettings = page => page.getByRole('dialog', { name: 'Office settings' }).getByRole('button', { name: 'Close', exact: true }).click()
const assertFits = async page => {
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight), false)
  const toolbar = await page.locator('.sim-toolbar').boundingBox()
  assert.ok(toolbar && toolbar.y + toolbar.height <= page.viewportSize().height)
}

try {
  const editor = await provision('admin', 'QA Office Editor ' + token, ['calendar:manage'])
  const employee = await provision('staff', 'QA Office Member ' + token)
  const staffClient = client()
  const editorClient = client()
  await read(staffClient.auth.signInWithPassword({ email: employee.email, password }))
  await read(editorClient.auth.signInWithPassword({ email: editor.email, password }))
  assert.ok((await client().from('office_simulator').select('data')).error)
  await read(service.from('leave_requests').insert([
    { requester_id: employee.id, starts_on: date, ends_on: '2030-04-03', reason: 'QA approved', status: 'approved' },
    { requester_id: editor.id, starts_on: date, ends_on: date, reason: 'QA pending', status: 'pending' },
  ]))
  holidays.push(await read(service.from('calendar_events').insert({
    title: 'QA Holiday ' + token, category_id: 'holiday', starts_at: '2029-04-02T00:00:00+08:00',
    ends_at: '2029-04-03T00:00:00+08:00', rrule: 'FREQ=YEARLY;BYMONTH=4;BYMONTHDAY=2',
    all_day: true, owner_id: editor.id, visibility: 'office',
  }).select('id,title').single()))
  const [avatar] = employees
  const imported = { ...avatar, name: 'Imported Avatar ' + token, color: '#36699c', desk: 'w9' }
  const exportData = {
    format: 'cias-office-browser-v1',
    design: { ...originalDesign, theme: 'studio' },
    defaultDesign: { ...originalDesign, theme: 'coastal' },
    staff: [imported, { ...employees[1], name: 'QA Office Editor ' + token }],
  }
  browser = await chromium.launch({
    channel: process.env.CIAS_BROWSER_CHANNEL || 'msedge',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  const desktop = await open(editor, { width: 1440, height: 960 })
  await desktop.locator('.office-simulator canvas').waitFor({ state: 'visible' })
  await assertFits(desktop)
  await desktop.getByRole('button', { name: 'Set up office' }).click()
  await desktop.getByLabel('Office export').setInputFiles({
    name: 'office.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exportData)),
  })
  await desktop.getByRole('button', { name: 'Import 2 avatars' }).click()
  await desktop.getByText(imported.name, { exact: true }).first().waitFor()
  const readOffice = () => read(editorClient.from('office_simulator').select('version,data').single())
  const initial = await readOffice()
  assert.equal(initial.version, 1)
  assert.equal(initial.data.design.theme, 'studio')
  assert.equal(initial.data.defaultDesign.theme, 'coastal')
  assert.deepEqual(initial.data.staff[0], imported)
  assert.equal(initial.data.staff[1].employeeId, editor.id)
  const overwrite = await editorClient.rpc('save_office_simulator', { expected_version: 0, office_data: initial.data })
  assert.equal(overwrite.error?.code, '40001')
  const denied = await staffClient.rpc('save_office_simulator', { expected_version: 1, office_data: initial.data })
  assert.equal(denied.error?.code, '42501')

  await openSettings(desktop)
  await desktop.getByText('Employee links (1 to review)').click()
  await desktop.getByLabel(imported.name, { exact: false }).filter({ visible: true }).first().selectOption(employee.id)
  await desktop.getByRole('button', { name: 'Save employee links' }).click()
  await desktop.getByRole('dialog', { name: 'Office settings' }).waitFor({ state: 'hidden' })
  const linked = await readOffice()
  assert.deepEqual(linked.data.staff[0], { ...imported, employeeId: employee.id })
  assert.deepEqual(await read(staffClient.rpc('office_simulator_leave', { office_date: date })), [employee.id])
  assert.deepEqual(await read(staffClient.rpc('office_simulator_leave', { office_date: '2030-04-03' })), [employee.id])
  assert.deepEqual(await read(staffClient.rpc('office_simulator_leave', { office_date: '2030-04-04' })), [])
  assert.deepEqual(await read(staffClient.from('leave_requests').select('reason').eq('requester_id', editor.id)), [])

  await desktop.getByRole('button', { name: 'Edit office' }).click()
  const newer = { ...linked.data, design: { ...linked.data.design, theme: 'coastal' } }
  const newerVersion = await read(editorClient.rpc('save_office_simulator', {
    expected_version: linked.version, office_data: newer,
  }))
  await desktop.getByRole('button', { name: 'Save office', exact: true }).click()
  await desktop.getByText('Someone saved a newer office.', { exact: false }).waitFor()
  assert.deepEqual(await readOffice(), { version: newerVersion, data: newer })
  await desktop.getByRole('button', { name: 'Reload shared office' }).click()
  await desktop.getByText('Someone saved a newer office.', { exact: false }).waitFor({ state: 'hidden' })

  await desktop.getByRole('button', { name: 'Edit office' }).click()
  await desktop.getByRole('button', { name: 'Appearance', exact: true }).click()
  await desktop.getByLabel('Office theme').selectOption('slate')
  await desktop.getByRole('button', { name: 'Save office', exact: true }).click()
  await desktop.getByRole('button', { name: 'Close office editor' }).waitFor({ state: 'hidden' })
  const edited = await readOffice()
  assert.equal(edited.data.design.theme, 'slate')
  assert.equal(edited.version, newerVersion + 1)

  await openSettings(desktop)
  await desktop.getByLabel('Attendance date').fill(date)
  await desktop.getByText('Holiday · ' + holidays[0].title, { exact: true }).waitFor()
  await desktop.getByText('Overtime (0)', { exact: true }).click()
  await desktop.getByLabel('Overtime employee').selectOption(editor.id)
  await desktop.getByLabel('Overtime starts').fill('10:00')
  await desktop.getByLabel('Overtime ends').fill('12:00')
  await desktop.getByRole('button', { name: 'Save overtime' }).click()
  await desktop.getByText('Overtime (1)', { exact: true }).waitFor()
  await closeSettings(desktop)
  await assertFits(desktop)
  assert.deepEqual(await read(staffClient.from('office_overtime').select('employee_id,start_minute,end_minute').eq('work_date', date)), [
    { employee_id: editor.id, start_minute: 600, end_minute: 720 },
  ])
  assert.ok((await staffClient.from('office_overtime').insert({
    work_date: date, employee_id: employee.id, start_minute: 600, end_minute: 720,
  })).error)
  await desktop.close()

  const mobile = await open(employee, { width: 390, height: 844 })
  await assertFits(mobile)
  await openSettings(mobile)
  await mobile.getByLabel('Attendance date').fill(date)
  await mobile.getByText('Holiday · ' + holidays[0].title, { exact: true }).waitFor()
  await closeSettings(mobile)
  await mobile.getByLabel('Preview time').fill('11:00')
  await mobile.getByRole('button', { name: 'Go to time' }).click()
  const showSidebar = mobile.getByRole('button', { name: 'Show sidebar' })
  if (await showSidebar.isVisible()) await showSidebar.click()
  await mobile.getByText('1 in office', { exact: true }).waitFor()
  await mobile.locator('.team-row').filter({ hasText: 'QA Office Editor ' + token }).getByTitle('Working overtime').waitFor()
  await mobile.getByRole('button', { name: new RegExp(imported.name) }).click()
  await mobile.getByText('On leave', { exact: true }).first().waitFor()
  assert.equal(await mobile.getByRole('button', { name: 'Edit office' }).count(), 0)
  const dark = mobile.getByRole('button', { name: 'Dark mode' })
  await dark.click()
  assert.equal(await mobile.locator('.office-simulator').getAttribute('data-theme'), 'dark')
  assert.equal(await mobile.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await assertFits(mobile)
  assert.equal(await mobile.locator('.office-simulator .dashboard').evaluate(
    element => getComputedStyle(element).gridTemplateColumns.split(' ').length), 1)
  const navigation = mobile.getByRole('button', { name: 'Open navigation' })
  for (const [label, route] of [['Calendar', '/'], ['Messages', '/messages'], ['My Tasks', '/tasks'], ['Office Simulator', '/office-simulator']]) {
    await navigation.click()
    await mobile.getByRole('dialog').getByRole('link', { name: label, exact: true }).click()
    await mobile.waitForURL(url => url.pathname === route)
  }
  await mobile.getByRole('heading', { name: 'Office Simulator', exact: true }).waitFor()
  await openSettings(mobile)
  await mobile.getByRole('link', { name: 'My avatar' }).click()
  await mobile.waitForURL(url => url.searchParams.get('employee') === 'me')
  await mobile.getByRole('heading', { name: imported.name }).waitFor()
  await mobile.goto(new URL('/office-simulator?employee='+editor.id,mobile.url()).href)
  await mobile.getByRole('heading', { name: 'QA Office Editor ' + token }).waitFor()
  await assertFits(mobile)
  await mobile.setViewportSize({ width: 667, height: 375 })
  await assertFits(mobile)
  assert.equal(await mobile.locator('.office-simulator .dashboard').evaluate(
    element => getComputedStyle(element).gridTemplateColumns.split(' ').length), 2)
  assert.deepEqual(errors, [])
  console.log('Verified simulator import, approved leave, recurring holidays, overtime assignment, stale saves and mobile navigation.')
} finally {
  await browser?.close()
  const office = await read(service.from('office_simulator').select('version,data').maybeSingle())
  if (office?.data.staff.some(person => person.name === 'Imported Avatar ' + token)) {
    await read(service.from('office_simulator').delete().eq('id', 1).eq('version', office.version))
  }
  for (const { id } of holidays) {
    await read(service.from('calendar_events').delete().eq('id', id))
  }
  for (const { id } of people) {
    await read(service.from('leave_requests').delete().eq('requester_id', id))
    await read(service.auth.admin.deleteUser(id))
  }
}
