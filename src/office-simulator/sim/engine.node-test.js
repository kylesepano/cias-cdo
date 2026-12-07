import assert from 'node:assert/strict'
import test from 'node:test'
import { day, employees } from '../data/employees.js'
import { makeAddition, originalDesign } from '../data/officeDesign.js'
import { breakSpots, builtInFurniture, chatSpots, cubicleShape, entry, office, printSpot, walls, workstations, zones } from '../data/layout.js'
import { applyCompactSeating, restoreStaff } from '../data/roster.js'
import { OfficeSimulation, formatTime } from './engine.js'
import { prepareLayout } from './editorLayout.js'
import { clearSegment, findPath, isWalkable } from './navigation.js'

function advanceUntil(sim, condition, maxSteps = 20000) {
  for (let step = 0; step < maxSteps && !condition(); step++) sim.step(.1)
  assert.ok(condition(), 'Simulation did not reach the expected state')
}

test('previewing an exact minute displays that minute', () => {
  const sim = new OfficeSimulation([])
  sim.seek(600)
  assert.equal(formatTime(sim.minute), '10:00 AM')
})

test('cubicle chairs are approached through the opening shown in the floor plan', () => {
  const cubicles = workstations.filter(desk => desk.opening)
  assert.deepEqual(cubicles.map(desk => desk.opening), [
    'west', 'east', 'west', 'east', 'west', 'east', 'west', 'south', 'east', 'west', 'west', 'south',
  ])
  const close = (a, b) => assert.ok(Math.abs(a - b) < .001)
  for (const [inner, front] of [[0, 6], [1, 3], [4, 2], [5, 8], [9, 10]]) {
    const desk = cubicles[front]
    close(desk.footprints[0].z + desk.footprints[0].depth / 2, office.depth / 2 - .07)
    close(desk.z - cubicles[inner].z, cubicleShape.back.width)
  }
  for (const [left, right] of [[0, 1], [6, 3], [4, 5], [2, 8]]) {
    const [a] = cubicles[left].footprints
    const [b] = cubicles[right].footprints
    close(a.x + a.width / 2, b.x - b.width / 2)
  }
  close(cubicles[11].x - cubicles[7].x, cubicleShape.back.width)
  close(cubicles[10].x, cubicles[9].x)
  for (const desk of [cubicles[7], cubicles[11]]) {
    const back = desk.footprints[0]
    close(back.z - back.depth / 2, office.back + .12)
  }
  for (const { x, z, rotation, seat, modelDepthScale } of cubicles) {
    const sin = Math.sin(rotation)
    const cos = Math.cos(rotation)
    const toWorld = (localX, localZ) => [x + localX * cos + localZ * modelDepthScale * sin, z - localX * sin + localZ * modelDepthScale * cos]
    assert.ok(clearSegment(toWorld(0, 1.65), seat.approach))
    assert.ok(!clearSegment(toWorld(0, -1.65), seat.approach))
    assert.ok(!clearSegment(toWorld(-1.65, .94), seat.approach))
    assert.ok(!clearSegment(toWorld(1.65, .94), seat.approach))
  }
})

