import { Archive, Armchair, BriefcaseBusiness, CalendarOff, Clock3, Coffee, Droplet, Footprints, Laptop, MessageCircle, Printer, Sun, Users, Utensils } from 'lucide-react'
import { activities, formatTime } from '../sim/engine.js'
import { avatars } from '../data/avatars.js'
import { StaffPortrait } from './StaffPortrait.jsx'

const icons = {
  away: Archive, coffee: Coffee, walk: Footprints, work: Laptop, chat: MessageCircle, print: Printer,
  field: BriefcaseBusiness, leave: CalendarOff, lunch: Utensils, water: Droplet, holiday: Sun, overtime: Clock3,
  meeting: Users, chair: Armchair,
}

export function Activity({ activity, withLabel = true }) {
  const { label, tone, icon } = activities[activity]
  const Icon = icons[icon]
  return <span className={'activity-badge tone-' + tone} title={label}>
    <Icon size={13} strokeWidth={2.1} aria-hidden="true" />{withLabel && <span>{label}</span>}
  </span>
}

export function Portrait({ person, large = false }) {
  const preset = avatars[person.avatar] ?? avatars.short
  if (preset.style) return <StaffPortrait {...{ preset, person, large }} />
  const { skin, hair, face, extra } = preset
  return <span className={'portrait portrait-' + person.avatar + (large ? ' portrait-large' : '')}
    style={{ '--shirt': person.color, '--skin': skin, '--hair': hair, '--face-x': face[0], '--face-y': face[1] }} aria-hidden="true">
    <span className="portrait-body" /><span className="portrait-hair" />
    <span className="portrait-face"><span className="portrait-eyes" /><span className="portrait-mouth" /></span>
    {extra && <span className={'portrait-detail portrait-' + extra} />}
  </span>
}

export function EventRow({ event, staff }) {
  const person = staff.find(item => item.id === event.person)
  return <li className="event-row">
    <Activity activity={event.activity} withLabel={false} />
    <div><p><strong>{person?.name}</strong> {event.verb}</p><time>Day {event.day} · {formatTime(event.minute)}</time></div>
  </li>
}
