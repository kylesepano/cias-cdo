import { day, isLunch, isNight, statuses } from '../data/employees.js'
import { baseLayout } from '../data/officeDesign.js'
import { defaultNavigation } from './navigation.js'
import { createSchedule } from './schedule.js'
import { advanceMeeting, completeMeetingAction, updateMeeting } from './meeting.js'

export const activities = {
  away: { label: 'Off-site', tone: 'slate', icon: 'away' },
  idle: { label: 'At desk', tone: 'green', icon: 'work' },
  walking: { label: 'Walking', tone: 'blue', icon: 'walk' },
  standing: { label: 'Standing', tone: 'blue', icon: 'walk' },
  sitting: { label: 'Sitting down', tone: 'green', icon: 'work' },
  typing: { label: 'Working', tone: 'green', icon: 'work' },
  coffee: { label: 'Coffee break', tone: 'amber', icon: 'coffee' },
  water: { label: 'Getting water', tone: 'blue', icon: 'water' },
  oven: { label: 'Preparing lunch', tone: 'amber', icon: 'lunch' },
  print: { label: 'Printing', tone: 'blue', icon: 'print' },
  chat: { label: 'Chatting', tone: 'pink', icon: 'chat' },
  meeting: { label: 'In a meeting', tone: 'violet', icon: 'meeting' },
  carryChair: { label: 'Carrying a chair', tone: 'blue', icon: 'chair' },
  onBreak: { label: statuses.onBreak, tone: 'amber', icon: 'coffee' },
  field: { label: statuses.field, tone: 'blue', icon: 'field' },
  onLeave: { label: 'On leave', tone: 'pink', icon: 'leave' },
  holiday: { label: 'Holiday', tone: 'slate', icon: 'holiday' },
  overtime: { label: 'Working overtime', tone: 'violet', icon: 'overtime' },
  lunch: { label: 'Lunch break', tone: 'amber', icon: 'lunch' },
}

const outside = { field: 'left for office matters', onLeave: 'is on leave', holiday: 'is off for the holiday' }
const taskVerbs = {
  coffee: 'is drinking coffee at their desk', water: 'is getting water from the dispenser',
  oven: 'is preparing lunch at the oven', print: 'is using the printer', chat: 'is catching up with a colleague',
}
const clamp = value => Math.max(0, Math.min(1, value))
const mix = (from, to, weight) => from + (to - from) * weight
const ease = value => value * value * (3 - 2 * value)
export function turn(from, to, weight) {
  const radians = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + radians * weight
}

export class OfficeSimulation {
  constructor(staff, { seed = 430, layout = baseLayout, navigation = defaultNavigation } = {}) {
    this.staff = staff
    this.approvedLeave = new Set()
    this.approvedLeaveWindows = new Map()
    this.attendance = null
    this.seed = seed
    this.layout = layout
    this.navigation = navigation
    this.restart()
  }

  restart() {
    this.dayNumber = 1
    this.elapsed = 0
    this.log = []
    this.logId = 0
    this.accumulator = 0
    this.reservations = new Map()
    this.routeFailures = []
    this.startDay()
  }

  startDay() {
    this.minute = day.start
    this.meeting = null
    this.reservations.clear()
    this.people = this.staff.map((person, index) => this.createPerson(person, index))
  }

  seek(minute) {
    this.restart()
    for (let remaining = minute / day.minutesPerSecond; remaining > 0; remaining -= .1) {
      this.step(Math.min(.1, remaining))
    }
    if (minute < day.end && this.minute < minute) {
      this.step((minute - this.minute) / day.minutesPerSecond)
    }
  }

  get lightsOff() {
    if (this.meeting) return false
    return this.attendance?.holiday ? this.entranceLocked :
      isLunch(this.minute) || (isNight(this.minute) && this.entranceLocked)
  }

  get entranceLocked() {
    return this.people.every(person => !person.visible)
  }

  duty(person) {
    const { employeeId, onLeave, status } = this.staff[person.index]
    if (employeeId ? this.approvedLeave.has(employeeId) || this.approvedLeaveWindows.get(employeeId)
      ?.some(([start, end]) => this.minute >= start && this.minute < end) : onLeave) return 'onLeave'
    if (status === 'field') return 'field'
    if (this.attendance?.holiday && !person.overtime) return 'holiday'
    if (!this.attendance?.holiday && isLunch(this.minute)) return 'lunch'
    return status ?? 'automatic'
  }