test('the named seating matches the reference and has access to the printer and storage', () => {
  const names = {
    maya: 'Cherrybelle', jordan: 'Kim', olivia: 'Charry', liam: 'Kristine', nia: 'Kyle Dacalos',
    mateo: 'Michelle', ava: 'Sherlyn', ethan: 'Marissa', sofia: 'Pam Sollete', noah: 'Jhonel',
  }
  const staff = employees.map(person => ({
    ...person, name: names[person.id],
  }))
  staff.push({ ...employees[0], id: 'honolito', name: 'Honolito', desk: 'w10' },
    { ...employees[0], id: 'daphney', name: 'Daphney', desk: 'w8' })
  const arranged = applyCompactSeating(staff)
  assert.equal(new Set(arranged.map(person => person.desk)).size, staff.length)
  const deskFor = name => workstations.find(desk => desk.id === arranged.find(person => person.name.startsWith(name)).desk)
  const expected = {
    Cherrybelle: 'e1', Kim: 'e2', Charry: 'w1', Kristine: 'w2', Marissa: 'w7', Michelle: 'w4',
    Sherlyn: 'w6', Daphney: 'w9', Jhonel: 'w8', Kyle: 'w12', Pam: 'w10', Honolito: 'w11',
  }
  for (const [name, desk] of Object.entries(expected)) assert.equal(deskFor(name).id, desk)
  const [kyle, jhonel, honolito, kim, cherrybelle, pam] = ['Kyle', 'Jhonel', 'Honolito', 'Kim', 'Cherrybelle', 'Pam'].map(deskFor)
  const nook = builtInFurniture.find(item => item.id === 'storage-nook')
  const water = builtInFurniture.find(item => item.id === 'water-jugs')
  const close = (a, b) => assert.ok(Math.abs(a - b) < .001)
  const rightWall = office.width / 2 - .12
  close(kyle.x + kyle.width / 2, rightWall)
  close(kyle.x - jhonel.x, kyle.width)
  assert.ok(zones.printer.x + zones.printer.width / 2 < jhonel.x - jhonel.width / 2)
  assert.ok(Math.abs(nook.z - honolito.z) + nook.depth / 2 < honolito.width / 2)
  assert.ok(nook.x - nook.width / 2 > honolito.x + honolito.depth / 2)
  assert.ok(Math.abs(water.z - pam.z) + water.depth / 2 < pam.width / 2)
  assert.ok(water.x - water.width / 2 > pam.x + pam.depth / 2)
  assert.ok(water.z + water.depth / 2 < nook.z - nook.depth / 2)
  assert.equal(builtInFurniture.filter(item => item.type === 'water-storage').length, 5)
  assert.equal(builtInFurniture.filter(item => item.type === 'paper-box').length, 4)
  assert.equal(builtInFurniture.filter(item => item.type === 'cabinet').length, 3)
  close(kim.x - kim.width / 2, -office.width / 2 + .04)
  close(kim.z + kim.depth / 2, office.depth / 2 - .07)
  close(Math.cos(cherrybelle.seat.rotation), -1)
  close(cherrybelle.seat.position[0], -office.width / 2 + .46)
  close(cherrybelle.footprints[0].z - cherrybelle.footprints[0].depth / 2, office.back + .12)
  const [upper, lower] = walls.slice(3)
  const opening = lower.z - lower.depth / 2 - (upper.z + upper.depth / 2)
  close(opening, 2.7)
  close(upper.z + upper.depth / 2, cherrybelle.z + cherrybelle.depth / 2)
  assert.ok(opening < deskFor('Charry').width)
})

test('any available desk connects to every scheduled destination with clear segments', () => {
  const destinations = [
    entry, printSpot.position, ...workstations.map(item => item.seat.approach),
    ...chatSpots.map(item => item.position), ...breakSpots.map(item => item.position),
  ]
  for (const from of destinations) for (const to of destinations) {
    const path = findPath(from, to)
    assert.ok(path, 'No path from ' + from + ' to ' + to)
    assert.deepEqual(path.at(-1), to)
    assert.ok(path.every((point, index) => clearSegment(index ? path[index - 1] : from, point)))
  }
})

test('ten employees complete their activities while speed and frame time change', () => {
  const sim = new OfficeSimulation(employees)
  const phases = new Set()
  const seen = new Set()
  const movements = new Map()
  const frameTimes = [1 / 144, 1 / 29, 1 / 60, 1 / 48]
  const speeds = [1, 2, 5]
  let frame = 0
  while (sim.people.some(person => person.phase !== 'finished') && frame < 45000) {
    const previous = sim.people.map(person => ({ x: person.x, z: person.z }))
    sim.update(frameTimes[frame % frameTimes.length], speeds[Math.floor(frame / 111) % speeds.length])
    const occupied = new Set()
    let printing = 0
    for (const [index, person] of sim.people.entries()) {
      phases.add(person.phase)
      seen.add(person.activity)
      if (person.activity === 'walking') {
        assert.ok(isWalkable([person.x, person.z]))
        if (person.x !== previous[index].x || person.z !== previous[index].z) movements.set(person.id, true)
      }
      if (person.activity === 'print') printing++
      if (person.phase === 'work' || person.activity === 'coffee') {
        const { seat } = sim.workstation(person)
        assert.deepEqual([person.x, person.z], seat.position)
        assert.equal(person.angle, seat.rotation)
        assert.equal(person.seated?.deskId, employees[index].desk)
      }
      if (person.seated) {
        const seat = String(person.seated.position)
        assert.ok(!occupied.has(seat), 'Seat shared at ' + seat)
        occupied.add(seat)
      }
    }
    assert.ok(printing < 2)
    frame++
  }
  assert.equal(movements.size, employees.length)
  assert.deepEqual(sim.routeFailures, [])
  assert.ok(['idle', 'walking', 'standing', 'sitting', 'typing', 'coffee', 'print', 'chat'].every(activity => seen.has(activity)))
  assert.ok(['rising', 'lowering', 'orient'].every(phase => phases.has(phase)))
  assert.ok(sim.people.every(person => person.phase === 'finished'))
  assert.ok(sim.people.every(person => person.done.size === person.schedule.length))
  assert.ok(sim.people.every(person => person.schedule.every(event => !['water', 'oven'].includes(event.kind))))
  sim.restart()
  assert.ok(sim.people.every(person => !person.visible && !person.done.size))
  assert.equal(sim.log.length, 0)
})

