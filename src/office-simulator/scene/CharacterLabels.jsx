import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BriefcaseBusiness, CalendarOff, Coffee, Droplet, Footprints, Laptop, MessageCircle, Printer, Utensils } from 'lucide-react'
import { Vector3 } from 'three'
import { activities } from '../sim/engine.js'

const iconMap = {
  walk: Footprints, work: Laptop, coffee: Coffee, print: Printer, chat: MessageCircle,
  field: BriefcaseBusiness, leave: CalendarOff, lunch: Utensils, water: Droplet,
}

export function LabelProjector({ nodes, simulation, selection }) {
  const point = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld()
    const labels = []
    for (const person of simulation.people) {
      const node = nodes.current[person.id]
      if (!node) continue
      point.set(person.x, 2.08 - person.seatMix * .28, person.z).project(camera)
      const visible = person.visible && Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1
      node.style.visibility = visible ? 'visible' : 'hidden'
      if (!visible) continue
      const width = node.offsetWidth
      const height = node.offsetHeight
      const x = Math.round((point.x + 1) * size.width / 2)
      const noteHeight = node.classList.contains('character-label-with-note') ? node.firstElementChild.offsetHeight : 0
      const y = Math.round((1 - point.y) * size.height / 2 - noteHeight / 2)
      const entry = { node, x, y, width, height, anchor: y }
      if (selection?.id === person.id) labels.unshift(entry)
      else labels.push(entry)
    }

    const placed = []
    for (const label of labels) {
      const overlaps = y => placed.some(other =>
        Math.abs(other.x - label.x) < (other.width + label.width) / 2 + 3 &&
        Math.abs(other.y - y) < (other.height + label.height) / 2 + 2)
      const gap = label.height + 3
      for (let step = 1; step <= labels.length && overlaps(label.y); step++) {
        const above = label.anchor - gap * step
        const below = label.anchor + gap * step
        if (above > 10 && !overlaps(above)) label.y = above
        else if (below < size.height - 10 && !overlaps(below)) label.y = below
      }
      label.node.style.transform = 'translate(' + label.x + 'px, ' + label.y + 'px) translate(-50%, -50%)'
      placed.push(label)
    }
  })
  return null
}

export function CharacterLabels({ nodes, people, simulation, names, indicators, selection, selectPerson, startDrag }) {
  return <div className="character-labels">
    {people.map((config, index) => {
      const { icon, tone, label } = activities[simulation.displayActivity(simulation.people[index])]
      const Icon = iconMap[icon]
      const showIdentity = names || (indicators && Icon)
      if (!showIdentity && !config.note) return null
      const selected = selection?.kind === 'person' && selection.id === config.id
      return <button key={config.id} type="button" className={'character-label' + (selected ? ' character-selected' : '') +
        (config.note ? ' character-label-with-note' : '')}
        ref={node => { nodes.current[config.id] = node }} title={[config.name, label, config.note].filter(Boolean).join(' · ')}
        aria-label={'View ' + config.name + ' in office'}
        onClick={() => selectPerson(config.id)} onPointerDown={event => startDrag?.(event, config.id)}>
        {config.note && <span className="character-note">{config.note}</span>}
        {showIdentity && <span className="character-identity">
          {indicators && Icon && <Icon className={'tone-' + tone} size={12} strokeWidth={2.5} />}
          {names && <span>{config.name.split(' ')[0]}</span>}
        </span>}
      </button>
    })}
  </div>
}

