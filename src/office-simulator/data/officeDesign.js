import {
  breakSpots, builtInFurniture, chatSpots, entry, exteriorWalls, obstacles, office, plants, printSpot, walls, workstations, zones,
} from './layout.js'

export const themes = {
  sage: { name: 'Sage & oak', scene: '#e4ede4', floor: '#d8e2ce', wall: '#8ca598', wood: '#dba773', fabric: '#8ba69c', door: '#497269' },
  coastal: { name: 'Coastal blue', scene: '#e3edf4', floor: '#cadce7', wall: '#7b9bb2', wood: '#dfbf95', fabric: '#89aabc', door: '#4f7089' },
  studio: { name: 'Clay & walnut', scene: '#f1e9e1', floor: '#e5d6c3', wall: '#ad8e80', wood: '#ad7554', fabric: '#c39485', door: '#875948' },
  slate: { name: 'Slate & ash', scene: '#e7e9ef', floor: '#d8d9e3', wall: '#8d91a5', wood: '#b8a490', fabric: '#8c94b0', door: '#585d78' },
}

export const additions = {
  plant: { name: 'Potted plant', width: .63, depth: .63 },
  rug: { name: 'Area rug', width: 2.25, depth: 1.35 },
  table: { name: 'Side table', width: 1.25, depth: .72 },
  'rectangular-table': { name: 'Rectangular table', width: 1.85, depth: 1, height: .9 },
  'round-table': { name: 'Round table', width: 1.25, depth: 1.25, height: .9 },
  chair: { name: 'Chair', width: .64, depth: .68 },
  oven: { name: 'Oven', width: .85, depth: .68 },
  'small-fridge': { name: 'Small fridge', width: .64, depth: .66, height: .92 },
  tv: { name: 'TV', width: 1.3, depth: .42, height: 1.55 },
  shredder: { name: 'Paper shredder', width: .48, depth: .38, height: .65 },
  purifier: { name: 'Small air purifier', width: .38, depth: .38, height: .57 },
  'small-printer': { name: 'Small printer', width: .72, depth: .64 },
  cabinet: { name: 'Storage cabinet', width: 1.48, depth: .66 },
  dispenser: { name: 'Water dispenser', width: .68, depth: .64 },
  wall: { name: 'Partition', width: 2.8, depth: .16 },
}
export const officeLayoutKey = 'office-simulator.layout.v1'
export const officeDefaultLayoutKey = 'office-simulator.default-layout.v1'
export const originalDesign = { revision: 4, theme: 'sage', colors: {}, changes: {}, added: [] }
export const itemSizing = { min: .6, max: 1.8 }
export const itemScale = (item = {}) => [item.sizeX ?? 1, item.sizeY ?? 1, item.sizeZ ?? 1]

export const itemLimits = { x: office.width / 2 - .2, z: office.depth / 2 - .2, entrance: office.width / 2 - 3 }
const structure = walls.slice(3).map((wall, i) => ({
  ...wall, id: 'partition-' + i, name: 'Executive partition ' + (i + 1),
  type: 'wall', angle: wall.depth > wall.width ? 90 : 0, width: Math.max(wall.width, wall.depth),
  depth: Math.min(wall.width, wall.depth), style: 'glass', gap: 0, height: 1.43,
}))
const existing = [
  ...workstations.map(item => ({ ...item, type: 'desk', angle: item.rotation * 180 / Math.PI })),
  { ...zones.printer, id: 'printer', name: 'Printer station', type: 'service', angle: 0 },
  ...builtInFurniture.map(item => ({ ...item, angle: 0 })),
  ...plants.map(([x, z], i) => ({ id: 'plant-' + i, type: 'plant', name: 'Potted plant ' + (i + 1), x, z, width: .63, depth: .63, angle: 0, variant: i % 2, scale: i % 3 === 0 ? 1.18 : .92 })),
  ...structure,
  { id: 'entry', type: 'entrance', name: 'Main entrance', x: office.entrance, z: office.back, width: office.doorWidth, depth: .22, height: 2.6, angle: 0, style: 'glass' },
]
const existingById = new Map(existing.map(item => [item.id, item]))

