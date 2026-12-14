import { pretty, rpc } from '../data'
import { timeLabel, type LeaveRequest } from '../leave-data'
import { Status } from './controls'

type Window = {
  employee:string; exclude_request:string|null; first_day:string; last_day:string
  start_at_minute:number|null; duration_minutes:number|null
}
export type LeaveOverlap = Pick<LeaveRequest,'id'|'starts_on'|'ends_on'|'status'|'start_minute'|'credit_minutes'>

export const findLeaveOverlaps = (window:Window) => rpc<LeaveOverlap[]>('find_leave_overlaps',window)

export function LeaveOverlapWarning({rows}:{rows:LeaveOverlap[]}) {
  return <section className="calendar-conflicts wide" role="status">
    <strong>Overlapping leave requests</strong>
    <p>Review these dates before continuing.</p>
    <ul>{rows.slice(0,5).map(row=><li key={row.id}>
      {pretty(row.starts_on)}{row.ends_on!==row.starts_on && ' to '+pretty(row.ends_on)}
      {row.start_minute!=null && row.credit_minutes!=null &&
        ' / '+timeLabel(row.start_minute)+' to '+timeLabel(row.start_minute+row.credit_minutes)} <Status status={row.status}/>
    </li>)}</ul>
    {rows.length>5 && <p>And {rows.length-5} more.</p>}
  </section>
}
