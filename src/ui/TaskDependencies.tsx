import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { db, rpc, useAction } from '../data'
import type { TaskDependency } from '../task-dependencies'
import { Button, ErrorText, Field, Status } from './controls'

export function TaskDependencies({taskId,project,items,editable,open}:{
  taskId:string;project:string;items:TaskDependency[];editable:boolean;open:(id:string)=>void
}) {
  const [selected,setSelected] = useState('')
  const activities = useQuery({
    queryKey:['dependency-candidates',project],enabled:editable,
    queryFn:()=>pages<{id:string;title:string}>((a,b)=>db.rpc('project_activities',{project_id:project}).range(a,b)),
  })
  const save = useAction(({prerequisite,remove}:{prerequisite:string;remove:boolean})=>
    rpc('set_task_dependency',{target:taskId,prerequisite,remove}),['task-dependencies'],()=>setSelected(''))
  const candidates = activities.data?.filter(item=>item.id!==taskId && !items.some(row=>row.prerequisite_id===item.id)) ?? []
  return <section className="stack" aria-label="Dependencies">
    <h3>Dependencies</h3>
    {items.some(item=>item.status!=='completed') && <p role="status"><strong>Blocked.</strong> Complete the prerequisite activities to continue.</p>}
    {items.length ? <ul className="simple-list">{items.map(item=><li key={item.prerequisite_id}>
      <div>{item.can_open ? <Button variant="ghost" onClick={()=>open(item.prerequisite_id)}>{item.title}</Button> : <strong>{item.title}</strong>}</div>
      <Status task status={item.status}/>
      {editable && <Button size="small" disabled={save.isPending} aria-label={'Remove dependency on '+item.title}
        onClick={()=>save.mutate({prerequisite:item.prerequisite_id,remove:true})}>Remove</Button>}
    </li>)}</ul> : <p className="muted">No prerequisite activities.</p>}
    {editable && <div className="actions">
      <Field label="Prerequisite activity"><select value={selected} onChange={event=>setSelected(event.target.value)} disabled={activities.isPending || save.isPending}>
        <option value="">{candidates.length ? 'Choose an activity' : 'No other activities available'}</option>
        {candidates.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select></Field>
      <Button disabled={!selected || save.isPending} onClick={()=>save.mutate({prerequisite:selected,remove:false})}>Add dependency</Button>
    </div>}
    <ErrorText issue={activities.error || save.error}/>
  </section>
}