export function makeAddition(id, type, x, z) {
  const item = additions[type]
  return { ...item, name: item.name + ' ' + id.slice(7), id, type, x, z, angle: 0, height: item.height ?? (type === 'table' ? .62 : 1.25),
    gap: 0, style: 'glass', scale: 1, variant: 1 }
}

export function designItems(design) {
  return [...existing, ...design.added].flatMap(item => {
    const updated = { ...item, ...design.changes[item.id] }
    return updated.hidden ? [] : [updated]
  })
}

export function cleanDesign(value) {
  if (!value || typeof value !== 'object') return originalDesign
  const theme = Object.hasOwn(themes, value.theme) ? value.theme : 'sage'
  const color = value => typeof value === 'string' && /^#[a-f\d]{6}$/i.test(value)
  const colors = Object.fromEntries(['floor', 'wall', 'wood', 'fabric', 'door'].flatMap(key =>
    color(value.colors?.[key]) ? [[key, value.colors[key]]] : []))
  const seen = new Set(existingById.keys())
  const added = []
  for (const item of Array.isArray(value.added) ? value.added.slice(0, 40) : []) {
    if (!item || typeof item.id !== 'string' || !/^custom-\d+$/.test(item.id) || seen.has(item.id) || !Object.hasOwn(additions, item.type)) continue
    seen.add(item.id)
    added.push(makeAddition(item.id, item.type, 0, 0))
  }
  const changes = {}
  for (const item of [...existing, ...added]) {
    const patch = value.changes?.[item.id]
    if (!patch || typeof patch !== 'object') continue
    const next = {}
    const number = (key, min, max) => {
      if (typeof patch[key] === 'number' && Number.isFinite(patch[key])) next[key] = Math.max(min, Math.min(max, patch[key]))
    }
    const xLimit = item.type === 'entrance' ? itemLimits.entrance : itemLimits.x
    number('x', -xLimit, xLimit)
    if (item.type !== 'entrance') {
      number('z', -itemLimits.z, itemLimits.z)
      if (Number.isFinite(patch.angle)) next.angle = Math.round(patch.angle / 90) % 4 * 90
    }
    if (item.type === 'wall' || item.type === 'entrance') {
      number('width', item.type === 'entrance' ? 1.4 : .65, item.type === 'entrance' ? 4 : 16)
      number('height', item.type === 'entrance' ? 1.55 : .65, item.type === 'entrance' ? 3.6 : 2.6)
      number('depth', .08, .45)
      if (item.type === 'wall') {
        number('gap', 0, Math.max(0, (next.width ?? item.width) - .45))
        if (next.gap > 0 && next.gap < 1.15) next.gap = 1.15 <= (next.width ?? item.width) - .45 ? 1.15 : 0
      }
      if (['glass', 'solid'].includes(patch.style)) next.style = patch.style
    } else for (const axis of ['sizeX', 'sizeY', 'sizeZ']) number(axis, itemSizing.min, itemSizing.max)
    if (Object.hasOwn(additions, item.type) && patch.hidden === true) next.hidden = true
    if (color(patch.color)) next.color = patch.color
    if (Object.keys(next).length) changes[item.id] = next
  }
  return { revision: originalDesign.revision, theme, colors, changes, added }
}

const rotation = angle => angle * Math.PI / 180
function worldPoint(x, z, angle, localX, localZ) {
  const sin = Math.round(Math.sin(rotation(angle)))
  const cos = Math.round(Math.cos(rotation(angle)))
  return [x + localX * cos + localZ * sin, z - localX * sin + localZ * cos]
}

function basisAngle(origin) {
  return (origin.rotation ?? 0) * 180 / Math.PI
}

function transformPoint(point, origin, item, angle = item.angle) {
  const basis = basisAngle(origin)
  const [width, , depth] = itemScale(item)
  const [x, z] = worldPoint(0, 0, -basis, point[0] - origin.x, point[1] - origin.z)
  return worldPoint(item.x, item.z, basis + angle, x * width, z * depth)
}

