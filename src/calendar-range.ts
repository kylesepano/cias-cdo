import { day } from './data'
import { expandEvents, type EventRow, type ExceptionRow, type Occurrence } from './recurrence'

export type CalendarDateFilter = { first: string; last: string }

export function calendarDateFilter(first: string | null, last: string | null): CalendarDateFilter | null {
  if (!first || !last || first > last || ![first,last].every(value =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) && day(value).isValid)) return null
  if (day(last).diff(day(first),'days').days>=366) return null
  return {first,last}
}

export function calendarDateWindow({first,last}: CalendarDateFilter): [string,string] {
  return [day(first).toUTC().toISO()!,day(last).plus({days:1}).toUTC().toISO()!]
}

export function expandCalendarRange(events: EventRow[], exceptions: ExceptionRow[], from: string, to: string) {
  const end = day(to)
  const occurrences = new Map<string,Occurrence>()
  for (let start=day(from); start<end; ) {
    const limit = start.plus({days:90})
    const next = limit < end ? limit : end
    for (const item of expandEvents(events,exceptions,start.toUTC().toISO()!,next.toUTC().toISO()!)) {
      occurrences.set(item.id,item)
    }
    start=next
  }
  return [...occurrences.values()]
}
