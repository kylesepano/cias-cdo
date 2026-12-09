import { avatars, genders } from './avatars.js'
import { employees, statuses } from './employees.js'
import { workstations } from './layout.js'

export const storageKey = 'office-simulator.people.v1'
export const compactSeatingKey = 'office-simulator.compact-seating.v2'
export const statusNoteLimit = 120
const starterColors = ['#547cb2', '#ae638b', '#40846b', '#bd7942']

export function applyCompactSeating(staff) {
  const seats = [
    [['cherrybelle'], 'e1'], [['kim'], 'e2'],
    [['charry'], 'w1'], [['kristine'], 'w2'], [['marissa'], 'w7'], [['michelle'], 'w4'],
    [['sherlyn', 'sheryln'], 'w6'], [['daphney'], 'w9'],
    [['jhonel'], 'w8'], [['kyle'], 'w12'], [['pam'], 'w10'], [['honolito'], 'w11'],
  ]
  let arranged = staff
  for (const [names, desk] of seats) {
    const matches = arranged.filter(person => names.includes(person.name.toLowerCase().split(/\s+/)[0]))
    if (matches.length !== 1 || matches[0].desk === desk) continue
    const employee = matches[0]
    arranged = arranged.map(person => {
      if (person.id === employee.id) return { ...person, desk }
      return person.desk === desk ? { ...person, desk: employee.desk } : person
    })
  }
  return arranged
}

export function cleanStatusNote(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, statusNoteLimit).trimEnd() : ''
}

export function newEmployee(staff, desk) {
  return {
    id: 'employee-' + crypto.getRandomValues(new Uint32Array(2)).join('-'),
    name: '',
    role: '',
    gender: 'unspecified',
    avatar: Object.keys(avatars).find(avatar => !avatars[avatar].style && !staff.some(person => person.avatar === avatar)) ?? 'short',
    color: starterColors[staff.length % starterColors.length],
    desk,
  }
}

export function restoreStaff(stored) {
  if (!Array.isArray(stored)) return employees
  const known = new Map(employees.map(person => [person.id, person]))
  const saved = new Map(stored.filter(person => known.has(person?.id) || /^employee-\d+-\d+$/.test(person?.id))
    .map(person => [person.id, person]))
  const used = new Set()
  const staff = []
  for (const id of new Set([...known.keys(), ...saved.keys()])) {
    const storedPerson = saved.get(id)
    const fallback = known.get(id)
    const name = typeof storedPerson?.name === 'string' && storedPerson.name.trim().slice(0, 30) || fallback?.name
    const role = typeof storedPerson?.role === 'string' && storedPerson.role.trim().slice(0, 34) || fallback?.role
    if (!name || !role) continue
    const preferred = [storedPerson?.desk, fallback?.desk].find(desk => !used.has(desk) && workstations.some(item => item.id === desk))
    const desk = preferred ?? workstations.find(item => !used.has(item.id))?.id
    if (!desk) break
    used.add(desk)
    const note = cleanStatusNote(storedPerson?.note)
    staff.push({
      id, name, role, desk,
      avatar: Object.hasOwn(avatars, storedPerson?.avatar) ? storedPerson.avatar : fallback?.avatar ?? 'short',
      gender: Object.hasOwn(genders, storedPerson?.gender) ? storedPerson.gender : fallback?.gender ?? 'unspecified',
      color: /^#[a-f\d]{6}$/i.test(storedPerson?.color) ? storedPerson.color : fallback?.color ?? starterColors[0],
      ...(Object.hasOwn(statuses, storedPerson?.status) && storedPerson.status !== 'automatic' && { status: storedPerson.status }),
      ...(storedPerson?.onLeave === true && { onLeave: true }),
      ...(note && { note }),
    })
  }
  return staff
}
