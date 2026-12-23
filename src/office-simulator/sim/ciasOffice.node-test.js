import test from 'node:test'
import assert from 'node:assert/strict'
import { populateEmptyOffice, starterOffice } from '../data/ciasOffice.js'
import { prepareLayout } from './editorLayout.js'

const directory = [
  { id: 'kyle', full_name: 'Kyle Czepano Dacalos', designation: 'Administrative Staff' },
  { id: 'kim', full_name: 'Kim Lao', designation: 'Assistant CIAS Head' },
  { id: 'cherry', full_name: 'Cherrybelle Lao', designation: 'CIAS Head' },
]

test('empty office setup uses stable directory IDs and distinct workstations, preserving layout', () => {
  const office = populateEmptyOffice(starterOffice, directory)
  assert.equal(office.design, starterOffice.design)
  assert.equal(office.defaultDesign, starterOffice.defaultDesign)
  assert.equal(starterOffice.staff.length, 0)
  assert.equal(office.staff.length, directory.length)
  assert.equal(new Set(office.staff.map(person => person.desk)).size, directory.length)
  for (const record of directory) {
    const person = office.staff.find(person => person.employeeId === record.id)
    assert.equal(person.id, `cias-${record.id}`)
    assert.equal(person.name, record.full_name)
    assert.equal(person.role, record.designation)
  }
  assert.equal(office.staff.find(person => person.employeeId === 'kim').avatar, 'staff-lao2')
  assert.equal(office.staff.find(person => person.employeeId === 'kim').desk, 'e2')
  assert.equal(office.staff.find(person => person.employeeId === 'cherry').desk, 'e1')
  assert.equal(office.staff.find(person => person.employeeId === 'cherry').gender, 'woman')
  assert.equal(office.staff.find(person => person.employeeId === 'kyle').gender, 'man')
})

test('recovery refuses to replace any existing avatar, even an unlinked imported one', () => {
  const office = { ...starterOffice, staff: [{ id: 'legacy', name: 'Legacy' }] }
  assert.throws(() => populateEmptyOffice(office, directory), /already has avatars/)
  assert.deepEqual(office.staff, [{ id: 'legacy', name: 'Legacy' }])
})

test('setup requires a loaded, nonempty, unique directory and enough workstations', () => {
  assert.throws(() => populateEmptyOffice(starterOffice, undefined), /No active/)
  assert.throws(() => populateEmptyOffice(starterOffice, []), /No active/)
  assert.throws(() => populateEmptyOffice(starterOffice, [directory[0], directory[0]]), /duplicate IDs/)
  const capacity = prepareLayout(starterOffice.design).layout.workstations.length
  const people = Array.from({ length: capacity + 1 }, (_, i) => ({ id: String(i), full_name: `Employee ${i}`, designation: 'Staff' }))
  assert.throws(() => populateEmptyOffice(starterOffice, people), /workstations/)
  assert.equal(starterOffice.staff.length, 0)
})

test('unknown employees receive editable neutral appearance without guessing their identity or gender', () => {
  const result = populateEmptyOffice(starterOffice, [{ id: 'new-id', full_name: 'New Employee', designation: 'Staff' }])
  assert.equal(result.staff[0].employeeId, 'new-id')
  assert.equal(result.staff[0].gender, 'unspecified')
})
