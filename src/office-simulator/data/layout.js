export const office = { width: 24, depth: 11.1, back: -5.55, entrance: -1.9, doorWidth: 1.9, divider: -7.3 }
export const entry = [office.entrance, office.back - 1.25]

const executiveDesks = [
  ['e1', 'Executive desk', -10.06, office.back + .12 + 1.43 / 2, 3.65, 1.43, 0, -1.48],
  ['e2', 'Executive office · second desk', -10.86, 4.88, 2.2, 1.2, Math.PI],
].map(([id, name, x, z, width, depth, rotation, seatOffset = 0]) => {
  const dx = Math.round(Math.sin(rotation))
  const dz = Math.round(Math.cos(rotation))
  const at = offset => [x + seatOffset * dz + dx * (depth / 2 + offset), z - seatOffset * dx + dz * (depth / 2 + offset)]
  return { id, name, x, z, width, depth, rotation, seatOffset,
    footprints: [{ x, z, width: dx ? depth : width, depth: dx ? width : depth }],
    seat: { position: at(.38), approach: at(1.16), rotation: rotation + Math.PI },
  }
})

const openingDirections = {
  west: { rotation: -Math.PI / 2, direction: [-1, 0] },
  east: { rotation: Math.PI / 2, direction: [1, 0] },
  south: { rotation: 0, direction: [0, 1] },
}

export const cubicleShape = {
  back: { x: 0, z: -1.06, width: 2.9, depth: .98 },
  sides: [-1, 1].map(side => ({ x: side * 1.235, z: .49, width: .43, depth: 2.12 })),
  seatZ: -.23,
  approachZ: .61,
}

const cubicleWidth = cubicleShape.back.width
const cubicleDepth = cubicleShape.back.depth + cubicleShape.sides[0].depth
const frontRow = office.depth / 2 - .07 - cubicleWidth / 2
const innerRow = frontRow - cubicleWidth
const rearRow = office.back + .12 + cubicleDepth / 2
const leftBank = -4.6
const centerBank = 2.65
const centerEastDepthScale = .70
const centerEast = centerBank + cubicleDepth / 2 * (1 + centerEastDepthScale)
const rightBank = 8.98
const rightWall = office.width / 2 - .12
const rearRight = rightWall - cubicleWidth / 2
const utilityX = 11.22
const cubicleLayout = [
  [leftBank, innerRow, 'west'],
  [leftBank + cubicleDepth, innerRow, 'east'],
  [centerBank, frontRow, 'west'],
  [leftBank + cubicleDepth, frontRow, 'east'],
  [centerBank, innerRow, 'west'],
  [centerEast, innerRow, 'east', centerEastDepthScale],
  [leftBank, frontRow, 'west'],
  [rearRight - cubicleWidth, rearRow, 'south'],
  [centerEast, frontRow, 'east', centerEastDepthScale],
  [rightBank, innerRow, 'west'],
  [rightBank, frontRow, 'west'],
  [rearRight, rearRow, 'south'],
]

const cubicles = cubicleLayout.map(([x, z, opening, modelDepthScale = 1], index) => {
  const { rotation, direction: [dx, dz] } = openingDirections[opening]
  // Cubicle furniture uses local +Z for the opening. The footprint uses the same rotation.
  const toWorld = (localX, localZ) => [x + localX * dz + localZ * modelDepthScale * dx, z - localX * dx + localZ * modelDepthScale * dz]
  const footprints = [cubicleShape.back, ...cubicleShape.sides].map(part => {
    const [partX, partZ] = toWorld(part.x, part.z)
    const depth = part.depth * modelDepthScale
    return { x: partX, z: partZ, width: dx ? depth : part.width, depth: dx ? part.width : depth }
  })
  return {
    id: 'w' + (index + 1),
    name: 'Cubicle ' + String(index + 1).padStart(2, '0'),
    x, z, opening, rotation, footprints, modelDepthScale,
    width: cubicleWidth, depth: cubicleDepth * modelDepthScale,
    seat: {
      position: toWorld(0, cubicleShape.seatZ),
      approach: toWorld(0, cubicleShape.approachZ),
      rotation: rotation + Math.PI,
    },
  }
})