function transformFootprint(part, origin, item, angle = item.angle) {
  const [x, z] = transformPoint([part.x, part.z], origin, item, angle)
  const turn = Math.abs(angle / 90) % 2
  const localTurn = Math.abs(basisAngle(origin) / 90) % 2
  const [sx, , sz] = itemScale(item)
  const width = part.width * (localTurn ? sz : sx)
  const depth = part.depth * (localTurn ? sx : sz)
  return { x, z, width: turn ? depth : width, depth: turn ? width : depth }
}

function transformSeat(seat, origin, item, angle = item.angle) {
  const position = transformPoint(seat.position, origin, item, angle)
  let approach
  if (seat.approach) {
    approach = transformPoint(seat.approach, origin, item, angle)
    const dx = approach[0] - position[0]
    const dz = approach[1] - position[1]
    const distance = Math.hypot(dx, dz)
    const chairDepth = item.chairScale?.[2] ?? 1
    const clearance = .34 * chairDepth + .25
    if (distance < clearance) approach = [position[0] + dx / distance * clearance, position[1] + dz / distance * clearance]
  }
  return {
    position,
    ...(approach && { approach }),
    rotation: seat.rotation + rotation(angle),
  }
}

function wallPieces(wall) {
  const gap = wall.gap ?? 0
  if (!gap) return [transformFootprint({ ...wall, x: 0, z: 0 }, { x: 0, z: 0 }, wall)]
  const length = (wall.width - gap) / 2
  return [-1, 1].map(side => transformFootprint(
    { x: side * (gap + length) / 2, z: 0, width: length, depth: wall.depth }, { x: 0, z: 0 }, wall))
}

function seatFootprint(seat, width = .64, depth = .68) {
  const [x, z] = seat.position
  const sideways = Math.abs(Math.round(Math.sin(seat.rotation))) === 1
  return { x, z, width: sideways ? depth : width, depth: sideways ? width : depth }
}

export const baseLayout = { entry, office, workstations, printSpot, waterSpots: [], ovenSpots: [], chatSpots, breakSpots, obstacles }

export function buildLayout(design) {
  const items = designItems(design)
  const palette = { ...themes[design.theme], ...design.colors }
  const byId = new Map(items.map(item => [item.id, item]))
  const door = byId.get('entry')
  const desktops = workstations.map(original => {
    const item = byId.get(original.id)
    const angle = item.angle - original.rotation * 180 / Math.PI
    const [sx, , sz] = itemScale(item)
    const limitChair = value => Math.max(.75, Math.min(1.2, value))
    const chairScale = [limitChair(sx), 1, limitChair(sz)]
    return { ...item, chairScale, rotation: rotation(item.angle), seat: transformSeat(original.seat, original, { ...item, chairScale }, angle),
      footprints: original.footprints.map(part => transformFootprint(part, original, item, angle)) }
  })
  const perimeter = exteriorWalls(door.x, door.width)
  const solids = items.flatMap(item => {
    if (item.type === 'entrance' || item.type === 'rug') return []
    let parts
    if (item.type === 'wall') parts = wallPieces(item)
    else if (item.type === 'desk') {
      const desk = desktops.find(desk => desk.id === item.id)
      parts = [...desk.footprints, seatFootprint(desk.seat, .64 * desk.chairScale[0], .68 * desk.chairScale[2])]
    } else parts = [transformFootprint(item, item, item)]
    return [{ item, parts }]
  })
  return {
    items, byId, palette, door, exteriorWalls: perimeter, solids,
    decorationBounds: items.filter(item => item.type === 'rug')
      .map(item => ({ item, parts: [transformFootprint(item, item, item)] })),
    office: { ...office, entrance: door.x, doorWidth: door.width },
    entry: [door.x, entry[1]],
    workstations: desktops,
    printSpot: transformSeat(printSpot, zones.printer, byId.get('printer')),
    waterSpots: [], ovenSpots: [], chatSpots, breakSpots,
    obstacles: [...perimeter, ...solids.flatMap(group => group.parts)],
  }
}
