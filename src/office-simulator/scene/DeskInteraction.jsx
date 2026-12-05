import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, Plane, Raycaster, Vector2, Vector3 } from 'three'

function deskBox(desk) {
  const minX = Math.min(...desk.footprints.map(part => part.x - part.width / 2))
  const maxX = Math.max(...desk.footprints.map(part => part.x + part.width / 2))
  const minZ = Math.min(...desk.footprints.map(part => part.z - part.depth / 2))
  const maxZ = Math.max(...desk.footprints.map(part => part.z + part.depth / 2))
  return { id: desk.id, bounds: new Box3(new Vector3(minX, 0, minZ), new Vector3(maxX, 1.38, maxZ)) }
}

const ground = new Plane(new Vector3(0, 1, 0), 0)

export function DeskInteraction({ simulation, picker, dropNodes, workstations, environment, editableItems }) {
  const { camera, gl } = useThree()
  const projection = useMemo(() => new Vector3(), [])
  const deskBoxes = useMemo(() => workstations.map(deskBox), [workstations])
  useEffect(() => {
    const raycaster = new Raycaster()
    const screen = new Vector2()
    const hit = new Vector3()
    const bounds = new Box3()
    const rayAt = (x, y) => {
      const area = gl.domElement.getBoundingClientRect()
      camera.updateMatrixWorld()
      screen.set((x - area.left) / area.width * 2 - 1, 1 - (y - area.top) / area.height * 2)
      raycaster.setFromCamera(screen, camera)
      return raycaster.ray
    }
    picker.current = {
      itemAt(x, y) {
        if (!editableItems || !environment.current) return
        rayAt(x, y)
        environment.current.updateWorldMatrix(true, true)
        for (const intersection of raycaster.intersectObject(environment.current, true)) {
          let object = intersection.object
          while (object && object !== environment.current) {
            const id = object.userData.officeItem?.replace(/-chair$/, '')
            if (id && editableItems.has(id)) return id
            object = object.parent
          }
        }
      },
      floorAt(x, y) {
        const point = rayAt(x, y).intersectPlane(ground, hit)
        return point && [point.x, point.z]
      },
      personAt(x, y) {
        const ray = rayAt(x, y)
        let closest
        let distance = Infinity
        for (const person of simulation.people) {
          if (!person.visible) continue
          bounds.min.set(person.x - .36, .3, person.z - .36)
          bounds.max.set(person.x + .36, 1.94 - .29 * person.seatMix, person.z + .36)
          if (!ray.intersectBox(bounds, hit)) continue
          const depth = hit.distanceToSquared(ray.origin)
          if (depth < distance) {
            distance = depth
            closest = person.id
          }
        }
        return closest
      },
      deskAt(x, y) {
        const ray = rayAt(x, y)
        let closest
        let distance = Infinity
        for (const { bounds, id } of deskBoxes) {
          if (!ray.intersectBox(bounds, hit)) continue
          const depth = hit.distanceToSquared(ray.origin)
          if (depth < distance) {
            distance = depth
            closest = id
          }
        }
        return closest
      },
    }
    return () => { picker.current = null }
  }, [camera, deskBoxes, editableItems, environment, gl, picker, simulation])

  useFrame(({ size }) => {
    for (const desk of workstations) {
      const node = dropNodes.current[desk.id]
      if (!node) continue
      projection.set(desk.x, 1.05, desk.z).project(camera)
      const visible = Math.abs(projection.x) < 1 && Math.abs(projection.y) < 1 && Math.abs(projection.z) < 1
      node.style.visibility = visible ? 'visible' : 'hidden'
      if (visible) node.style.transform = 'translate(' +
        Math.round((projection.x + 1) * size.width / 2) + 'px, ' +
        Math.round((1 - projection.y) * size.height / 2) + 'px) translate(-50%, -50%)'
    }
  })
  return null
}

export function DropTargets({ desks, dropNodes }) {
  return <div className="drop-layer" aria-hidden="true">
    {desks.map(desk => <span key={desk.id} ref={node => { dropNodes.current[desk.id] = node }}
      className="drop-desk" data-drop-desk={desk.id}>{desk.name}</span>)}
  </div>
}