test('employees use reachable appliances in turn and prepare lunch before noon', () => {
  const fixtures = prepareLayout({
    ...originalDesign,
    added: [makeAddition('custom-1', 'oven', -4.75, -2.8), makeAddition('custom-2', 'dispenser', -2.5, -3.5)],
    changes: { 'custom-1': { x: -4.75, z: -2.8 }, 'custom-2': { x: -2.5, z: -3.5, angle: 90, sizeZ: 1.1 } },
  })
  assert.ok(!fixtures.error, fixtures.error)
  const { waterSpots: [water], ovenSpots: [oven] } = fixtures.layout
  assert.ok(water.position[0] > -2.5)
  assert.ok(oven.position[1] > -2.8)
  const openDesks = fixtures.layout.workstations.filter(desk => !employees.some(person => person.desk === desk.id))
  const staff = [...employees, ...openDesks.map(({ id }) => ({ ...employees[0], id: 'employee-' + id, desk: id }))]
  const sim = new OfficeSimulation(staff, fixtures)
  const prepared = new Set()
  const gotWater = new Set()
  for (let step = 0; sim.people.some(person => person.phase !== 'finished') && step < 20000; step++) {
    sim.step(.1)
    const using = new Set()
    for (const person of sim.people) {
      if (person.phase !== 'task' || !['water', 'oven'].includes(person.activity)) continue
      const station = person.activity === 'water' ? water : oven
      assert.deepEqual([person.x, person.z], station.position)
      assert.equal(person.seated, null)
      assert.ok(!using.has(station.stationId))
      using.add(station.stationId)
      if (person.activity === 'water') gotWater.add(person.id)
      else {
        assert.ok(sim.minute < day.lunchStart)
        prepared.add(person.id)
      }
    }
  }
  assert.ok(sim.people.every(person => person.phase === 'finished'))
  assert.equal(prepared.size, staff.length)
  assert.equal(gotWater.size, staff.length)
  assert.deepEqual(sim.routeFailures, [])
  assert.equal(sim.reservations.size, 0)
})

test('reassignment keeps the workday running and holds the old cubicle until the employee stands', () => {
  const sim = new OfficeSimulation(employees)
  const olivia = sim.people.find(person => person.id === 'olivia')
  const profile = sim.staff[olivia.index]
  advanceUntil(sim, () => olivia.phase === 'work')
  const time = sim.minute
  assert.equal(olivia.phase, 'work')
  assert.equal(sim.saveEmployee({ ...profile, desk: 'w2' }), false)
  assert.equal(sim.saveEmployee({ ...profile, desk: 'w4' }), true)
  assert.equal(sim.minute, time)
  assert.equal(sim.deskAvailable('w1'), false)
  sim.step(.033)
  assert.equal(olivia.phase, 'rising')
  assert.equal(sim.deskAvailable('w1'), false)
  for (let i = 0; i < 40; i++) sim.step(.033)
  assert.equal(sim.deskAvailable('w1'), true)
  for (let i = 0; i < 400 && olivia.seated?.deskId !== 'w4'; i++) sim.step(.033)
  assert.equal(olivia.phase, 'work')
  assert.equal(olivia.seated.deskId, 'w4')
})

test('a full office supports new hires and restores custom profiles', () => {
  const sim = new OfficeSimulation(employees)
  const free = workstations.filter(desk => sim.deskAvailable(desk.id))
  for (const [index, desk] of free.entries()) {
    const person = { id: 'employee-123-' + index, desk: desk.id, name: 'New teammate ' + index,
      role: 'Coordinator', color: '#62a387', gender: 'nonbinary', avatar: 'coils' }
    assert.equal(sim.saveEmployee(person), true)
  }
  assert.equal(sim.people.length, workstations.length)
  assert.equal(sim.saveEmployee({ ...sim.staff.at(-1), id: 'employee-124-1' }), false)
  assert.deepEqual(restoreStaff(sim.staff), sim.staff)
  const legacy = restoreStaff([{ ...employees[0], name: 'Saved Director', avatar: 'short', gender: undefined }])
  assert.equal(legacy[0].name, 'Saved Director')
  assert.equal(legacy[0].avatar, 'short')
  assert.equal(legacy[0].gender, employees[0].gender)
  advanceUntil(sim, () => sim.people.every(person => person.phase === 'finished'))
  assert.deepEqual(sim.routeFailures, [])
  assert.ok(sim.people.every(person => person.done.size + person.skipped.size === person.schedule.length))
})

