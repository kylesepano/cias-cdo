import assert from 'node:assert/strict'
import test from 'node:test'
import { employees } from '../data/employees.js'
import { makeAddition, originalDesign } from '../data/officeDesign.js'
import { prepareLayout } from './editorLayout.js'
import { OfficeSimulation } from './engine.js'
import { endMeeting, startMeeting } from './meeting.js'

function runUntil(simulation, complete) {
  for (let step = 0; step < 5000 && !complete(); step++) simulation.step(.1)
  assert.ok(complete(), 'The meeting animation did not finish.')
}

test('present employees use existing chairs and male avatars carry and return every borrowed chair', () => {
  const chair = makeAddition('custom-1', 'chair', -9.4, .58)
  const office = prepareLayout({
    ...originalDesign, added: [chair], changes: { [chair.id]: { x: chair.x, z: chair.z } },
  })
  assert.equal(office.error, undefined)
  const staff = office.layout.workstations.slice(0, 13).map((desk, index) => ({
    ...employees[index % employees.length], id: desk.id, desk: desk.id,
    gender: index < 3 ? 'man' : 'woman', onLeave: index === 12,
  }))
  const simulation = new OfficeSimulation(staff, office)
  assert.equal(startMeeting(simulation), false)
  simulation.seek(9 * 60)
  assert.equal(startMeeting(simulation), true)
  const meeting = simulation.meeting
  assert.equal(meeting.participants.size, 12)
  assert.equal(meeting.chairs[0].id, chair.id)
  assert.equal(meeting.chairs.filter(item => item.borrowed).length, 11)
  assert.deepEqual([...meeting.runners], staff.slice(0, 3).map(person => person.id))
  runUntil(simulation, () => simulation.people.some(person => person.carryingChair))
  runUntil(simulation, () => meeting.phase === 'active')
  assert.equal(simulation.people.filter(person => person.seated?.meetingChair).length, 12)
  assert.equal(simulation.people[12].visible, false)

  endMeeting(simulation)
  runUntil(simulation, () => simulation.meeting === null)
  assert.ok(meeting.chairs.every(item => !item.borrowed || item.location === 'stack'))
  assert.ok(simulation.people.every(person => !person.carryingChair && !person.seated?.meetingChair))
  assert.deepEqual(simulation.routeFailures, [])
})

test('ending the meeting during setup returns a chair a fallback carrier already picked up', () => {
  const office = prepareLayout(originalDesign)
  const simulation = new OfficeSimulation([{ ...employees[0], gender: 'unspecified' }], office)
  simulation.seek(9 * 60)
  assert.equal(startMeeting(simulation), true)
  runUntil(simulation, () => Boolean(simulation.people[0].carryingChair))
  const chair = simulation.people[0].carryingChair
  endMeeting(simulation)
  runUntil(simulation, () => simulation.meeting === null)
  assert.equal(chair.location, 'stack')
  assert.deepEqual(simulation.routeFailures, [])
})
