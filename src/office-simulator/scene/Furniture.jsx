import { cubicleShape } from '../data/layout.js'
import { itemScale } from '../data/officeDesign.js'
import { Block, Round, objectEvents } from './geometry.jsx'

const wood = '#dba773'
const dark = '#344752'

export function Plant({ at, size = 1, variant = 0, potColor }) {
  return <group position={at} scale={size}>
    <Round at={[0, .23, 0]} size={[.58, .46, .58]} color={potColor ?? (variant ? '#bf7865' : '#f3dfbd')} shape="cone" />
    <Round at={[0, .46, 0]} size={[.625, .1, .625]} color={potColor ?? (variant ? '#db9073' : '#fff1d3')} />
    <Round at={[0, .517, 0]} size={[.48, .018, .48]} color="#685545" />
    <Round at={[0, .8, 0]} size={[.064, .66, .064]} color="#597550" />
    {[0, 1, 2, 3, 4].map(i => <group key={i} rotation={[0, i * 2.4 + variant, 0]} position={[0, .56 + i * .115, 0]}>
      <Round at={[.19, .21, 0]} size={[.31, .12, .11]} rotation={[0, 0, .83]} shape="sphere" color={['#477d65', '#678f67', '#3e705e', '#7d9d6d', '#568c70'][i]} />
    </group>)}
  </group>
}

export function Chair({ at, color = '#54746c', rotation = 0, scale }) {
  return <group position={at} rotation={[0, rotation, 0]} scale={scale}>
    <Round at={[0, .34, 0]} size={[.13, .6, .13]} color="#536162" />
    <Block at={[0, .09, 0]} size={[.52, .07, .09]} color="#455555" />
    <Block at={[0, .09, 0]} size={[.09, .07, .52]} color="#455555" />
    <Block at={[0, .58, 0]} size={[.64, .12, .58]} color={color} />
    <Block at={[0, .81, .28]} size={[.08, .43, .075]} color="#415557" />
    <Block at={[0, .99, .285]} size={[.62, .39, .105]} color={color} />
  </group>
}

export function Computer({ x = 0, z = 0, color = '#a7d1c6' }) {
  return <group position={[x, 0, z]}>
    <Block at={[0, 1.015, -.24]} size={[.37, .038, .25]} color="#485654" />
    <Block at={[0, 1.17, -.26]} size={[.08, .3, .085]} color={dark} />
    <Block at={[0, 1.43, -.26]} size={[.77, .456, .095]} color={dark} />
    <Block at={[0, 1.44, -.207]} size={[.68, .363, .013]} color="#547b7a" />
    <Block at={[0, 1.566, -.197]} size={[.63, .048, .012]} color={color} />
    {[0, 1, 2].map(i => <Block key={i} at={[-.095 + (i % 2) * -.045, 1.481 - i * .069, -.197]} size={[.37 - i * .055, .025, .01]} color={i === 0 ? '#e6eed4' : color} />)}
    <Block at={[-.04, 1.027, .214]} size={[.55, .04, .185]} color="#e2e9df" />
    <Block at={[.41, 1.034, .23]} size={[.105, .046, .144]} color="#f2eee4" />
  </group>
}