  displayActivity(person) {
    if (this.meeting?.participants.has(person.id)) return person.carryingChair ? 'carryChair' : 'meeting'
    const duty = this.duty(person)
    if (Object.hasOwn(outside, duty)) return duty
    if (duty === 'lunch') return person.visible ? 'lunch' : 'away'
    if (person.visible && person.overtime && this.minute >= person.overtime.start_minute &&
        this.minute < person.overtime.end_minute) return 'overtime'
    if (person.phase === 'finished' || this.minute >= person.departure.at ||
      (!person.visible && !person.done.has(person.schedule.find(event => event.kind === 'arrive')?.id))) return person.activity
    if (duty === 'working') return 'typing'
    if (duty === 'onBreak') return 'onBreak'
    return person.activity
  }

  createPerson(person, index, joinedAt) {
    const overtime = this.attendance?.overtime.get(person.employeeId)
    const shift = this.attendance && { holiday: this.attendance.holiday, overtime }
    const schedule = createSchedule(index, this.seed + (this.dayNumber - 1) * 7919, joinedAt, this.layout, shift)
    const departure = schedule.find(event => event.kind === 'leave')
    const { entry } = this.layout
    return {
      id: person.id, index, x: entry[0], z: entry[1], angle: 0, phase: 'away',
      activity: 'away', target: null, seated: null, seatMix: 0, visible: false,
      schedule, departure, overtime, done: new Set(), skipped: new Set(), stride: 0, progress: 0, lunchSince: null,
    }
  }

  deskAvailable(desk, employeeId) {
    return this.layout.workstations.some(item => item.id === desk) &&
      !this.staff.some(item => item.id !== employeeId && item.desk === desk) &&
      !this.people.some(person => person.id !== employeeId && person.visible &&
        (person.seated?.deskId === desk || person.target?.deskId === desk))
  }

  saveEmployee(config) {
    const index = this.staff.findIndex(item => item.id === config.id)
    if (!this.deskAvailable(config.desk, config.id)) return false
    if (index < 0) {
      this.people.push(this.createPerson(config, this.staff.length, this.minute))
      this.staff = [...this.staff, config]
    } else {
      this.staff = this.staff.map((employee, i) => i === index ? config : employee)
    }
    return true
  }

  report(person, activity, verb) {
    this.log.unshift({ id: this.logId++, person: person.id, activity, verb, minute: this.minute, day: this.dayNumber })
    if (this.log.length > 60) this.log.pop()
  }

  update(dt, speed) {
    this.accumulator += Math.min(dt, .2) * speed
    while (this.accumulator >= 1 / 30) {
      this.step(1 / 30)
      this.accumulator -= 1 / 30
    }
  }

  step(dt) {
    while (this.minute + dt * day.minutesPerSecond >= day.end) {
      const untilMidnight = (day.end - this.minute) / day.minutesPerSecond
      this.elapsed += untilMidnight
      this.dayNumber++
      this.startDay()
      dt = Math.max(0, dt - untilMidnight)
    }
    this.minute += dt * day.minutesPerSecond
    this.elapsed += dt
    for (const person of this.people) this.advance(person, dt)
    updateMeeting(this)
  }

  workstation(person) {
    return this.layout.workstations.find(desk => desk.id === this.staff[person.index].desk)
  }

  releaseStation(person) {
    const station = person.target?.stationId
    if (station && this.reservations.get(station) === person.id) this.reservations.delete(station)
  }

