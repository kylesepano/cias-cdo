import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { MeshBasicMaterial, RingGeometry } from 'three'
import { avatars } from '../data/avatars.js'
import { Chair } from './Furniture.jsx'
import { Block, Round } from './geometry.jsx'
import { samplePose } from './poses.js'
import { StaffHead } from './StaffHead.jsx'

const ring = new RingGeometry(.50, .57, 36)
const highlight = new MeshBasicMaterial({ color: '#147e56' })

function Hair({ avatar, color }) {
  if (avatar === 'shaven') return null
  const long = ['bob', 'wave', 'braids'].includes(avatar)
  return <>
    <Round at={[0, .151, -.025]} size={[.235, avatar === 'fade' ? .09 : .13, .23]} color={color} shape="sphere" />
    <Round at={[0, .046, -.119]} size={[.22, long ? .235 : .158, .135]} color={color} shape="sphere" />
    {long && [-1, 1].map(i => <Round key={i}
      at={[i * .175, avatar === 'braids' ? -.16 : -.013, -.055]} size={[.084, avatar === 'braids' ? .31 : .223, .146]}
      rotation={[0, 0, i * (avatar === 'wave' ? -.22 : .08)]} color={color} shape="sphere" />)}
    {avatar === 'bun' && <Round at={[0, .228, -.15]} size={[.135, .13, .133]} color={color} shape="sphere" />}
    {avatar === 'ponytail' && <Round at={[0, -.08, -.242]} size={[.102, .31, .13]} rotation={[.34, 0, 0]} color={color} shape="sphere" />}
    {['curls', 'coils'].includes(avatar) && Array.from({ length: 7 }, (_, i) => <Round key={i}
      at={[Math.cos(i * .9) * .175, (avatar === 'coils' ? .23 : .16) + Math.sin(i * 2) * .024, Math.sin(i * .9) * .155]}
      size={[.103, .102, .105]} color={color} shape="sphere" />)}
    {['fringe', 'sidepart', 'wave'].includes(avatar) &&
      <Round at={[-.054, .133, .133]} size={[.19, .082, .089]}
        rotation={[0, 0, avatar === 'fringe' ? .08 : .34]} color={color} shape="sphere" />}
  </>
}

function FaceDetail({ extra, hair }) {
  if (extra === 'glasses') return <>
    {[-1, 1].map(side => <mesh key={side} position={[side * .083, .018, .191]}>
      <ringGeometry args={[.044, .055, 8]} />
      <meshBasicMaterial color="#34434b" side={2} />
    </mesh>)}
    <Block at={[0, .025, .192]} size={[.06, .016, .016]} color="#34434b" shadow={false} />
  </>
  if (extra === 'beard') return <Round at={[0, -.119, .059]} size={[.147, .087, .133]} color={hair} shape="sphere" />
  if (extra === 'earrings') return [-1, 1].map(side => <Round key={side} at={[side * .217, -.067, .036]}
    size={[.029, .036, .023]} color="#f6cc73" shape="sphere" shadow={false} />)
  if (extra === 'freckles') return [-1, 1].flatMap(side => [0, 1, 2].map(i => <Round key={side + ':' + i}
    at={[side * (.09 + i * .023), -.034 - i % 2 * .013, .182 - i * .011]}
    size={[.011, .012, .01]} color="#ad724f" shape="sphere" shadow={false} />))
  return null
}

