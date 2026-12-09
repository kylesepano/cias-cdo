import { RingGeometry, SphereGeometry } from 'three'
import { Block, Round } from './geometry.jsx'

const smoothSphere = new SphereGeometry(1, 20, 14)
const frameRing = new RingGeometry(.87, 1, 16)
const hoopRing = new RingGeometry(.72, 1, 12)
const longHair = {
  straight: [.32, .01, .175],
  waves: [.29, .03, .19],
  swept: [.28, .09, .172],
  brushed: [.24, .015, .156],
  shoulder: [.22, .015, .165],
  curtain: [.31, .025, .182],
}

function Oval(props) {
  return <Round shape="sphere" geometry={smoothSphere} {...props} />
}

function Hair({ style, color, band }) {
  const length = longHair[style]
  if (style === 'crop') return <Oval at={[0, .157, -.055]} size={[.197, .087, .174]} color={color} />
  return <>
    <Oval at={[0, .153, -.041]} size={[.227, style === 'quiff' ? .15 : .124, .195]} color={color} />
    <Oval at={[0, -.014, -.137]} size={[.209, length?.[0] ?? .139, .107]} color={color} />
    {length && [-1, 1].map(side => <Oval key={side}
      at={[side * .188, -.046 - side * length[1], style === 'swept' && side === 1 ? .053 : -.016]}
      size={[.072, length[0], length[2]]} rotation={[0, 0, side * .075]} color={color} />)}
    {['shoulder', 'curtain', 'straight'].includes(style) && [-1, 1].map(side => <Oval key={side}
      at={[side * .12, .151, .107]} size={[.132, .058, .075]} rotation={[0, 0, side * -.65]} color={color} />)}
    {['waves', 'swept', 'brushed', 'parted'].includes(style) && <Oval at={[-.063, .161, .128]}
      size={[.161, .054, .066]} rotation={[0, 0, .39]} color={color} />}
    {style === 'updo' && <>
      <Oval at={[0, .092, -.225]} size={[.118, .103, .085]} color={color} />
      <Oval at={[-.073, .168, .118]} size={[.151, .053, .068]} rotation={[0, 0, .53]} color={color} />
      <Oval at={[.145, .143, .107]} size={[.091, .044, .067]} rotation={[0, 0, -.73]} color={color} />
      {[-1, 1].map(side => <Oval key={side} at={[side * .189, .061, .08]}
        size={[.027, .126, .042]} rotation={[0, 0, side * .21]} color={color} />)}
    </>}
    {style === 'quiff' && [-1, 0, 1].map(side => <Oval key={side} at={[side * .088, .223 + side * .013, .089]}
      size={[.084, .095, .121]} rotation={[.46, 0, -.38]} color={color} />)}
    {style === 'curly' && Array.from({ length: 7 }, (_, i) => <Oval key={i}
      at={[Math.cos(i * .9) * .145, .188 + Math.sin(i * 2) * .023, Math.sin(i * .9) * .125]}
      size={[.092, .09, .093]} color={color} />)}
    {band && [-3, -2, -1, 0, 1, 2, 3].map(step => <Oval key={step}
      at={[step * .056, .27 - .009 * step ** 2, .073]} size={[.015, .015, .015]} color="#fff0d8" shadow={false} />)}
  </>
}

export function StaffHead({ preset }) {
  const { skin, hair, style, band, frames, facialHair, jewelry, smile, lips = '#8b5048' } = preset
  const frameColor = frames === 'wire' ? '#91817a' : '#463b3a'
  return <>
    <Oval size={[.218, .226, .192]} color={skin} />
    <Hair {...{ style, band }} color={hair} />
    {[-1, 1].map(side => <group key={side}>
      <Oval at={[side * .206, -.012, .006]} size={[.037, .055, .043]} color={skin} />
      <Oval at={[side * .078, .033, .18]} size={[.04, .017, .011]} color="#fff2e5" shadow={false} />
      <Oval at={[side * .077, .034, .188]} size={[.014, .016, .008]} color="#392827" shadow={false} />
      <Oval at={[side * .078, .071, .175]} size={[.04, .008, .009]}
        rotation={[0, side * .23, side * -.1]} color={hair} shadow={false} />
      {frames && <mesh position={[side * .079, .032, .202]} scale={[.067, frames === 'round' ? .055 : .04, 1]}
        rotation={[0, side * .12, 0]} geometry={frameRing}>
        <meshBasicMaterial color={frameColor} side={2} />
      </mesh>}
      {jewelry === 'studs' && <Oval at={[side * .213, -.06, .046]} size={[.017, .017, .014]} color="#fff0d8" shadow={false} />}
      {jewelry === 'hoops' && <mesh position={[side * .22, -.092, .055]} scale={[.025, .039, 1]} geometry={hoopRing}>
        <meshStandardMaterial color="#e1b96b" metalness={.35} roughness={.4} side={2} />
      </mesh>}
    </group>)}
    <Oval at={[0, -.014, .19]} size={[.027, .053, .028]} color={skin} shadow={false} />
    <Oval at={[0, -.081, .18]} size={[smile ? .064 : .045, smile ? .019 : .012, .012]} color={lips} shadow={false} />
    {smile && <Oval at={[0, -.079, .191]} size={[.043, .007, .003]} color="#fff5e7" shadow={false} />}
    {frames && <Block at={[0, .042, .207]} size={[.039, .008, .009]} color={frameColor} shadow={false} />}
    {facialHair && <>
      <Oval at={[0, -.061, .185]} size={[.044, .009, .01]} color={facialHair} shadow={false} />
      <Oval at={[0, -.134, .154]} size={[.027, .022, .012]} color={facialHair} shadow={false} />
    </>}
  </>
}
