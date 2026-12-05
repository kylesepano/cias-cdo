import { obstacles, office } from '../data/layout.js'

export function createNavigation({ obstacles, office }) {
  const step = .3
  const minX = -office.width / 2 + .35
  const minZ = office.back - 1.6
  const columns = Math.ceil((office.width - .5) / step)
  const rows = Math.ceil((office.depth + 1.38) / step)
  const clearance = .22
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const point = cell => [minX + cell % columns * step, minZ + Math.floor(cell / columns) * step]

  const rect = (left, right, top, bottom) => ({ left, right, top, bottom })
  const portalLeft = office.entrance - office.doorWidth / 2 + clearance
  const portalRight = office.entrance + office.doorWidth / 2 - clearance
  const blocked = [
    ...obstacles.map(({ x, z, width, depth }) =>
      rect(x - width / 2 - clearance, x + width / 2 + clearance, z - depth / 2 - clearance, z + depth / 2 + clearance)),
    rect(-office.width, portalLeft, -office.depth, office.back),
    rect(portalRight, office.width, -office.depth, office.back),
  ]

  function insideFloor([x, z]) {
    return Math.abs(x) <= office.width / 2 - clearance && z >= minZ - .02 && z <= office.depth / 2 - clearance
  }

  function isWalkable(position) {
    const [x, z] = position
    return insideFloor(position) && !blocked.some(box => x >= box.left && x <= box.right && z >= box.top && z <= box.bottom)
  }

  function intersects([x, z], dx, dz, box) {
    if (!dx && (x < box.left || x > box.right)) return false
    if (!dz && (z < box.top || z > box.bottom)) return false
    const tx1 = dx ? (box.left - x) / dx : -Infinity
    const tx2 = dx ? (box.right - x) / dx : Infinity
    const tz1 = dz ? (box.top - z) / dz : -Infinity
    const tz2 = dz ? (box.bottom - z) / dz : Infinity
    return Math.max(0, Math.min(tx1, tx2), Math.min(tz1, tz2)) <= Math.min(1, Math.max(tx1, tx2), Math.max(tz1, tz2))
  }

  function clearSegment(from, to) {
    if (!insideFloor(from) || !insideFloor(to)) return false
    const dx = to[0] - from[0]
    const dz = to[1] - from[1]
    return !blocked.some(box => intersects(from, dx, dz, box))
  }

  const neighbors = Array.from({ length: columns * rows }, (_, cell) => {
    const from = point(cell)
    if (!isWalkable(from)) return []
    const links = []
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cell % columns + dx
        const z = Math.floor(cell / columns) + dz
        if ((!dx && !dz) || x < 0 || x >= columns || z < 0 || z >= rows) continue
        const next = z * columns + x
        if (clearSegment(from, point(next))) links.push([next, Math.hypot(dx, dz)])
      }
    }
    return links
  })

  function nearest(position) {
    const cx = Math.round((position[0] - minX) / step)
    const cz = Math.round((position[1] - minZ) / step)
    let closest = -1
    let best = Infinity
    for (let z = Math.max(0, cz - 3); z <= Math.min(rows - 1, cz + 3); z++) {
      for (let x = Math.max(0, cx - 3); x <= Math.min(columns - 1, cx + 3); x++) {
        const cell = z * columns + x
        const candidate = point(cell)
        const length = distance(position, candidate)
        if (neighbors[cell].length && length < best && clearSegment(position, candidate)) {
          closest = cell
          best = length
        }
      }
    }
    return closest
  }

  const cache = new Map()

  function findPath(from, to) {
    const key = [...from, ...to].join(',')
    if (cache.has(key)) return cache.get(key)
    if (clearSegment(from, to)) return [to]
    const start = nearest(from)
    const end = nearest(to)
    if (start < 0 || end < 0) return null

    const open = new Set([start])
    const parents = new Map()
    const lengths = new Map([[start, 0]])
    const endPoint = point(end)
    const scores = new Map([[start, distance(point(start), endPoint) / step]])

    while (open.size) {
      let current = -1
      for (const candidate of open) {
        if (current === -1 || scores.get(candidate) < scores.get(current)) current = candidate
      }
      if (current === end) {
        const points = [to]
        for (let cell = end; cell !== undefined; cell = parents.get(cell)) points.push(point(cell))
        points.reverse()
        const path = []
        let previous = from
        for (let index = 0; index < points.length;) {
          let farthest = index
          while (farthest + 1 < points.length && clearSegment(previous, points[farthest + 1])) farthest++
          previous = points[farthest]
          path.push(previous)
          index = farthest + 1
        }
        cache.set(key, path)
        return path
      }
      open.delete(current)
      for (const [neighbor, cost] of neighbors[current]) {
        const length = lengths.get(current) + cost
        if (length >= (lengths.get(neighbor) ?? Infinity)) continue
        lengths.set(neighbor, length)
        parents.set(neighbor, current)
        scores.set(neighbor, length + distance(point(neighbor), endPoint) / step)
        open.add(neighbor)
      }
    }
    return null
  }
  return { clearSegment, findPath, isWalkable }
}

export const defaultNavigation = createNavigation({ obstacles, office })
export const { clearSegment, findPath, isWalkable } = defaultNavigation