  assign(person, event) {
    const kind = event?.kind
    const origin = person.seated?.approach ?? [person.x, person.z]
    const desk = !event || kind === 'coffee' ? this.workstation(person) : null
    const stations = kind === 'print' ? [{ ...this.layout.printSpot, stationId: 'printer' }] :
      kind === 'water' ? this.layout.waterSpots : kind === 'oven' ? this.layout.ovenSpots : null
    const spot = kind === 'chat' ? this.layout.chatSpots[event.slot] : kind === 'onBreak' ? this.layout.breakSpots[event.slot] : null
    const distance = ({ position }) => Math.hypot(position[0] - origin[0], position[1] - origin[1])
    const destination = event?.destination ?? (stations ? stations.filter(({ stationId }) =>
      !this.reservations.has(stationId) || this.reservations.get(stationId) === person.id)
      .sort((a, b) => distance(a) - distance(b))[0] :
      desk ? { ...desk.seat, deskId: desk.id } : spot ?? { position: this.layout.entry })
    if (!destination) return false
    if (desk && person.seated?.deskId === desk.id) {
      person.target = { ...destination, event }
      this.beginActivity(person)
      return true
    }
    const route = this.navigation.findPath(origin, destination.approach ?? destination.position)
    if (!route) {
      this.routeFailures.push({ person: person.id, event: event?.kind ?? 'work', origin, destination })
      if (event?.id !== undefined) person.skipped.add(event.id)
      return false
    }
    this.releaseStation(person)
    if (destination.stationId) this.reservations.set(destination.stationId, person.id)
    person.target = { ...destination, event }
    person.route = route
    person.waypoint = 0
    if (person.seated) this.transition(person, 'rising', 'standing', .86)
    else this.transition(person, 'walk', 'walking')
    return true
  }

  transition(person, phase, activity, length = 0) {
    person.phase = phase
    person.activity = activity
    person.progress = 0
    person.length = length
  }

  takeOffsite(person, kind) {
    if (person.phase === 'offsite' && person.activity === kind) return
    this.releaseStation(person)
    person.visible = false
    person.target = null
    this.transition(person, 'offsite', kind)
    this.report(person, kind, outside[kind])
  }

  closeEmployee(person) {
    const leave = person.schedule.find(event => event.kind === 'leave')
    if (person.visible) {
      person.done.add(leave.id)
      this.report(person, 'away', 'left the office')
    }
    for (const event of person.schedule) {
      if (!person.done.has(event.id)) person.skipped.add(event.id)
    }
    this.releaseStation(person)
    person.visible = false
    person.target = null
    this.transition(person, 'finished', 'away')
  }

  applyDuty(person, duty) {
    const kind = person.target?.event?.kind
    if (this.minute >= person.departure.at) {
      if (!person.visible) {
        this.closeEmployee(person)
        return true
      }
      return kind !== 'leave' && this.assign(person, person.departure)
    }
    if (Object.hasOwn(outside, duty)) {
      if (!person.visible) {
        this.takeOffsite(person, duty)
        return true
      }
      return kind !== duty && this.assign(person, { kind: duty })
    }

    const breakEvent = { kind: 'onBreak', slot: person.index }
    if (!person.visible) {
      const arrival = person.schedule.find(event => event.kind === 'arrive')
      if (this.minute < arrival.at) return true
      if (!this.assign(person, duty === 'onBreak' ? breakEvent : null)) return true
      this.report(person, 'walking', person.done.has(arrival.id) ? 'returned to the office' : 'arrived at the office')
      person.visible = true
      person.done.add(arrival.id)
      return true
    }
    if (duty === 'onBreak') return kind === 'onBreak' ? person.phase === 'held' : this.assign(person, breakEvent)
    if (duty === 'working') {
      if (person.phase === 'work' && person.target.deskId === this.workstation(person).id) {
        person.activity = 'typing'
        return true
      }
      return (kind || person.target?.deskId !== this.workstation(person).id) && this.assign(person, null)
    }
    if (kind === 'onBreak' || Object.hasOwn(outside, kind)) return this.assign(person, null)
    return false
  }

  beginActivity(person) {
    const event = person.target.event
    if (event?.kind === 'meeting') {
      completeMeetingAction(this, person, event)
      return
    }
    if (!event) {
      this.transition(person, 'work', 'typing')
      const work = person.schedule.find(item => item.kind === 'work')
      if (work && !person.done.has(work.id)) {
        person.done.add(work.id)
        this.report(person, 'typing', 'settled in at their desk')
      }
      return
    }

    if (event.kind === 'leave') {
      this.closeEmployee(person)
      return
    }
    if (Object.hasOwn(outside, event.kind)) {
      this.takeOffsite(person, event.kind)
      return
    }
    if (event.kind === 'onBreak') {
      this.transition(person, 'held', 'onBreak')
      this.report(person, 'onBreak', 'took a break')
      return
    }

    person.done.add(event.id)
    person.until = this.minute + event.duration
    this.transition(person, 'task', event.kind)
    this.report(person, event.kind, taskVerbs[event.kind])
  }