test('manual statuses move employees and leave overrides and restores a manual status', () => {
  const sim = new OfficeSimulation(employees)
  const person = sim.people[0]
  const setStatus = changes => assert.ok(sim.saveEmployee({ ...sim.staff[0], ...changes }))
  advanceUntil(sim, () => person.phase === 'work')
  setStatus({ status: 'onBreak' })
  assert.equal(sim.displayActivity(person), 'onBreak')
  advanceUntil(sim, () => person.phase === 'held')
  assert.deepEqual([person.x, person.z], breakSpots[0].position)
  setStatus({ status: 'field' })
  assert.equal(sim.displayActivity(person), 'field')
  advanceUntil(sim, () => person.phase === 'offsite')
  assert.equal(person.visible, false)
  setStatus({ onLeave: true })
  assert.equal(sim.displayActivity(person), 'onLeave')
  advanceUntil(sim, () => person.activity === 'onLeave')
  const restored = restoreStaff(sim.staff)
  assert.equal(restored[0].onLeave, true)
  assert.equal(restored[0].status, 'field')
  setStatus({ onLeave: false })
  assert.equal(sim.displayActivity(person), 'field')
  setStatus({ status: 'working' })
  assert.equal(sim.displayActivity(person), 'typing')
  advanceUntil(sim, () => person.phase === 'work')
  assert.equal(person.seated.deskId, 'e1')
  assert.equal(sim.routeFailures.length, 0)
})

test('a full day includes early arrivals, lunch, overtime, and lights off in an empty office at night', () => {
  const sim = new OfficeSimulation(employees)
  assert.equal(formatTime(sim.minute), '12:00 AM')
  assert.equal(sim.lightsOff, true)
  assert.equal(sim.entranceLocked, true)
  assert.ok(sim.saveEmployee({ ...employees[0], status: 'working' }))
  assert.ok(sim.saveEmployee({ ...employees[1], onLeave: true }))
  assert.ok(sim.saveEmployee({ ...employees[2], status: 'field' }))
  advanceUntil(sim, () => sim.people.some(person => person.visible))
  assert.ok(sim.minute < day.workStart)
  assert.equal(sim.people[0].visible, false)
  assert.equal(sim.lightsOff, false)
  assert.equal(sim.entranceLocked, false)
  advanceUntil(sim, () => sim.minute >= day.lunchStart)
  assert.equal(formatTime(sim.minute), '12:00 PM')
  assert.equal(sim.displayActivity(sim.people[1]), 'onLeave')
  assert.equal(sim.displayActivity(sim.people[2]), 'field')
  const present = sim.people.filter(person => person.visible)
  assert.equal(present.length, employees.length - 2)
  assert.ok(present.every(person => sim.displayActivity(person) === 'lunch'))
  assert.equal(sim.lightsOff, true)
  assert.equal(sim.entranceLocked, false)
  const locations = present.map(({ x, z, phase }) => [x, z, phase])
  assert.ok(sim.saveEmployee({ ...employees[2], status: 'automatic' }))
  advanceUntil(sim, () => sim.minute >= day.lunchEnd - 1)
  assert.deepEqual(sim.people.filter(person => person.visible), present)
  assert.deepEqual(present.map(({ x, z, phase }) => [x, z, phase]), locations)
  assert.equal(sim.displayActivity(sim.people[2]), 'away')
  assert.equal(sim.log.filter(entry => entry.activity === 'lunch').length, present.length)
  advanceUntil(sim, () => sim.minute >= day.lunchEnd)
  assert.equal(formatTime(sim.minute), '1:00 PM')
  advanceUntil(sim, () => sim.people[0].phase === 'work')
  assert.equal(sim.displayActivity(sim.people[0]), 'typing')
  assert.equal(sim.people[1].visible, false)
  assert.equal(sim.people[2].visible, true)
  advanceUntil(sim, () => sim.minute >= day.nightStart)
  assert.ok(sim.people.some(person => !person.visible && person.phase === 'finished'))
  assert.ok(sim.people.some(person => person.visible))
  assert.equal(sim.lightsOff, false)
  advanceUntil(sim, () => sim.people.every(person => !person.visible))
  assert.ok(sim.minute > day.workEnd)
  assert.equal(sim.lightsOff, true)
  assert.equal(sim.entranceLocked, true)
  assert.equal(sim.dayNumber, 1)
  advanceUntil(sim, () => sim.dayNumber === 2)
  assert.equal(formatTime(sim.minute), '12:00 AM')
  assert.ok(sim.people.every(person => !person.visible))
  assert.deepEqual(sim.routeFailures, [])
})