export const workstations = [...executiveDesks, ...cubicles]

export const zones = {
  printer: { x: 4.78, z: -4.45, width: 1.48, depth: 1.7 },
}

export const builtInFurniture = [
  { id: 'executive-table', type: 'table', name: 'Large executive table', x: -10.82, z: .58, width: 1.65, depth: 2, height: .89 },
  { id: 'filing-cabinet', type: 'cabinet', name: 'Filing cabinet', x: -5.89, z: -5.03, width: 1.88, depth: .64 },
  { id: 'forms-cabinet', type: 'cabinet', name: 'Forms cabinet', x: -3.97, z: -5.03, width: 1.88, depth: .64 },
  { id: 'records-cabinet', type: 'cabinet', name: 'Records cabinet', x: .6, z: -5.03, width: 2.38, depth: .64 },
  { id: 'storage-nook', type: 'storage', name: 'Stacked chairs', x: utilityX, z: frontRow - 1.02, width: .70, depth: .70 },
  { id: 'storage-mop', type: 'mop', name: 'Mop', x: utilityX + .53, z: frontRow - .88, width: .18, depth: .16 },
  ...[-.31, .15, .61, 1.07].map((offset, i) => ({
    id: 'paper-box-' + (i + 1), type: 'paper-box', name: 'Bond paper box ' + (i + 1),
    x: utilityX, z: frontRow + offset, width: .58, depth: .35,
  })),
  ...[-.94, -.49, -.04, .41, .86].map((offset, i) => ({
    id: i === 0 ? 'water-jugs' : 'water-jug-' + (i + 1), type: 'water-storage', name: 'Water gallon ' + (i + 1),
    x: utilityX + (i % 2 ? .10 : -.10), z: innerRow + offset, width: .29, depth: .29,
  })),
]

export const plants = [[-11.48, -1.35], [2.02, -5.13]]

export const printSpot = { position: [3.65, -4.45], rotation: Math.PI / 2 }
export const breakSpots = [
  [-5.75, -.93], [-4.67, -.93], [-3.59, -.93], [-2.4, -.93], [-1.28, -.93], [-.18, -.93],
  [-2.52, -2.28], [-1.37, -2.28], [-.25, -2.28],
  [5.18, -2.59], [6.08, -2.04], [7.14, -1.82], [8.12, -1.88], [9.17, -1.88],
].map(position => ({ position, rotation: Math.PI / 2 }))
export const chatSpots = [
  { position: [4.06, -2.28], rotation: Math.PI / 2 },
  { position: [5.21, -2.28], rotation: -Math.PI / 2 },
]

export function exteriorWalls(entrance, doorWidth) {
  const half = office.width / 2
  const left = entrance - doorWidth / 2
  const right = entrance + doorWidth / 2
  return [
    { x: (left - half) / 2, z: office.back, width: left + half, depth: .22 },
    { x: (right + half) / 2, z: office.back, width: half - right, depth: .22 },
    { x: -half, z: 0, width: .22, depth: office.depth },
  ]
}

const executiveDoor = { start: -4, end: -1.3 }
const dividerBetween = (start, end) => ({
  x: office.divider, z: (start + end) / 2, width: .19, depth: end - start,
})

export const walls = [
  ...exteriorWalls(office.entrance, office.doorWidth),
  dividerBetween(office.back, executiveDoor.start),
  dividerBetween(executiveDoor.end, office.depth / 2),
]

export const obstacles = [
  ...walls,
  ...workstations.flatMap(desk => desk.footprints),
  ...workstations.map(({ seat, rotation }) => ({
    x: seat.position[0], z: seat.position[1],
    width: Math.abs(Math.sin(rotation)) > .5 ? .68 : .64, depth: Math.abs(Math.sin(rotation)) > .5 ? .64 : .68,
  })),
  ...Object.values(zones),
  ...plants.map(([x, z]) => ({ x, z, width: .63, depth: .63 })),
  ...builtInFurniture,
]
