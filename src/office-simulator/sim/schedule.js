import { day, isLunch, routines } from '../data/employees.js'

function randomFor(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function createSchedule(index, seed, joinedAt, { waterSpots, ovenSpots }, shift) {
  if (shift?.holiday) {
    const { overtime } = shift
    if (!overtime) return [{ id: 0, kind: 'leave', at: day.end, title: 'Office closed' }]
    const arrival = Math.max(overtime.start_minute, joinedAt ?? day.start)
    return [
      { id: 0, kind: 'arrive', at: arrival, title: 'Arrive for overtime' },
      { id: 1, kind: 'work', at: arrival, title: 'Start overtime' },
      { id: 2, kind: 'leave', at: overtime.end_minute, title: 'Leave the office' },
    ]
  }
  const random = randomFor(seed + index * 113)
  const vary = amount => (random() * 2 - 1) * amount
  const timing = (block, ordinal = index) => block.at + ordinal * block.stagger + vary(block.variance)
  const normalArrival = routines.arrivalHours[index % routines.arrivalHours.length] * 60 + 8 + vary(8)
  const extraMinutes = routines.departureMinutes[index % routines.departureMinutes.length]
  const departure = shift
    ? Math.max(day.workEnd, shift.overtime?.end_minute ?? day.workEnd)
    : day.workEnd + extraMinutes + (extraMinutes ? vary(6) : Math.max(0, vary(5)))
  const arrival = Math.max(normalArrival, isLunch(joinedAt) ? day.lunchEnd : joinedAt ?? day.start)
  const schedule = [
    { kind: 'arrive', at: arrival, title: 'Arrive at the office' },
    { kind: 'work', at: isLunch(arrival + 2) ? day.lunchEnd : arrival + 2, title: 'Start desk work' },
    { kind: 'lunch', at: day.lunchStart, until: day.lunchEnd, title: 'Lunch break' },
    ...routines.coffee.flatMap(block => {
      const at = timing(block)
      const coffee = { kind: 'coffee', at, duration: 6 + random() * 4, title: 'Coffee at their desk' }
      return waterSpots.length
        ? [{ kind: 'water', at: at - 14, expiresAt: at, duration: 1.2, title: 'Get water from the dispenser' }, coffee]
        : [coffee]
    }),
    ...(ovenSpots.length ? [{
      kind: 'oven', at: timing(routines.lunchPrep), expiresAt: routines.lunchPrep.expiresAt,
      duration: 1.5, title: 'Prepare lunch at the oven',
    }] : []),
    ...routines.print.map(block => ({ kind: 'print', at: timing(block), duration: 3 + random() * 2, title: 'Use the printer' })),
    ...routines.chat.map(block => ({
      kind: 'chat', at: block.at + Math.floor(index / 2) * block.pairStagger + vary(block.variance),
      duration: 8 + random() * 3, slot: index % 2, title: 'Catch up with a colleague',
    })),
    { kind: 'leave', at: departure, title: 'Leave the office' },
  ]
  return schedule.filter(event => event.kind === 'leave' || (event.at >= arrival && event.at < departure && (!isLunch(event.at) || event.kind === 'lunch')))
    .sort((a, b) => a.at - b.at).map((event, id) => ({ ...event, id }))
}
