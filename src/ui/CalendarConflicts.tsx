import { day } from '../data'
import type { Occurrence } from '../recurrence'

export function CalendarConflicts({items, recurring=false}: {items: Occurrence[]; recurring?: boolean}) {
  if (!items.length) return null
  return <section className="calendar-conflicts wide" role="status">
    <strong>Possible scheduling conflicts</strong>
    <p>{recurring ? 'Visible calendar overlaps in the first 30 days of the proposed series.' : 'This time overlaps with visible events on the calendar.'}</p>
    <ul>{items.slice(0,5).map(item => <li key={item.id}>{item.title} ({day(item.start).toFormat(item.allDay ? 'MMM d' : 'MMM d, h:mm a')})</li>)}</ul>
    {items.length>5 && <p>And {items.length-5} more.</p>}
  </section>
}
