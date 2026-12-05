import { buildLayout, cleanDesign, officeDefaultLayoutKey, officeLayoutKey, originalDesign } from '../data/officeDesign.js'
import { createNavigation, defaultNavigation } from './navigation.js'

const overlap = (a, b) => Math.abs(a.x - b.x) < (a.width + b.width) / 2 - .035 &&
  Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 - .035

function collisions(layout) {
  const groups = [...layout.solids, ...layout.exteriorWalls.map((wall, i) =>
    ({ item: { id: 'exterior-' + i, name: 'Exterior wall', type: 'wall' }, parts: [wall] }))]
  return groups.flatMap((a, i) => groups.slice(i + 1).flatMap(b =>
    (a.item.type !== 'wall' || b.item.type !== 'wall') && a.parts.some(part => b.parts.some(other => overlap(part, other)))
      ? [[a.item, b.item]] : []))
}

export const initialLayout = buildLayout(originalDesign)
export const layoutGeometry = layout => JSON.stringify([layout.entry, layout.obstacles,
  layout.workstations.map(desk => desk.seat), layout.printSpot, layout.waterSpots, layout.ovenSpots, layout.chatSpots, layout.breakSpots])
const originalCollisions = new Set(collisions(initialLayout).map(pair => pair.map(item => item.id).sort().join('/')))
const offsets = [[0, 0], ...Array.from({ length: 12 }, (_, i) => .5 * (i + 1)).flatMap(distance =>
  [[distance, 0], [-distance, 0], [0, distance], [0, -distance],
    [distance, distance], [-distance, distance], [distance, -distance], [-distance, -distance]])]
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b))

function relocateSpots(spots, reachable) {
  const placed = []
  for (const spot of spots) {
    const [x, z] = spot.position
    const position = offsets.map(([dx, dz]) => [x + dx, z + dz])
      .find(point => placed.every(item => Math.hypot(point[0] - item.position[0], point[1] - item.position[1]) >= .72) && reachable(point))
    if (!position) return null
    placed.push({ ...spot, position })
  }
  return placed
}

function applianceSpots(items, type, reachable, claimed) {
  return items.filter(item => item.type === type).flatMap(item => {
    const angle = item.angle * Math.PI / 180
    const sin = Math.sin(angle)
    const cos = Math.cos(angle)
    const front = item.depth * (item.sizeZ ?? 1) / 2
    for (const gap of [.34, .48, .62]) {
      for (const offset of [0, -.2, .2]) {
        const distance = front + gap
        const position = [item.x + sin * distance + cos * offset, item.z + cos * distance - sin * offset]
        if (!reachable(position) || claimed.some(point => Math.hypot(position[0] - point[0], position[1] - point[1]) < .65)) continue
        claimed.push(position)
        return [{ stationId: item.id, position, rotation: Math.atan2(item.x - position[0], item.z - position[1]) }]
      }
    }
    return []
  })
}

export function prepareLayout(value) {
  const design = cleanDesign(value)
  const layout = buildLayout(design)
  const { office, solids, entry } = layout
  const outside = [...solids, ...layout.decorationBounds].find(group => group.parts.some(part =>
    Math.abs(part.x) + part.width / 2 > office.width / 2 + .01 ||
    Math.abs(part.z) + part.depth / 2 > office.depth / 2 + .01))
  if (outside) return { error: 'Move ' + outside.item.name + ' inside the floor plan.' }
  const conflicting = collisions(layout).find(pair => !originalCollisions.has(pair.map(item => item.id).sort().join('/')))
  if (conflicting) return { error: conflicting[0].name + ' overlaps ' + conflicting[1].name + '. Move one and try again.' }
  const navigation = Object.keys(design.changes).length || design.added.length ? createNavigation(layout) : defaultNavigation
  const reachable = point => Boolean(navigation.findPath(entry, point))
  if (!navigation.isWalkable(entry)) return { error: 'Clear the main entrance.' }
  const blockedDesk = layout.workstations.find(desk => !reachable(desk.seat.approach))
  if (blockedDesk) return { error: 'Leave a clear route from the main entrance to ' + blockedDesk.name + '.' }
  if (!reachable(layout.printSpot.position)) return { error: 'Leave a clear route from the main entrance to the printer station.' }
  const breakSpots = relocateSpots(layout.breakSpots, reachable)
  const chatSpots = relocateSpots(layout.chatSpots, reachable)
  if (!breakSpots || !chatSpots) return { error: 'Leave more open floor space for employee breaks.' }
  const claimed = [layout.printSpot.position]
  const waterSpots = applianceSpots(layout.items, 'dispenser', reachable, claimed)
  const ovenSpots = applianceSpots(layout.items, 'oven', reachable, claimed)
  return { design, layout: { ...layout, breakSpots, chatSpots, waterSpots, ovenSpots }, navigation }
}

export function loadOfficeLayout(storage, key = officeLayoutKey) {
  try {
    const source = storage ?? globalThis.localStorage
    const stored = source?.getItem(key)
    if (!stored && key === officeLayoutKey) return loadOfficeLayout(source, officeDefaultLayoutKey)
    if (stored) {
      const raw = JSON.parse(stored)
      let saved = cleanDesign(raw)
      const revision = Number.isFinite(raw?.revision) ? raw.revision : 0
      if (revision < originalDesign.revision) {
        const changes = { ...saved.changes }
        const updatedFixtures = ['water-jugs']
        if (revision < 4) updatedFixtures.push('storage-nook', 'filing-cabinet', 'records-cabinet', 'w3', 'w5', 'w6', 'w9', 'w10', 'w11')
        if (revision < 2) updatedFixtures.push('e1', 'plant-0', 'plant-1', 'w3', 'w5', 'w6', 'w9', 'w10', 'w11',
          'storage-nook', 'partition-0', 'partition-1')
        for (const id of new Set(updatedFixtures)) {
          if (!changes[id]) continue
          const { color, height, style } = changes[id]
          changes[id] = { color, height, style }
        }
        saved = cleanDesign({ ...saved, changes })
      }
      const result = prepareLayout(saved)
      if (!result.error) return result
      // A previously saved arrangement may exceed the compact office footprint.
      const cubicleIds = new Set(initialLayout.workstations.filter(desk => desk.opening).map(desk => desk.id))
      const resetCubicles = Object.fromEntries(Object.entries(saved.changes).map(([id, change]) =>
        [id, cubicleIds.has(id) ? { color: change.color } : change]))
      const aligned = prepareLayout({ ...saved, changes: resetCubicles })
      if (!aligned.error) return { ...aligned, notice: 'Saved cubicle positions were reset to fit the compact office.' }
      const colors = Object.fromEntries(Object.entries(saved.changes).map(([id, change]) => [id, { color: change.color }]))
      const refreshed = prepareLayout({ ...originalDesign, theme: saved.theme, colors: saved.colors, changes: colors })
      if (!refreshed.error) return { ...refreshed, notice: 'The saved furniture layout did not fit. The updated layout uses your saved colors.' }
    }
  } catch { /* A missing or unreadable layout falls back to the original office. */ }
  return { design: originalDesign, layout: initialLayout, navigation: defaultNavigation }
}