function ProceduralAvatar({ person, config, simulation }) {
  const hips = useRef()
  const torso = useRef()
  const head = useRef()
  const legs = useRef([])
  const knees = useRef([])
  const arms = useRef([])
  const elbows = useRef([])
  const mug = useRef()
  const waterCup = useRef()
  const lunchBox = useRef()
  const paper = useRef()
  const lastTime = useRef(-1)
  const preset = avatars[config.avatar] ?? avatars.short
  const { skin, hair, face, extra, jewelry } = preset
  const body = config.color
  const trousers = config.avatar === 'short' ? '#475163' : '#3f514e'
  useFrame(() => {
    if (!hips.current || !person.visible) return
    const pose = samplePose(person, simulation.elapsed)
    const delta = simulation.elapsed - lastTime.current
    const weight = delta < 0 || delta > .35 ? 1 : 1 - Math.exp(-23 * delta)
    lastTime.current = simulation.elapsed
    const blend = (value, next) => value + (next - value) * weight
    hips.current.position.y = .89 + pose.lift
    torso.current.rotation.x = blend(torso.current.rotation.x, pose.chest)
    head.current.rotation.y = blend(head.current.rotation.y, pose.look)
    head.current.rotation.x = blend(head.current.rotation.x, pose.nod)
    for (let i = 0; i < 2; i++) {
      legs.current[i].rotation.x = blend(legs.current[i].rotation.x, pose.legs[i].hip)
      knees.current[i].rotation.x = blend(knees.current[i].rotation.x, pose.legs[i].knee)
      arms.current[i].rotation.x = blend(arms.current[i].rotation.x, pose.arms[i].shoulder)
      elbows.current[i].rotation.x = blend(elbows.current[i].rotation.x, pose.arms[i].elbow)
    }
    mug.current.visible = person.lunchSince === null && person.activity === 'coffee'
    waterCup.current.visible = person.lunchSince === null && person.activity === 'water'
    lunchBox.current.visible = person.lunchSince === null && person.activity === 'oven'
    paper.current.visible = person.lunchSince === null && person.activity === 'print'
  })
  return <group ref={hips} position={[0, .89, 0]}>
    <Block at={[0, .027, 0]} size={[.4, .22, .255]} color={trousers} />
    {[-1, 1].map((side, i) => <group ref={node => { legs.current[i] = node }} key={side} position={[side * .112, -.036, 0]}>
      <Block at={[0, -.19, 0]} size={[.18, .39, .197]} color={trousers} />
      <group ref={node => { knees.current[i] = node }} position={[0, -.38, 0]}>
        <Block at={[0, -.177, 0]} size={[.155, .371, .169]} color={trousers} />
        <Block at={[0, -.382, .055]} size={[.177, .14, .275]} color="#323e44" />
        <Block at={[0, -.445, .057]} size={[.177, .027, .275]} color="#9ba5a0" />
      </group>
    </group>)}
    <group ref={torso}>
      <Round at={[0, .285, 0]} shape="cone" size={[.57, .535, .39]} color={body} rotation={[0, Math.PI / 8, Math.PI]} />
      <Block at={[0, .525, .105]} size={[.13, .09, .13]} color="#e8e6d9" />
      <Round at={[0, .563, 0]} size={[.151, .146, .151]} color={skin} />
      {jewelry === 'pearls' && [-2, -1, 0, 1, 2].map(step => <Round key={step}
        at={[step * .035, .532 + .01 * step ** 2, .174]} size={[.014, .014, .014]} color="#fff0d8" shape="sphere" shadow={false} />)}
      <group ref={head} position={[0, .752, 0]}>
        <group scale={[face[0], face[1], 1]}>
          {preset.style ? <StaffHead preset={preset} /> : <>
            <Round size={[.224, .23, .195]} color={skin} shape="sphere" />
            <Hair avatar={config.avatar} color={hair} />
            {[-1, 1].map(side => <group key={side}>
              <Round at={[side * .215, -.014, .002]} size={[.043, .058, .049]} color={skin} shape="sphere" />
              <Round at={[side * .076, .017, .184]} size={[.025, .033, .013]} color="#3d3132" shape="sphere" shadow={false} />
            </group>)}
            <Block at={[0, -.081, .184]} size={[.073, .015, .011]} color="#915c54" shadow={false} />
            <FaceDetail {...{ extra, hair }} />
          </>}
        </group>
      </group>
      {[-1, 1].map((side, i) => <group key={side} ref={node => { arms.current[i] = node }} position={[side * .265, .445, 0]} rotation={[0, 0, side * .095]}>
        <Block at={[0, -.13, 0]} size={[.151, .295, .175]} color={body} />
        <group ref={node => { elbows.current[i] = node }} position={[0, -.265, 0]}>
          <Block at={[0, -.103, 0]} size={[.133, .22, .143]} color={body} />
          <Round at={[0, -.247, .01]} size={[.073, .087, .067]} color={skin} shape="sphere" />
          {i === 1 && <>
            <group ref={mug} visible={false} position={[0, -.265, .105]} rotation={[.9, 0, 0]}>
              <Round size={[.154, .17, .154]} color="#f3d0a5" />
              <Round at={[0, .089, 0]} size={[.115, .015, .115]} color="#644235" />
              <Block at={[.086, -.002, 0]} size={[.068, .087, .047]} color="#f3d0a5" />
            </group>
            <group ref={waterCup} visible={false} position={[0, -.27, .1]} rotation={[1.1, 0, 0]}>
              <Round size={[.132, .17, .132]} shape="cone" color="#bbd9e1" />
              <Round at={[0, .082, 0]} size={[.127, .012, .127]} color="#e3f3ef" />
            </group>
            <group ref={lunchBox} visible={false} position={[-.13, -.275, .09]} rotation={[.73, 0, 0]}>
              <Block size={[.29, .09, .21]} color="#88a788" />
              <Block at={[0, .054, 0]} size={[.31, .025, .23]} color="#bdd4ac" />
            </group>
            <group ref={paper} visible={false}><Block at={[0, -.302, .077]} size={[.225, .025, .32]} color="#faf7e9" rotation={[.18, .2, 0]} /></group>
          </>}
        </group>
      </group>)}
    </group>
  </group>
}

// A GLB avatar can replace this component by using the same person/activity contract.
const Avatar = ProceduralAvatar

export function Character({ config, person, simulation, selected, select }) {
  const root = useRef()
  const carriedChair = useRef()
  useFrame(() => {
    if (!root.current) return
    root.current.visible = person.visible
    root.current.position.set(person.x, .035, person.z)
    root.current.rotation.y = person.angle
    if (carriedChair.current) {
      carriedChair.current.visible = Boolean(person.carryingChair)
      carriedChair.current.position.y = .62 + .025 * Math.sin(person.stride * 7.8)
    }
  })
  return <group ref={root} visible={person.visible}>
    <group onClick={event => { event.stopPropagation(); select(config.id) }}>
      <mesh position={[0, .85, 0]}>
        <boxGeometry args={[.79, 1.77, .61]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <Avatar config={config} person={person} simulation={simulation} />
      <group ref={carriedChair} visible={false} position={[0, .62, .66]} rotation={[-.14, 0, 0]}>
        <Chair rotation={Math.PI} scale={.83} />
      </group>
    </group>
    {selected && <mesh position={[0, .021, 0]} rotation={[-Math.PI / 2, 0, 0]} geometry={ring} material={highlight} />}
  </group>
}
