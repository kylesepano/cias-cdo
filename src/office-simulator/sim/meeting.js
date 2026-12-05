const chairSpacing = .76
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const center = item => [item.x, item.z]
const offset = ([x, z], angle, length) => [x + Math.sin(angle) * length, z + Math.cos(angle) * length]
const facing = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[1])
const cardinals = [0, Math.PI / 2, -Math.PI / 2, Math.PI]

export function planMeetingSeats(layout, navigation, count) {
  const table = layout.byId?.get('executive-table')
  if (!table) return { chairs: [], stack: null }
  const tablePosition = center(table)
  const inRoom = position => position[0] < layout.office.divider - .32
  const reachable = position => navigation.isWalkable(position) && Boolean(navigation.findPath(layout.entry, position))
  const approachFor = (position, direction, reach) => cardinals.map(angle => offset(position, direction + angle, reach))
    .find(candidate => inRoom(candidate) && reachable(candidate))
  const chairs = []
  for (const item of layout.items) {
    const position = center(item)
    if (item.type !== 'chair' || !inRoom(position) || distance(position, tablePosition) > 3.5) continue
    const rotation = item.angle * Math.PI / 180 + Math.PI
    const approach = approachFor(position, rotation + Math.PI, .68)
    if (approach) chairs.push({ id: item.id, position, approach, rotation })
  }

  const stackItem = layout.byId.get('storage-nook')
  const stack = stackItem && [.8, 1, 1.2, 1.4, 1.6].flatMap(reach =>
    Array.from({ length: 16 }, (_, index) => offset(center(stackItem), index * Math.PI / 8, reach)))
    .find(reachable)
  if (!stack || chairs.length >= count) return { chairs: chairs.slice(0, count), stack }

  const candidates = []
  for (let row = -4; row <= 4; row++) {
    for (let column = -4; column <= 4; column++) {
      const position = [table.x + column * .78, table.z + row * .78]
      if (!inRoom(position) || distance(position, tablePosition) > 3.8 ||
          !cardinals.every(angle => navigation.isWalkable(offset(position, angle, .14)))) continue
      candidates.push(position)
    }
  }
  candidates.sort((a, b) => distance(a, tablePosition) - distance(b, tablePosition))
  for (const position of candidates) {
    if (chairs.length >= count) break
    if (chairs.some(chair => distance(chair.position, position) < chairSpacing)) continue
    const rotation = facing(position, tablePosition)
    const approach = approachFor(position, rotation + Math.PI, .61)
    if (approach) chairs.push({ id: 'meeting-chair-' + chairs.length, position, approach, rotation, borrowed: true, location: 'stack' })
  }
  return { chairs, stack }
}

export function startMeeting(simulation) {
  if (simulation.meeting) return false
  const people = simulation.people.filter(person => person.visible && person.phase !== 'finished' &&
    !['onLeave', 'field', 'holiday'].includes(simulation.duty(person)) && simulation.minute < person.departure.at)
  if (!people.length) return false
  const { chairs, stack } = planMeetingSeats(simulation.layout, simulation.navigation, people.length)
  if (!chairs.length) return false
  const participants = new Map(people.map((person, index) => [person.id, { chair: chairs[index], seated: false, cleared: false }]))
  const men = people.filter(person => simulation.staff[person.index].gender === 'man')
  const available = men.length ? men : people
  const runners = new Set(available.slice(0, Math.min(3, chairs.filter(chair => chair.borrowed).length)).map(person => person.id))
  simulation.meeting = { phase: 'gathering', chairs, stack, participants, runners }
  return true
}

export function endMeeting(simulation) {
  const meeting = simulation.meeting
  if (!meeting || meeting.phase === 'ending') return
  meeting.phase = 'ending'
  for (const chair of meeting.chairs) if (chair.location !== 'carried') chair.runner = null
}

export function updateMeeting(simulation) {
  const meeting = simulation.meeting
  if (!meeting) return
  const people = simulation.people.filter(person => meeting.participants.has(person.id))
  if (people.some(person => simulation.minute >= person.departure.at || simulation.duty(person) === 'onLeave')) endMeeting(simulation)
  if (meeting.phase === 'gathering' &&
      [...meeting.participants.values()].every(participant => participant.seated || !participant.chair)) meeting.phase = 'active'
  if (meeting.phase === 'ending' && [...meeting.participants.values()].every(participant => participant.cleared) &&
      meeting.chairs.every(chair => !chair.borrowed || chair.location === 'stack')) {
    for (const person of people) simulation.assign(person, null)
    simulation.meeting = null
  }
}

// Return false while the engine still needs to animate a route.
export function advanceMeeting(simulation, person) {
  const meeting = simulation.meeting
  const participant = meeting.participants.get(person.id)
  const ending = meeting.phase === 'ending'
  const event = person.target?.event
  if (event?.kind === 'meeting' && event.ending === ending && ['walk', 'orient'].includes(person.phase)) return false
  function move(action, destination, chair) {
    if (simulation.assign(person, { kind: 'meeting', ending, action, destination, chair })) return true
    if (chair) chair.runner = null
    return true
  }
  const runner = meeting.runners.has(person.id)

  if (ending) {
    if (person.carryingChair) return move('return', { position: meeting.stack }, person.carryingChair)
    if (!participant.cleared) {
      if (!person.seated?.meetingChair && !(event?.kind === 'meeting' && event.action === 'sit')) participant.cleared = true
      else return move('clear', { position: simulation.workstation(person).seat.approach })
    }
    if (!runner) return true
    const chair = meeting.chairs.find(item => item.borrowed && item.location === 'floor' && !item.runner &&
      !simulation.people.some(person => person.seated?.meetingChair === item.id ||
        (person.phase === 'lowering' && person.target?.meetingChair === item.id)))
    if (chair) {
      chair.runner = person.id
      return move('take', { position: chair.approach }, chair)
    }
    return true
  }

  if (person.carryingChair) return move('place', { position: person.carryingChair.approach }, person.carryingChair)
  if (runner && !participant.seated) {
    const chair = meeting.chairs.find(item => item.borrowed && item.location === 'stack' && !item.runner)
    if (chair) {
      chair.runner = person.id
      return move('collect', { position: meeting.stack }, chair)
    }
  }
  const chair = participant.chair
  if (!participant.seated && chair && (!chair.borrowed || chair.location === 'floor')) {
    return move('sit', { ...chair, meetingChair: chair.id }, chair)
  }
  return true
}

export function completeMeetingAction(simulation, person, event) {
  const participant = simulation.meeting.participants.get(person.id)
  const chair = event.chair
  switch (event.action) {
    case 'collect':
    case 'take':
      chair.location = 'carried'
      person.carryingChair = chair
      simulation.report(person, 'carryChair', 'picked up a meeting chair')
      break
    case 'place':
    case 'return':
      chair.location = event.action === 'place' ? 'floor' : 'stack'
      chair.runner = null
      person.carryingChair = null
      simulation.report(person, 'carryChair', event.action === 'place' ? 'set a chair by the executive table' : 'returned a chair to the stack')
      break
    case 'sit':
      participant.seated = true
      simulation.report(person, 'meeting', 'sat down for the meeting')
      break
    case 'clear':
      participant.cleared = true
      break
  }
  simulation.transition(person, 'held', 'meeting')
}