  advance(person, dt) {
    if (person.phase === 'finished') return
    const inMeeting = this.meeting?.participants.has(person.id)
    const duty = inMeeting ? 'meeting' : this.duty(person)
    if (duty === 'lunch') {
      if (person.visible && person.lunchSince === null) {
        person.lunchSince = this.minute
        const lunch = person.schedule.find(event => event.kind === 'lunch')
        if (lunch && !person.done.has(lunch.id)) {
          person.done.add(lunch.id)
          this.report(person, 'lunch', 'started their lunch break')
        }
      }
      return
    }
    if (person.lunchSince !== null) {
      if (person.phase === 'task') person.until += this.minute - person.lunchSince
      person.lunchSince = null
    }
    person.progress += dt
    if (duty !== 'automatic' || this.minute >= person.departure.at) {
      for (const event of person.schedule) {
        if (event.at > this.minute || person.done.has(event.id) || ['arrive', 'work', 'leave'].includes(event.kind)) continue
        person.skipped.add(event.id)
      }
    }
    if (person.phase === 'rising' || person.phase === 'lowering') {
      const rising = person.phase === 'rising'
      const seat = rising ? person.seated : person.target
      const fraction = clamp(person.progress / person.length)
      const slide = rising ? ease(clamp((fraction - .52) / .48)) : 1 - ease(clamp(fraction / .48))
      person.seatMix = rising ? 1 - ease(clamp(fraction / .58)) : ease(clamp((fraction - .4) / .6))
      person.x = mix(seat.position[0], seat.approach[0], slide)
      person.z = mix(seat.position[1], seat.approach[1], slide)
      if (fraction === 1) {
        if (rising) {
          person.seated = null
          this.transition(person, 'walk', 'walking')
        } else {
          person.seated = seat
          this.beginActivity(person)
        }
      }
      return
    }
    if (inMeeting ? advanceMeeting(this, person) : this.applyDuty(person, duty)) return
    if (!inMeeting && person.target?.event?.kind === 'oven' && this.minute >= day.lunchEnd) {
      if (!person.done.has(person.target.event.id)) person.skipped.add(person.target.event.id)
      if (this.assign(person, null)) return
    }
    if (!inMeeting && person.target?.deskId && person.target.deskId !== this.staff[person.index].desk &&
        ['work', 'walk', 'orient', 'task'].includes(person.phase) && this.assign(person, person.target.event)) return
    if (person.phase === 'walk') {
      const [x, z] = person.route[person.waypoint]
      const dx = x - person.x
      const dz = z - person.z
      const distance = Math.hypot(dx, dz)
      const stride = Math.min(distance, dt * (2.48 + person.index * .033))
      if (distance > .00001) {
        person.x += dx * stride / distance
        person.z += dz * stride / distance
        person.angle = turn(person.angle, Math.atan2(dx, dz), 1 - Math.exp(-18 * dt))
        person.stride += stride
      }
      if (distance - stride < .00001) {
        person.x = x
        person.z = z
        person.waypoint++
        if (person.waypoint === person.route.length) {
          if (person.target.rotation !== undefined) this.transition(person, 'orient', 'standing', .28)
          else this.beginActivity(person)
        }
      }
      return
    }
    if (person.phase === 'orient') {
      person.angle = turn(person.angle, person.target.rotation, 1 - Math.exp(-19 * dt))
      if (person.progress >= person.length) {
        person.angle = person.target.rotation
        if (person.target.approach) this.transition(person, 'lowering', 'sitting', .78)
        else this.beginActivity(person)
      }
      return
    }
    if (inMeeting || (person.phase === 'task' && this.minute < person.until)) return
    if (person.phase === 'task') this.releaseStation(person)

    const eligible = person.schedule.filter(event => event.at <= this.minute && !person.done.has(event.id) &&
      !person.skipped.has(event.id) && !['work', 'arrive', 'lunch', 'leave'].includes(event.kind))
    for (const event of eligible) {
      if (event.expiresAt !== undefined && this.minute >= event.expiresAt) person.skipped.add(event.id)
      else if (this.assign(person, event)) return
    }
    if (person.phase === 'task') this.assign(person, null)
    else person.activity = (this.elapsed + person.index * 3.2) % 19 > 16 ? 'idle' : 'typing'
  }
}

export function formatTime(minute) {
  const hours = Math.floor(minute / 60) % 24
  return `${hours % 12 || 12}:${String(Math.floor(minute % 60)).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}

