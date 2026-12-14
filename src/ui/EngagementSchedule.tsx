import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Flag } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AuditMilestone } from '../audit-milestones'
import { readEvents, readExceptions } from '../calendar-data'
import { day, now, pretty, type Engagement, type Task } from '../data'
import { expandEvents } from '../recurrence'
import { taskOpen } from '../workflows'
import { scheduleHref } from '../workspace-schedule'
import { Busy, Button, Card, Empty, ErrorText, Status } from './controls'

type Entry = {key:string; title:string; date:string; detail:string; time?:number; overdue?:boolean} & (
  {type:'Task deadline'; id:string; status:string} |
  {type:'Milestone'; id:string; completed:boolean} |
  {type:'Calendar event'; href:string} |
  {type:'Engagement date'}
)

export function EngagementSchedule({engagement,tasks,milestones,pending,failed,openTask,openMilestone}:{
  engagement:Engagement; tasks:Task[]; milestones:AuditMilestone[]; pending:boolean; failed:boolean
  openTask:(id:string)=>void; openMilestone:(id:string)=>void
}) {
  const [month,setMonth]=useState(()=>now().startOf('month').toISODate()!)
  const [overdueOnly,setOverdueOnly]=useState(false)
  const localMonth=day(month)
  const nextMonth=localMonth.plus({months:1})
  const through=nextMonth.toISODate()!
  const start=localMonth.toUTC().toISO()!, end=nextMonth.toUTC().toISO()!
  const today=now().toISODate()!
  const events=useQuery({
    queryKey:['calendar_events','engagement-schedule',engagement.id,start,end], enabled:!overdueOnly,
    queryFn:()=>readEvents(start,end,false,engagement.id),
  })
  const exceptions=useQuery({
    queryKey:['event_exceptions','engagement-schedule',engagement.id], enabled:!overdueOnly && !!events.data?.length,
    queryFn:()=>readExceptions(engagement.id),
  })
  const waitingForCalendar=!overdueOnly && (events.isPending || !!events.data?.length && exceptions.isPending)
  const calendarError=!overdueOnly && (events.error || (events.data?.length ? exceptions.error : null))
  const entries:Entry[]=[]
  const include=(date:string,overdue=false)=>overdueOnly ? overdue : date>=month && date<through
  for (const task of tasks) {
    if (!task.due_on) continue
    const overdue=taskOpen(task.status) && task.due_on<today
    if (include(task.due_on,overdue)) entries.push({key:'task-'+task.id,type:'Task deadline',id:task.id,
      title:task.title,date:task.due_on,detail:pretty(task.due_on),status:task.status,overdue})
  }
  for (const milestone of milestones) {
    const overdue=!milestone.completed_at && milestone.due_on<today
    if (include(milestone.due_on,overdue)) entries.push({key:'milestone-'+milestone.id,type:'Milestone',id:milestone.id,
      title:milestone.title,date:milestone.due_on,detail:pretty(milestone.due_on),completed:!!milestone.completed_at,overdue})
  }
  const plannedDates=[['start','Planned start',engagement.planned_start],['end','Target completion',engagement.planned_end]] as const
  for (const [key,title,date] of plannedDates) {
    if (date && include(date)) entries.push({key,type:'Engagement date',title,date,detail:pretty(date)})
  }
  if (!overdueOnly && !waitingForCalendar && !calendarError) {
    for (const event of expandEvents(events.data ?? [],exceptions.data ?? [],start,end)) {
      const date=day(event.start).toISODate()!
      entries.push({key:event.id,type:'Calendar event',href:scheduleHref(event),title:event.title,date,
        time:event.allDay ? undefined : Date.parse(event.start),
        detail:pretty(event.start)+' · '+(event.allDay ? 'All day' : day(event.start).toFormat('h:mm a'))})
    }
  }
  entries.sort((a,b)=>a.date.localeCompare(b.date) || (a.time ?? 0)-(b.time ?? 0) || a.title.localeCompare(b.title))

  return <Card className="full-span" title="Engagement schedule" icon={CalendarDays}>
    <div className="work-filters">
      <Button size="small" aria-label="Previous schedule month" disabled={overdueOnly}
        onClick={()=>setMonth(localMonth.minus({months:1}).toISODate()!)}><ChevronLeft size={16}/></Button>
      <strong aria-live="polite">{localMonth.toFormat('MMMM yyyy')}</strong>
      <Button size="small" aria-label="Next schedule month" disabled={overdueOnly}
        onClick={()=>setMonth(through)}><ChevronRight size={16}/></Button>
      <Button size="small" onClick={()=>{setMonth(now().startOf('month').toISODate()!);setOverdueOnly(false)}}>This month</Button>
      <Button size="small" aria-pressed={overdueOnly} variant={overdueOnly ? 'primary' : undefined}
        onClick={()=>setOverdueOnly(previous=>!previous)}>Overdue only</Button>
    </div>
    <ErrorText issue={calendarError || null}/>
    {pending || waitingForCalendar ? <Busy/> : entries.length ? <div className="record-list">
      {entries.map(entry=>{
        const Icon=entry.type==='Task deadline' ? ClipboardList : entry.type==='Milestone' ? Flag : CalendarDays
        const content=<>
          <span className="stat-icon mint"><Icon size={16}/></span>
          <div><strong>{entry.title}</strong><small>{entry.type} · {entry.detail}</small></div>
          {entry.overdue ? <span className="badge declined">Overdue</span> :
            entry.type==='Task deadline' ? <Status task status={entry.status}/> :
            entry.type==='Milestone' && <Status status={entry.completed ? 'completed' : 'planned'}/>}
          {entry.type!=='Engagement date' && <ChevronRight size={16}/>}
        </>
        if (entry.type==='Task deadline') return <button key={entry.key} type="button" className="record-row task-row"
          onClick={()=>openTask(entry.id)}>{content}</button>
        if (entry.type==='Milestone') return <button key={entry.key} type="button" className="record-row task-row"
          onClick={()=>openMilestone(entry.id)}>{content}</button>
        if (entry.type==='Calendar event') return <Link key={entry.key} className="record-row task-row" to={entry.href}>{content}</Link>
        return <div key={entry.key} className="record-row">{content}</div>
      })}
    </div> : !failed && !calendarError && <Empty title={overdueOnly ? 'No visible overdue deadlines' : 'No visible schedule entries this month'}/>}
  </Card>
}
