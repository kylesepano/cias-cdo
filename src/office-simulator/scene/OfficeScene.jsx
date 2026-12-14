import { memo, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { Vector3 } from 'three'
import { office } from '../data/layout.js'
import { Character } from './Character.jsx'
import { Environment } from './Environment.jsx'
import { CharacterLabels, LabelProjector } from './CharacterLabels.jsx'
import { DeskInteraction, DropTargets } from './DeskInteraction.jsx'
import { Chair } from './Furniture.jsx'

const eye = new Vector3(26, 26, 26)
const center = new Vector3(0, 0, -.55)
const target = center.toArray()
const cameraConfig = { position: eye.toArray(), near: .1, far: 150 }
const floorSpan = office.width + office.depth
const homeZoom = ({ width, height }) => Math.min(width / (floorSpan / Math.SQRT2 + 3.8), height / (floorSpan / Math.sqrt(6) + 6.8))

const StaticEnvironment = memo(Environment)

function Driver({ simulation, running, speed, refresh }) {
  const next = useRef(0)
  useFrame((_, dt) => {
    if (!running) return
    const wasLocked = simulation.entranceLocked
    simulation.update(dt, speed)
    next.current += dt
    if (next.current >= .18 || wasLocked !== simulation.entranceLocked) {
      next.current = 0
      refresh()
    }
  }, -2)
  return null
}

function ViewControls({ follow, simulation, command }) {
  const controls = useRef()
  const lastCommand = useRef(null)
  const previousFit = useRef(null)
  const camera = useThree(state => state.camera)
  const size = useThree(state => state.size)
  const offset = useMemo(() => new Vector3(), [])
  const destination = useMemo(() => new Vector3(), [])
  useEffect(() => {
    const fit = homeZoom(size)
    if (fit <= 0) return
    const previous = previousFit.current
    camera.zoom = previous?.camera === camera ? Math.max(7, Math.min(76, camera.zoom * fit / previous.zoom)) : fit
    previousFit.current = { camera, zoom: fit }
    camera.updateProjectionMatrix()
  }, [camera, size])
  useEffect(() => {
    if (!command || command === lastCommand.current) return
    lastCommand.current = command
    const orbit = controls.current
    // Finish any inertial drag before applying a precise button or keyboard move.
    orbit.enableDamping = false
    orbit.update()
    orbit.enableDamping = true
    switch (command.type) {
      case 'reset':
        orbit.target.copy(center)
        camera.position.copy(eye)
        camera.zoom = homeZoom(size)
        camera.updateProjectionMatrix()
        break
      case 'center':
        offset.subVectors(center, orbit.target)
        camera.position.add(offset)
        orbit.target.copy(center)
        break
      case 'locate':
        destination.fromArray(command.position)
        camera.position.add(offset.subVectors(destination, orbit.target))
        orbit.target.copy(destination)
        break
      case 'pan': {
        const step = Math.min(72, size.height * .13) / camera.zoom
        camera.updateMatrixWorld()
        offset.set(command.x * step, command.y * step, 0).applyQuaternion(camera.quaternion)
        orbit.target.add(offset)
        camera.position.add(offset)
        break
      }
      case 'in':
      case 'out':
        camera.zoom = Math.max(7, Math.min(76, camera.zoom * (command.type === 'in' ? 1.24 : .805)))
        camera.updateProjectionMatrix()
        break
    }
    orbit.update()
  }, [camera, command, destination, offset, size])
  useFrame((_, dt) => {
    if (!follow || !controls.current) return
    const person = simulation.people.find(item => item.id === follow)
    if (!person?.visible) return
    const orbit = controls.current
    destination.set(person.x, .22, person.z)
    offset.copy(orbit.target).lerp(destination, 1 - Math.exp(-dt * 3.8)).sub(orbit.target)
    orbit.target.add(offset)
    camera.position.add(offset)
  })
  return <OrbitControls ref={controls} target={target} makeDefault enableDamping enablePan screenSpacePanning
    minZoom={7} maxZoom={76} minPolarAngle={.39} maxPolarAngle={1.35} zoomSpeed={.82} rotateSpeed={.64} />
}

export function OfficeScene({ simulation, people, running, speed, refresh, names, indicators, selection,
  selectPerson, selectObject, follow, command, picker, startDrag, dropDesks, layout, editing, activeItem, lightsOff, entranceLocked, darkMode, lowGraphics, locatedDesk }) {
  const nodes = useRef({})
  const dropNodes = useRef({})
  const environment = useRef(null)
  const meetingChairs = simulation.meeting?.chairs ?? []
  const borrowed = meetingChairs.filter(chair => chair.borrowed && chair.location !== 'stack')
  const stackedChairs = Math.min(6, simulation.layout.workstations.length - borrowed.length)
  return <>
    <Canvas orthographic camera={cameraConfig} shadows={lowGraphics ? false : { type: 2 }} dpr={lowGraphics ? 0.75 : [1, 1.5]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      fallback={<div className="canvas-fallback">WebGL is required to render the office.</div>}>
      <color attach="background" args={[darkMode ? '#23322b' : layout.palette.scene]} />
      <ambientLight intensity={lightsOff ? 0 : darkMode ? .87 : 1.17} />
      <hemisphereLight color={lightsOff ? '#c8d9f5' : '#f6fff0'} groundColor="#8fa99d" intensity={lightsOff ? .4 : darkMode ? 1.22 : 1.5} />
      <directionalLight position={[-9, 23, 11]} intensity={lightsOff ? 0 : darkMode ? 1.85 : 2.27} color="#fff1d4" castShadow={!lightsOff && !lowGraphics}
        shadow-mapSize={[2048, 2048]} shadow-camera-left={-22} shadow-camera-right={22}
        shadow-camera-top={18} shadow-camera-bottom={-18} shadow-camera-far={60}
        shadow-bias={-.00022} shadow-normalBias={.032} />
      <mesh position={[0, -.92, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[300, 300]} />
        <shadowMaterial opacity={.18} />
      </mesh>
      <group ref={environment}><StaticEnvironment select={selectObject} {...{ layout, activeItem, entranceLocked, stackedChairs }} /></group>
      {locatedDesk && !editing && <mesh position={[locatedDesk.x, .015, locatedDesk.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[.65, .78, 32]} /><meshBasicMaterial color="#66e9a4" depthTest={false} />
      </mesh>}
      {borrowed.filter(chair => chair.location === 'floor').map(chair =>
        <Chair key={chair.id} at={[chair.position[0], 0, chair.position[1]]} rotation={chair.rotation + Math.PI} />)}
      <Driver {...{ simulation, running, speed, refresh }} />
      <ViewControls {...{ follow, simulation, command }} />
      {!editing && people.map((config, index) => <Character key={config.id}
        person={simulation.people[index]} {...{ config, simulation }}
        selected={selection?.kind === 'person' && selection.id === config.id} select={selectPerson} />)}
      <LabelProjector {...{ nodes, simulation, selection }} />
      <DeskInteraction {...{ simulation, picker, dropNodes, environment }} workstations={layout.workstations}
        editableItems={editing ? layout.byId : null} />
    </Canvas>
    {!editing && (names || indicators) && <CharacterLabels {...{ nodes, people, simulation, names, indicators, selection, selectPerson, startDrag }} />}
    {dropDesks && <DropTargets desks={dropDesks} dropNodes={dropNodes} />}
  </>
}

