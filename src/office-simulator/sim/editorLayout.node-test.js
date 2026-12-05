import assert from 'node:assert/strict'
import test from 'node:test'
import { employees } from '../data/employees.js'
import { makeAddition, officeDefaultLayoutKey, officeLayoutKey, originalDesign } from '../data/officeDesign.js'
import { OfficeSimulation } from './engine.js'
import { initialLayout, layoutGeometry, loadOfficeLayout, prepareLayout } from './editorLayout.js'

test('a rearranged office routes employees to their relocated, rotated workstations', () => {
  const cabinet = makeAddition('custom-1', 'cabinet', -1.25, -3.7)
  const dispenser = makeAddition('custom-2', 'dispenser', -.25, -2.25)
  const edits = {
    ...originalDesign,
    theme: 'coastal',
    added: [cabinet, dispenser],
    changes: {
      w1: { z: 1.01, angle: 180 },
      entry: { x: -2.12, width: 2.1 },
      'partition-1': { gap: 1.2 },
      'custom-1': { x: cabinet.x, z: cabinet.z },
      'custom-2': { x: dispenser.x, z: dispenser.z },
    },
  }
  const loaded = loadOfficeLayout({ getItem: key => key === officeLayoutKey && JSON.stringify(edits) })
  const { layout, navigation } = loaded
  assert.equal(loaded.design.theme, 'coastal')
  assert.equal(layout.entry[0], -2.12)
  assert.equal(layout.entry[1], layout.office.back - 1.25)
  assert.equal(layout.byId.get('custom-1').type, 'cabinet')
  assert.equal(layout.byId.get('custom-2').type, 'dispenser')
  assert.ok(!navigation.isWalkable([cabinet.x, cabinet.z]))
  assert.ok(!navigation.isWalkable([dispenser.x, dispenser.z]))
  assert.equal(layout.solids.find(group => group.item.id === 'partition-1').parts.length, 2)
  const sim = new OfficeSimulation(employees, loaded)
  const olivia = sim.people[2]
  for (let i = 0; i < 7500 && olivia.phase !== 'work'; i++) sim.step(.1)
  const desk = layout.workstations.find(item => item.id === 'w1')
  assert.equal(olivia.phase, 'work')
  assert.notDeepEqual(desk.seat.position, initialLayout.workstations.find(item => item.id === 'w1').seat.position)
  assert.deepEqual([olivia.x, olivia.z], desk.seat.position)
  assert.equal(olivia.angle, desk.seat.rotation)
  assert.ok(navigation.findPath(layout.entry, desk.seat.approach))
  for (let i = 0; i < 20000 && sim.dayNumber === 1; i++) sim.step(.1)
  assert.equal(sim.dayNumber, 2)
  assert.ok(sim.minute < 1)
  assert.deepEqual(sim.routeFailures, [])
})

test('overlapping furniture and blocked destinations are rejected, and appearance preserves layout geometry', () => {
  const blocked = prepareLayout({ ...originalDesign, changes: { 'partition-0': { z: -3.425, width: 4.25 } } })
  assert.match(blocked.error, /clear route/)
  const overlap = prepareLayout({ ...originalDesign, changes: { w4: { x: -4.6, z: 4.03 } } })
  assert.match(overlap.error, /overlaps/)
  const appearance = prepareLayout({ ...originalDesign, theme: 'studio', colors: { floor: '#bebcd0' } })
  assert.equal(appearance.layout.palette.floor, '#bebcd0')
  assert.equal(layoutGeometry(appearance.layout), layoutGeometry(initialLayout))
})

