import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { calendarDateFilter } from '../calendar-range'
import { can, day, db, now, unwrap, values, type Profile } from '../data'
import { useWorkflowSettings, workflowName } from '../workflows'
import { Busy, Button, Empty, ErrorText, Field } from './controls'

const kinds = [
  ['task','Tasks'],['workspace','Projects and audits'],['calendar','Calendar'],['profile','Profile records'],
] as const
type Kind = typeof kinds[number][0]
type Entry = {entry_key:string;item_kind:Kind;title:string;action:string;happened_at:string;href:string|null}
const pageSize=15

export function EmployeeActivityHistory({employeeId,viewer}:{employeeId:string;viewer:Profile}) {
  const [range,setRange]=useState(()=>({first:now().startOf('month').toISODate()!,last:now().endOf('month').toISODate()!}))
  const [category,setCategory]=useState('')
  const [invalid,setInvalid]=useState(false)
  const [limit,setLimit]=useState(pageSize)
  const workflow=useWorkflowSettings()
  const history=useQuery({
    queryKey:['employee-activity-history',viewer.id,employeeId,range.first,range.last,category,limit],
    queryFn:()=>unwrap<Entry[]>(db.rpc('employee_activity_history',{
      employee:employeeId,from_date:range.first,through_date:range.last,category:category || null,
    }).range(0,limit)),
  })
  const rows=history.data?.slice(0,limit) ?? []
  return <section className="stack" aria-label="Employee activity history">
    <form className="form-grid" onSubmit={event=>{
      event.preventDefault()
      const dates=values(event.currentTarget)
      const next=calendarDateFilter(dates.first,dates.last)
      setInvalid(!next)
      if (next) {setRange(next);setLimit(pageSize)}
    }}>
      <Field label="Activity from"><input type="date" name="first" required defaultValue={range.first}/></Field>
      <Field label="Activity through"><input type="date" name="last" required defaultValue={range.last}/></Field>
      <div className="actions wide"><Button type="submit">Apply activity dates</Button>
        <select aria-label="Activity category" value={category} onChange={event=>{setCategory(event.target.value);setLimit(pageSize)}}>
          <option value="">All activity</option>
          {kinds.filter(([id])=>id!=='profile' || employeeId===viewer.id || can(viewer,'directory:edit'))
            .map(([id,label])=><option key={id} value={id}>{label}</option>)}
        </select></div>
      {invalid && <p className="error wide" role="alert">Choose a valid range of up to 366 days.</p>}
    </form>
    <ErrorText issue={history.error}/>
    {history.isPending ? <Busy/> : history.isSuccess && (rows.length ? <>
      <ul className="simple-list">{rows.map(entry=><li key={entry.entry_key}>
        <div>{entry.href ? <Link className="text-link" to={entry.href}>{entry.title} <ChevronRight size={14}/></Link> : <strong>{entry.title}</strong>}
          <small>{entry.item_kind==='task' ? workflowName('task',entry.action,workflow.data) : entry.action[0].toUpperCase()+entry.action.slice(1)}
            {' / '+day(entry.happened_at).toFormat('MMM d, yyyy, h:mm a')}</small>
        </div>
      </li>)}</ul>
      {(history.data?.length ?? 0)>limit && <Button onClick={()=>setLimit(limit+pageSize)}>Show more activity</Button>}
    </> : <Empty title="No activity visible for this period"/>)}
  </section>
}