function Cubicle({ index, palette, color }) {
  const { back, sides } = cubicleShape
  const fabric = color ?? (palette.fabric === '#8ba69c' ? [palette.fabric, '#93a5af', '#a5af95'][index % 3] : palette.fabric)
  const rearEdge = back.z - back.depth / 2
  const frontEdge = sides[0].z + sides[0].depth / 2
  const panelLength = frontEdge - rearEdge
  return <>
    <Block at={[0, .68, rearEdge + .055]} size={[back.width, 1.36, .11]} color={fabric} />
    <Block at={[0, 1.365, rearEdge + .055]} size={[back.width, .045, .13]} color="#5c7772" />
    <group position={[0, 0, back.z]}>
      <Block at={[0, .935, 0]} size={[back.width, .13, back.depth]} color={palette.wood} />
      <Computer color={['#9fdacb', '#cfcbef', '#ebd1a6'][index % 3]} />
      <Block at={[-.68, 1.02, .19]} size={[.28, .04, .21]} color={['#d98670', '#7eaaa3', '#8798c2'][index % 3]} rotation={[0, .16, 0]} />
      {index % 2 === 0 && <Plant at={[.69, 1, -.12]} size={.32} variant={index % 3} />}
    </group>
    {sides.map(({ x, z, width, depth }) => {
      const edge = Math.sign(x) * (back.width / 2 - .055)
      return <group key={x}>
        <Block at={[edge, .63, rearEdge + panelLength / 2]} size={[.11, 1.26, panelLength]} color={fabric} />
        <Block at={[edge, 1.266, rearEdge + panelLength / 2]} size={[.13, .045, panelLength]} color="#5c7772" />
        <Block at={[edge, .64, frontEdge - .028]} size={[.13, 1.28, .055]} color="#789089" />
        <Block at={[x, .935, z]} size={[width, .13, depth]} color={palette.wood} />
        <Block at={[x, .438, frontEdge - .12]} size={[.095, .885, .095]} color="#f3f0db" />
      </group>
    })}
  </>
}

function ExecutiveDesktop({ width, depth, executive, index, palette, color, seatOffset }) {
  return <>
    <Block at={[0, .935, 0]} size={[width, .13, depth]} color={color ?? (executive && palette.wood === wood ? '#a66f4e' : palette.wood)} />
    <Block at={[0, .855, -.03]} size={[width - .1, .055, depth - .12]} color={executive ? '#885a49' : '#ac7b59'} />
    {[-1, 1].flatMap(side => [-1, 1].map(end => <Block key={side + ':' + end}
      at={[side * (width / 2 - .16), .449, end * (depth / 2 - .14)]} size={[.095, .9, .095]} color={executive ? '#6c5046' : '#f3f0db'} />))}
    {executive && <Block at={[0, .57, -.35]} size={[width - .28, .58, .1]} color="#aa7859" />}
    <Computer x={executive ? seatOffset + .08 : seatOffset} color={['#9fdacb', '#cfcbef', '#ebd1a6'][index % 3]} />
    <Block at={[executive ? .45 : -width / 2 + .36, 1.02, .23]} size={[.34, .044, .23]}
      color={['#d98670', '#7eaaa3', '#dad2a8', '#8798c2'][index % 4]} rotation={[0, .16, 0]} />
    {index % 2 === 0
      ? <Plant at={[width / 2 - .27, 1, -.34]} size={.34} variant={index % 3} />
      : <Round at={[width / 2 - .24, 1.08, -.16]} size={[.126, .16, .126]} color="#f2eee0" />}
  </>
}

export function Desk({ desk, index, select, palette }) {
  const { id, name, x, z, width, depth, seat, opening, rotation, color, modelDepthScale = 1, chairScale, seatOffset } = desk
  const [sx, sy, sz] = itemScale(desk)
  const executive = id === 'e1'
  const detail = opening ? 'Three-sided workstation with an open aisle entrance' :
    executive ? 'Managing director’s workstation' : 'Second workstation in the executive office'
  return <group>
    <group position={[x, 0, z]} rotation={[0, rotation, 0]} scale={[sx, sy, sz * modelDepthScale]} {...objectEvents(select, id, name, detail)}>
      {opening ? <Cubicle {...{ index, palette, color }} /> :
        <ExecutiveDesktop {...{ width, depth, executive, index, palette, color, seatOffset }} />}
    </group>
    <group {...objectEvents(select, id + '-chair', name + ' chair', 'Assigned workstation seating')}>
      <Chair at={[seat.position[0], 0, seat.position[1]]} rotation={rotation} scale={chairScale}
        color={executive ? '#896f84' : ['#64867d', '#526d70', '#789189'][index % 3]} />
    </group>
  </group>
}
