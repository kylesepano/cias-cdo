import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileText, Printer } from 'lucide-react'
import { pages } from '../calendar-data'
import { calendarDateFilter } from '../calendar-range'
import { db, now, pretty, values, type Person } from '../data'
import { hoursLabel, timeLabel, type LeaveRequest, type LeaveType } from '../leave-data'
import { Busy, Button, Card, Empty, ErrorText, Field } from './controls'

type SummaryRow = Pick<LeaveRequest,'id'|'requester_id'|'type_id'|'starts_on'|'ends_on'|'status'|'credit_minutes'|'start_minute'|'cancellation_requested_at'>
const statuses = [['pending','Pending'],['approved','Approved'],['declined','Denied'],['cancelled','Cancelled']] as const
type Filters = {first:string; last:string; employee:string; type:string; status:string}
const pageSize=20

export function LeaveSummary({viewerId,people,types}:{viewerId:string;people:Person[];types:LeaveType[]}) {
  const [filters,setFilters]=useState<Filters>(()=>({
    first:now().startOf('month').toISODate()!,last:now().endOf('month').toISODate()!,employee:'',type:'',status:'',
  }))
  const [limit,setLimit]=useState(pageSize)
  const [invalid,setInvalid]=useState(false)
  const [printing,setPrinting]=useState(false)
  const summary=useQuery({
    queryKey:['leave_requests','management-summary',viewerId,filters],
    queryFn:()=>pages<SummaryRow>((first,last)=>{
      const query=db.from('leave_requests')
        .select('id,requester_id,type_id,starts_on,ends_on,status,credit_minutes,start_minute,cancellation_requested_at')
        .lte('starts_on',filters.last).gte('ends_on',filters.first)
        .order('starts_on',{ascending:true}).order('id')
      if (filters.employee) query.eq('requester_id',filters.employee)
      if (filters.type) query.eq('type_id',filters.type)
      if (filters.status==='cancellation') query.not('cancellation_requested_at','is',null)
      else if (filters.status) query.eq('status',filters.status)
      return query.range(first,last)
    }),
  })
  const rows=summary.data ?? []
  const totals=statuses.map(([id,label])=>({label,count:rows.filter(row=>row.status===id).length}))
  const employeeName=(id:string)=>people.find(person=>person.id===id)?.full_name ?? 'Former employee'
  const typeName=(id:string|null)=>types.find(type=>type.id===id)?.name ?? 'Leave'
  const statusName=(status:string)=>statuses.find(([id])=>id===status)?.[1] ?? 'All statuses'
  const scope=[
    filters.employee ? employeeName(filters.employee) : 'All employees',
    filters.type ? typeName(filters.type) : 'All leave types',
    filters.status==='cancellation' ? 'Awaiting cancellation' : statusName(filters.status),
  ].join(' / ')
  function printSummary() {
    setPrinting(true)
    // Commit the full report before opening the print dialog.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      try { window.print() }
      finally { setPrinting(false) }
    }))
  }
  return <div className="leave-summary">
    <Card title="Leave summary" icon={FileText}
      action={<Button disabled={!summary.isSuccess || !rows.length || printing} onClick={printSummary}><Printer size={16}/> Print leave summary</Button>}>
      <form className="form-grid leave-summary-filters" onSubmit={event=>{
        event.preventDefault()
        const input=values(event.currentTarget)
        const range=calendarDateFilter(input.first,input.last)
        setInvalid(!range)
        if (range) {
          setFilters({...range,employee:input.employee,type:input.type,status:input.status})
          setLimit(pageSize)
        }
      }}>
        <Field label="Leave from"><input name="first" type="date" defaultValue={filters.first} required/></Field>
        <Field label="Leave through"><input name="last" type="date" defaultValue={filters.last} required/></Field>
        <Field label="Summary employee"><select name="employee" aria-label="Summary employee">
          <option value="">All employees</option>{people.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}
        </select></Field>
        <Field label="Summary leave type"><select name="type" aria-label="Summary leave type">
          <option value="">All leave types</option>{types.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
        <Field label="Summary status"><select name="status" aria-label="Summary status">
          <option value="">All statuses</option>{statuses.map(([id,label])=><option key={id} value={id}>{label}</option>)}
          <option value="cancellation">Awaiting cancellation</option>
        </select></Field>
        <div className="actions"><Button type="submit" variant="primary">Apply summary filters</Button></div>
        {invalid && <p className="error wide" role="alert">Choose an inclusive range of up to 366 days.</p>}
      </form>
      <ErrorText issue={summary.error}/>
      {summary.isPending ? <Busy/> : summary.isSuccess && (rows.length ? <section className="leave-summary-print stack">
        <header>
          <h2>CIAS leave report</h2>
          <p>{pretty(filters.first)} to {pretty(filters.last)} / Philippine dates</p>
          <p className="muted">{scope}</p>
        </header>
        <div className="actions" aria-label="Leave summary totals">
          <strong>{rows.length} {rows.length===1 ? 'request' : 'requests'}</strong>
          {totals.map(item=><span className="badge" key={item.label}>{item.label} {item.count}</span>)}
        </div>
        <p className="muted">Requests are included when their leave dates overlap the selected period. Credit amounts are for each full request.</p>
        <div className="table-wrap"><table aria-label="Leave summary requests">
          <thead><tr><th>Employee</th><th>Leave type</th><th>Leave dates</th><th>Status</th><th>Request credit</th></tr></thead>
          <tbody>{(printing ? rows : rows.slice(0,limit)).map(row=><tr key={row.id}>
            <td>{employeeName(row.requester_id)}</td><td>{typeName(row.type_id)}</td>
            <td>{pretty(row.starts_on)}{row.ends_on!==row.starts_on && ' to '+pretty(row.ends_on)}
              {row.start_minute!=null && row.credit_minutes!=null &&
                <small>{timeLabel(row.start_minute)} to {timeLabel(row.start_minute+row.credit_minutes)}</small>}</td>
            <td>{statusName(row.status)}{row.cancellation_requested_at && <small>Awaiting cancellation</small>}</td>
            <td>{row.credit_minutes==null ? 'Unavailable' : hoursLabel(row.credit_minutes)}</td>
          </tr>)}</tbody>
        </table></div>
        {!printing && rows.length>limit && <Button className="leave-summary-more" onClick={()=>setLimit(limit+pageSize)}>Show more requests</Button>}
      </section> : <Empty title="No leave requests match these filters"/>)}
    </Card>
  </div>
}