test('midnight starts a new schedule at 5x without resetting saved employee settings or playback', () => {
  const sim = new OfficeSimulation(employees)
  const edited = { ...employees[0], note: 'Training tomorrow', onLeave: true }
  assert.ok(sim.saveEmployee(edited))
  advanceUntil(sim, () => sim.minute > day.end - .5)
  const previousLog = sim.log[0]
  const previousElapsed = sim.elapsed
  const office = sim.layout
  sim.update(.2, 5)
  assert.equal(sim.dayNumber, 2)
  assert.ok(sim.minute > 0 && sim.minute < 1)
  assert.ok(sim.elapsed > previousElapsed)
  assert.equal(sim.layout, office)
  assert.deepEqual(sim.staff[0], edited)
  assert.equal(sim.displayActivity(sim.people[0]), 'onLeave')
  assert.ok(sim.people.every(person => !person.visible && !person.done.size))
  assert.ok(sim.log.includes(previousLog))
  advanceUntil(sim, () => sim.people.some(person => person.visible))
  assert.equal(sim.log[0].day, 2)
  assert.equal(sim.lightsOff, false)
  advanceUntil(sim, () => sim.dayNumber === 3)
  assert.ok(sim.lightsOff)
  assert.deepEqual(sim.routeFailures, [])
})

test('CIAS holiday attendance admits only scheduled staff and approved leave takes precedence', () => {
  const staff = employees.slice(0, 3).map(person => ({ ...person, employeeId: person.id }))
  const [working, onLeave] = staff
  const sim = new OfficeSimulation(staff)
  const shift = { start_minute: 10 * 60, end_minute: 13 * 60 }
  sim.approvedLeave = new Set([onLeave.employeeId])
  sim.attendance = { holiday: true, overtime: new Map([[working.employeeId, shift], [onLeave.employeeId, shift]]) }

  sim.seek(9 * 60)
  assert.equal(sim.entranceLocked, true)
  assert.deepEqual(sim.people.map(person => sim.displayActivity(person)), ['away', 'onLeave', 'holiday'])
  sim.seek(12 * 60 + 30)
  assert.deepEqual(sim.people.map(person => sim.displayActivity(person)), ['overtime', 'onLeave', 'holiday'])
  assert.equal(sim.entranceLocked, false)
  assert.equal(sim.lightsOff, false)
  sim.seek(13 * 60 + 30)
  assert.equal(sim.entranceLocked, true)
  assert.equal(sim.lightsOff, true)
})

test('CIAS regular days use the recorded overtime end and remove simulated overtime for everyone else', () => {
  const staff = employees.slice(0, 2).map(person => ({ ...person, employeeId: person.id }))
  const sim = new OfficeSimulation(staff)
  sim.attendance = { holiday: false, overtime: new Map([
    [staff[0].employeeId, { start_minute: day.workEnd, end_minute: 19 * 60 }],
  ]) }
  sim.seek(18 * 60)
  assert.equal(sim.people[1].departure.at, day.workEnd)
  assert.equal(sim.people[1].visible, false)
  assert.equal(sim.displayActivity(sim.people[0]), 'overtime')
  sim.seek(19 * 60 + 30)
  assert.equal(sim.entranceLocked, true)
})

test('an employee on approved hourly leave returns to the office after their leave ends', () => {
  const employee = { ...employees[0], employeeId: 'employee-1' }
  const sim = new OfficeSimulation([employee])
  sim.approvedLeaveWindows.set(employee.employeeId, [[9 * 60, 10 * 60]])
  sim.seek(9 * 60 + 15)
  assert.equal(sim.displayActivity(sim.people[0]), 'onLeave')
  assert.equal(sim.people[0].visible, false)
  advanceUntil(sim, () => sim.minute >= 10 * 60 + 10)
  assert.equal(sim.people[0].visible, true)
  assert.notEqual(sim.displayActivity(sim.people[0]), 'onLeave')
})