test('a small fridge keeps its position, rotation and finish when the office is reloaded', () => {
  const fridge = makeAddition('custom-1', 'small-fridge', -1.25, -3.7)
  const saved = {
    ...originalDesign,
    added: [fridge],
    changes: { [fridge.id]: { x: fridge.x, z: fridge.z, angle: 90, color: '#b6c9d0' } },
  }
  const { layout, navigation } = loadOfficeLayout({ getItem: key => key === officeLayoutKey && JSON.stringify(saved) })
  const item = layout.byId.get(fridge.id)
  assert.equal(item?.type, 'small-fridge')
  assert.equal(item.angle, 90)
  assert.equal(item.color, '#b6c9d0')
  assert.equal(navigation.isWalkable([fridge.x, fridge.z]), false)
  assert.ok(layout.workstations.every(desk => navigation.findPath(layout.entry, desk.seat.approach)))
})
test('an incompatible saved cubicle position retains the saved theme and fixtures that still fit', () => {
  const cabinet = makeAddition('custom-1', 'cabinet', -1.25, -3.7)
  const design = {
    ...originalDesign, theme: 'coastal', added: [cabinet],
    changes: { w4: { x: -4.6, z: 4.03, color: '#865542' }, 'custom-1': { x: cabinet.x, z: cabinet.z } },
  }
  const result = loadOfficeLayout({ getItem: () => JSON.stringify(design) })
  assert.match(result.notice, /cubicle positions/)
  assert.equal(result.layout.byId.get('w4').x, initialLayout.byId.get('w4').x)
  assert.equal(result.layout.byId.get('w4').color, '#865542')
  assert.equal(result.design.theme, 'coastal')
  assert.equal(result.layout.byId.get(cabinet.id).x, cabinet.x)
})

test('older saved layouts adopt the corrected fixture positions and preserve finishes', () => {
  const stored = {
    revision: 1,
    theme: 'coastal',
    changes: {
      e1: { z: -1.78, color: '#836247' },
      'storage-nook': { z: 5.03 },
      w10: { angle: -90 },
      'partition-0': { z: -5.2, width: .69, style: 'solid' },
      printer: { color: '#d4d5e0' },
    },
  }
  const { layout, design } = loadOfficeLayout({ getItem: () => JSON.stringify(stored) })
  assert.equal(layout.byId.get('e1').z, initialLayout.byId.get('e1').z)
  assert.equal(layout.byId.get('e1').color, '#836247')
  assert.equal(layout.byId.get('storage-nook').z, initialLayout.byId.get('storage-nook').z)
  assert.equal(layout.byId.get('w10').angle, initialLayout.byId.get('w10').angle)
  assert.equal(layout.byId.get('partition-0').width, initialLayout.byId.get('partition-0').width)
  assert.equal(layout.byId.get('partition-0').style, 'solid')
  assert.equal(layout.byId.get('printer').color, '#d4d5e0')
  assert.equal(design.theme, 'coastal')
})

test('resizing items updates the saved footprint and keeps walkways validated', () => {
  const edited = {
    ...originalDesign,
    changes: {
      w6: { sizeX: .85, sizeY: 1.15, sizeZ: .8 },
      'forms-cabinet': { sizeX: .85, sizeY: 1.2, sizeZ: .9 },
      entry: { height: 2.85, depth: .28 },
      'partition-1': { depth: .23 },
    },
  }
  const revised = loadOfficeLayout({ getItem: () => JSON.stringify(edited) })
  const { layout, navigation } = revised
  const desk = layout.workstations.find(item => item.id === 'w6')
  const before = initialLayout.workstations.find(item => item.id === 'w6')
  assert.equal(desk.sizeY, 1.15)
  assert.ok(Math.abs(desk.footprints[0].width - before.footprints[0].width * .8) < .001)
  assert.ok(Math.abs(desk.footprints[0].depth - before.footprints[0].depth * .85) < .001)
  assert.notDeepEqual(desk.seat.position, before.seat.position)
  assert.ok(navigation.findPath(layout.entry, desk.seat.approach))
  assert.equal(layout.door.height, 2.85)
  assert.equal(layout.door.depth, .28)
  assert.equal(layout.byId.get('forms-cabinet').sizeY, 1.2)
  const collision = prepareLayout({ ...originalDesign, changes: { 'forms-cabinet': { sizeX: 1.5 } } })
  assert.match(collision.error, /overlaps/)
})

test('the saved default opens when there is no active layout and remains available after further edits', () => {
  const storage = new Map([
    [officeDefaultLayoutKey, JSON.stringify({ ...originalDesign, theme: 'coastal', changes: { 'records-cabinet': { sizeY: 1.2 } } })],
  ])
  const source = { getItem: key => storage.get(key) }
  const restored = loadOfficeLayout(source)
  assert.equal(restored.design.theme, 'coastal')
  assert.equal(restored.layout.byId.get('records-cabinet').sizeY, 1.2)
  storage.set(officeLayoutKey, JSON.stringify({ ...restored.design, theme: 'studio' }))
  assert.equal(loadOfficeLayout(source).design.theme, 'studio')
  assert.equal(loadOfficeLayout(source, officeDefaultLayoutKey).design.theme, 'coastal')
})
