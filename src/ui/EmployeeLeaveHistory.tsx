import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { pages } from '../calendar-data'
import { can, db, pretty, type Profile } from '../data'
import { canReviewLeaveCancellation, hoursLabel, timeLabel, useLeaveTypes, type LeaveRequest } from '../leave-data'
import { Busy, Button, Empty, ErrorText, Status } from './controls'

type LeaveSummary = Pick<LeaveRequest,'id'|'starts_on'|'ends_on'|'status'|'type_id'|'credit_minutes'|'start_minute'|'cancellation_requested_at'>
const states = [
  ['all','All requests'],['pending','Pending'],['approved','Approved'],
  ['declined','Denied'],['cancelled','Cancelled'],['cancellation','Cancellation requested'],
] as const
const pageSize=15

export function EmployeeLeaveHistory({employeeId,viewer}:{employeeId:string;viewer:Profile}) {
  const own=employeeId===viewer.id
  const canReview=can(viewer,'leave:approve')
  const canConfirm=canReviewLeaveCancellation(viewer)
  const allowed=own || canReview || canConfirm
  const [filter,setFilter]=useState('all')
  const [limit,setLimit]=useState(pageSize)
  const types=useLeaveTypes(allowed)
  const history=useQuery({
    queryKey:['leave_requests','employee-history',viewer.id,employeeId],enabled:allowed,
    queryFn:()=>pages<LeaveSummary>((first,last)=>{
      const query=db.from('leave_requests')
        .select('id,starts_on,ends_on,status,type_id,credit_minutes,start_minute,cancellation_requested_at')
        .eq('requester_id',employeeId).order('starts_on',{ascending:false}).order('id')
      if (!own && !canReview) query.not('cancellation_requested_at','is',null)
      return query.range(first,last)
    }),
  })
  if (!allowed) return <Empty title="Leave history is available to the employee and authorized leave reviewers"/>
  const rows=(history.data ?? []).filter(row=>filter==='all' ||
    (filter==='cancellation' ? !!row.cancellation_requested_at : row.status===filter))
  return <section className="stack" aria-label="Employee leave history">
    <div className="actions">
      <select aria-label="Leave history status" value={filter} onChange={event=>{setFilter(event.target.value);setLimit(pageSize)}}>
        {states.filter(([id])=>own || canReview || id==='all' || id==='cancellation')
          .map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
      {own && <Button asChild size="small"><Link to="/leave">Open my leave</Link></Button>}
    </div>
    {!own && !canReview && <p className="muted">This view shows requests awaiting cancellation confirmation.</p>}
    <ErrorText issue={history.error || types.error}/>
    {history.isPending || types.isPending ? <Busy/> : history.isSuccess && (rows.length ? <>
      <div className="record-list">{rows.slice(0,limit).map(row=>{
        const query=new URLSearchParams({request:row.id})
        if (!own) {
          query.set('view','review')
          query.set('status',row.cancellation_requested_at && canConfirm ? 'cancellation' : 'all')
        }
        const start=row.start_minute, minutes=row.credit_minutes
        return <Link key={row.id} className="record-row" to={'/leave?'+query}>
          <div><strong>{types.data?.find(type=>type.id===row.type_id)?.name ?? 'Leave request'}</strong>
            <small>{pretty(row.starts_on)}{row.ends_on!==row.starts_on && ' to '+pretty(row.ends_on)}</small>
            {start!=null && minutes!=null && <small>{timeLabel(start)} to {timeLabel(start+minutes)} / {hoursLabel(minutes)}</small>}
            {row.cancellation_requested_at && <small>Cancellation requested</small>}
          </div>
          {row.status==='declined' ? <span className="badge declined">Denied</span> : <Status status={row.status}/>}
          <ChevronRight size={16}/>
        </Link>
      })}</div>
      {rows.length>limit && <Button onClick={()=>setLimit(limit+pageSize)}>Show more requests</Button>}
    </> : <Empty title={filter==='all' ? 'No leave requests visible' : 'No requests with this status'}/>)}
  </section>
}
