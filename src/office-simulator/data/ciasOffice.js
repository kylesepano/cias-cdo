import { avatars, genders } from './avatars.js'
import { employees, statuses } from './employees.js'
import { originalDesign } from './officeDesign.js'
import { cleanStatusNote } from './roster.js'
import { prepareLayout } from '../sim/editorLayout.js'

export const starterOffice = { design: originalDesign, defaultDesign: originalDesign, staff: employees }
export const exportFormat = 'cias-office-browser-v1'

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
