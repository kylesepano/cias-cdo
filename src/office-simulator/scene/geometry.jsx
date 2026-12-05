import { BoxGeometry, CylinderGeometry, MeshStandardMaterial, SphereGeometry } from 'three'

const box = new BoxGeometry()
const sphere = new SphereGeometry(1, 8, 6)
const cylinder = new CylinderGeometry(.5, .5, 1, 10)
const cone = new CylinderGeometry(.39, .5, 1, 8)
const materials = new Map()

function material(color) {
  if (!materials.has(color)) materials.set(color, new MeshStandardMaterial({ color, roughness: .78 }))
  return materials.get(color)
}

export function Block({ at = [0, 0, 0], size, color, shadow = true, ...props }) {
  return <mesh position={at} scale={size} geometry={box} material={material(color)} castShadow={shadow} receiveShadow {...props} />
}

export function Round({ at = [0, 0, 0], size, color, shape = 'cylinder', shadow = true, ...props }) {
  return <mesh position={at} scale={size} geometry={{ cylinder, sphere, cone }[shape]} material={material(color)} castShadow={shadow} receiveShadow {...props} />
}

export function objectEvents(select, id, title, detail) {
  return {
    userData: { officeItem: id },
    onClick(event) {
      event.stopPropagation()
      select({ id, title, detail })
    },
  }
}
