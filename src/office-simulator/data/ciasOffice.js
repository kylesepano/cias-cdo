import { avatars, genders } from './avatars.js'
import { employees, statuses } from './employees.js'
import { originalDesign } from './officeDesign.js'
import { cleanStatusNote, newEmployee } from './roster.js'
import { prepareLayout } from '../sim/editorLayout.js'

export const starterOffice = { design: originalDesign, defaultDesign: originalDesign, staff: [] }
export const exportFormat = 'cias-office-browser-v1'

// Appearance defaults only. Identity always comes from the directory record ID.
const staffLooks = [
  ['Charry May Bagongon', 'bagongon', 'woman'], ['Marissa Barcelona', 'barcelona', 'woman'],
  ['Kyle Czepano Dacalos', 'dacalos', 'man'], ['Michelle Dampog', 'dampog', 'woman'],
  ['Cherrybelle Lao', 'lao', 'woman'], ['Kim Lao', 'lao2', 'man'],
  ['Sherlyn Mae Lasacar', 'lasacar', 'woman'], ['Honolito Lee', 'lee', 'man'],
  ['Jhonel Mira', 'mira', 'man'], ['Daphny Roa', 'roa', 'woman'],
  ['Francence Sellote', 'sellote', 'woman'], ['Kristine Jeremy Yare', 'yare', 'woman'],
]

export function populateEmptyOffice(data, directory) {
  if (data.staff.length) throw new Error('This office already has avatars. Use Employee links to preserve their workstations and appearance.')
  if (!Array.isArray(directory) || !directory.length) throw new Error('No active CIAS employees are available. Check the employee directory first.')
  if (new Set(directory.map(record => record.id)).size !== directory.length) throw new Error('The employee directory contains duplicate IDs. Reload before setting up the office.')
  const { office } = restoreOffice(data)
  const desks = office.layout.workstations
  if (directory.length > desks.length) throw new Error(`There are ${directory.length} employees but only ${desks.length} workstations. Add workstations in Edit office, or import an office with enough desks, before creating the roster.`)
  const reserved = new Map([['cherrybelle lao', 'e1'], ['kim lao', 'e2']])
  const occupied = new Set()
  const reservedDesks = new Set(directory.map(record => reserved.get(normalizeName(record.full_name))).filter(Boolean))
  const staff = []
  for (const record of [...directory].sort((a, b) => a.full_name.localeCompare(b.full_name))) {
    const preferred = reserved.get(normalizeName(record.full_name))
    const desk = desks.find(desk => desk.id === preferred && !occupied.has(desk.id)) ??
      desks.find(desk => !occupied.has(desk.id) && !reservedDesks.has(desk.id)) ??
      desks.find(desk => !occupied.has(desk.id))
    occupied.add(desk.id)
    const person = newEmployee(staff, desk.id)
    const look = staffLooks.find(([name]) => normalizeName(name) === normalizeName(record.full_name))
    staff.push({ ...person, id: `cias-${record.id}`, employeeId: record.id,
      name: record.full_name, role: record.designation,
      ...(look && { avatar: `staff-${look[1]}`, gender: look[2] }),
    })
  }
  return { ...data, staff }
}

export function restoreOffice(data) {
  const office = prepareLayout(data.design)
  const defaults = prepareLayout(data.defaultDesign)
  if (office.error || defaults.error) throw new Error(office.error || defaults.error)
  return { office, defaultDesign: defaults.design, staff: data.staff }
}

export function readOfficeExport(bundle) {
  if (bundle?.format !== exportFormat || !Array.isArray(bundle.staff ?? employees)) {
    throw new Error('Choose an office data export from the standalone simulator.')
  }
  const design = bundle.design ?? bundle.defaultDesign ?? originalDesign
  const { office, defaultDesign } = restoreOffice({ design, defaultDesign: bundle.defaultDesign ?? design })
  const desks = new Set(office.layout.workstations.map(item => item.id))
  const ids = new Set()
  const staff = (bundle.staff ?? employees).map(person => {
    const gender = person?.gender ?? employees.find(employee => employee.id === person?.id)?.gender ?? 'unspecified'
    if (!person || typeof person.id !== 'string' || !person.id || ids.has(person.id) ||
        !desks.delete(person.desk) || typeof person.name !== 'string' || !person.name.trim() ||
        typeof person.role !== 'string' || !Object.hasOwn(avatars, person.avatar) ||
        !Object.hasOwn(genders, gender) || !/^#[\da-f]{6}$/i.test(person.color)) {
      throw new Error('The export contains an invalid employee or duplicate workstation. Your shared office was not changed.')
    }
    ids.add(person.id)
    const { id, name, role, desk, color, avatar } = person
    return {
      id, name, role, desk, color, avatar, gender,
      ...(Object.hasOwn(statuses, person.status) && { status: person.status }),
      ...(person.onLeave === true && { onLeave: true }),
      ...(person.note && { note: cleanStatusNote(person.note) }),
    }
  })
  return { design: office.design, defaultDesign, staff }
}

const normalizeName = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

export function linkExactMatches(staff, directory) {
  const taken = new Set(staff.map(person => person.employeeId).filter(Boolean))
  const names = staff.map(person => normalizeName(person.name))
  return staff.map((person, index) => {
    if (person.employeeId || names.indexOf(names[index]) !== names.lastIndexOf(names[index])) return person
    const matches = directory.filter(record => normalizeName(record.full_name) === names[index])
    return matches.length === 1 && !taken.has(matches[0].id)
      ? { ...person, employeeId: matches[0].id }
      : person
  })
}
