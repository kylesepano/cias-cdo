import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { calendarDateFilter } from '../calendar-range'
import { pages } from '../calendar-data'
import { can, day, db, now, pretty, type Profile } from '../data'
import { scheduleHref, useEmployeeSchedule } from '../workspace-schedule'
import type { ApprovedTask } from '../accomplishments'
import { Busy, Button, Empty, ErrorText, Field } from './controls'

export function EmployeeSchedule({employeeId,viewerId,date}:{employeeId:string;viewerId:string;date:string}) {
  const [selected,setSelected]=useState(date)
  const {items,error,pending}=useEmployeeSchedule(employeeId,viewerId,{first:selected,last:selected})
  return <section aria-label="Employee schedule" className="stack">
    <div className="actions employee-calendar-controls">
      <Field label="Schedule date"><input type="date" aria-label="Schedule date" value={selected}
        onChange={event=>{if (calendarDateFilter(event.target.value,event.target.value)) setSelected(event.target.value)}}/></Field>
      <Button asChild size="small"><Link to={'/?from='+selected+'&through='+selected}>Open calendar</Link></Button>
    </div>
    <p className="muted">Events, invitations, and task deadlines visible to you in Philippine time.</p>
    <ErrorText issue={error}/>
    {pending ? <Busy/> : !error && (items.length ? <div className="record-list">{items.map(item=>{
      const href=scheduleHref(item)
      const linked=href.startsWith('/?event=') ? href+'&from='+selected+'&through='+selected : href
      return <Link key={item.id} className="record-row" to={linked}>
        <div><strong>{item.title}</strong><small>{item.allDay ? 'All day' : day(item.start).toFormat('h:mm a')+
          (item.end ? ' to '+day(item.end).toFormat('h:mm a') : '')}</small></div>
        <ChevronRight size={16}/>
      </Link>
    })}</div> : <Empty title="No schedule entries visible for this date"/>)}
  </section>
}

export function EmployeeAccomplishments({employeeId,viewer}:{employeeId:string;viewer:Profile}) {
  const own=employeeId===viewer.id
  const allowed=own || can(viewer,'reports:view')
  const [month,setMonth]=useState(()=>now().toFormat('yyyy-MM'))
  const first=day(month+'-01')
  const from_date=first.toISODate()!
  const to_date=first.endOf('month').toISODate()!
  const records=useQuery({
    queryKey:['accomplishment-source','employee-profile',viewer.id,employeeId,month],
    enabled:allowed,
    queryFn:()=>pages<ApprovedTask>((start,end)=>db.rpc('accomplishment_draft',{staff_id:employeeId,from_date,to_date})
      .select('task_title,engagement_code,approved_on,completed_on').range(start,end)),
  })
  if (!allowed) return <Empty title="Accomplishments are available to the employee and authorized report viewers"/>
  return <section aria-label="Employee accomplishments" className="stack">
    <div className="actions">
      <Field label="Accomplishment month"><input type="month" aria-label="Accomplishment month" value={month}
        onChange={event=>{if (/^\d{4}-\d{2}$/.test(event.target.value) && day(event.target.value+'-01').isValid) setMonth(event.target.value)}}/></Field>
      {own && <Button asChild size="small"><Link to={'/reports?from='+from_date+'&through='+to_date}>Open my report</Link></Button>}
    </div>
    <p className="muted">Completed assignments and verified attendance visible to you.</p>
    <ErrorText issue={records.error}/>
    {records.isPending ? <Busy/> : records.isSuccess && (records.data.length ?
      <ul className="simple-list">{records.data.map((row,index)=><li key={index}>
        <div><strong>{row.task_title}</strong><small>{pretty(row.completed_on)}{row.engagement_code ? ' / '+row.engagement_code : ''}</small></div>
      </li>)}</ul> : <Empty title="No accomplishments visible for this month"/>)}
  </section>
}
