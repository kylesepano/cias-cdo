import { day } from './data'
import { readEvents, readExceptions } from './calendar-data'
import { expandCalendarRange } from './calendar-range'
import { expandEvents, type EventRow } from './recurrence'

export type ScheduleDraft = Pick<EventRow, 'starts_at' | 'ends_at' | 'rrule' | 'all_day'>

export async function findCalendarConflicts(draft: ScheduleDraft, eventId?: string, original?: string) {
  const start = day(draft.starts_at)
  const horizon = draft.rrule ? start.plus({days:30}) : start.plus({milliseconds:1})
  const proposed = expandEvents([{...draft,id:'proposed',title:''} as EventRow], [], draft.starts_at, horizon.toUTC().toISO()!)
  if (!proposed.length) return []

  const from = proposed[0].start
  const to = day(proposed.at(-1)!.end ?? proposed.at(-1)!.start).plus({milliseconds:1}).toUTC().toISO()!
  const [events, exceptions] = await Promise.all([readEvents(from,to),readExceptions()])
  const sources = events.filter(event => original || event.id!==eventId)
  return expandCalendarRange(sources,exceptions,from,to).filter(item => {
    if (item.event.id===eventId && item.original===original) return false
    const otherStart = Date.parse(item.start)
    const otherEnd = item.end ? Date.parse(item.end) : otherStart+1
    return proposed.some(slot => {
      const slotStart = Date.parse(slot.start)
      return slotStart<otherEnd && otherStart<(slot.end ? Date.parse(slot.end) : slotStart+1)
    })
  })
}
