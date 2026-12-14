import { useQuery } from '@tanstack/react-query'
import { db, rpc, unwrap, useAction, values, type Task } from '../data'
import { Busy, Button, ErrorText, Field } from './controls'

const effortKey = 'task-actual-effort'

export function EffortInput({name,minutes}:{name:string;minutes?:number|null}) {
  return <input name={name} type="number" min={0} max={60000} step={1} defaultValue={minutes ?? ''}/>
}

function optionalMinutes(value:string) {
  return value.trim()==='' ? null : Number(value)
}

export function TaskEffort({task,userId,assigned,canEstimate}:{
  task:Task;userId:string;assigned:boolean;canEstimate:boolean
}) {
  const actual=useQuery({
    queryKey:[effortKey,task.id,userId],enabled:assigned,
    queryFn:()=>unwrap<{minutes:number}|null>(db.from('task_actual_effort').select('minutes')
      .eq('task_id',task.id).eq('user_id',userId).maybeSingle()),
  })
  const estimate=useAction((minutes:number|null)=>rpc('set_task_estimate',{
    target:task.id,estimate:minutes,expected_estimate:task.estimated_minutes ?? null,
  }),['tasks','project-activities'])
  const record=useAction((minutes:number|null)=>rpc('save_task_actual_effort',{
    target:task.id,actual_minutes:minutes,
  }),[effortKey])
  return <section className="stack" aria-label="Task effort">
    <h3>Effort</h3>
    {canEstimate ? <form className="actions" key={task.estimated_minutes ?? 'empty'} onSubmit={event=>{
      event.preventDefault()
      estimate.mutate(optionalMinutes(values(event.currentTarget).estimate))
    }}>
      <Field label="Estimated effort (minutes)"><EffortInput name="estimate" minutes={task.estimated_minutes}/></Field>
      <Button type="submit" disabled={estimate.isPending}>Save estimate</Button>
    </form> : <p>Estimated effort {task.estimated_minutes==null ? 'is unset' : 'is '+task.estimated_minutes+' min'}</p>}
    {assigned && (actual.isPending ? <Busy/> : actual.isSuccess && <form className="stack" key={actual.data?.minutes ?? 'empty'} onSubmit={event=>{
      event.preventDefault()
      record.mutate(optionalMinutes(values(event.currentTarget).actual))
    }}>
      <p className="muted">Recording actual effort is optional and private. Clear the field and save to remove your entry.</p>
      <div className="actions">
        <Field label="My actual effort (minutes)"><EffortInput name="actual" minutes={actual.data?.minutes}/></Field>
        <Button type="submit" disabled={record.isPending}>Save actual effort</Button>
      </div>
    </form>)}
    <ErrorText issue={actual.error || estimate.error || record.error}/>
    {estimate.isSuccess && <small role="status">Estimate saved.</small>}
    {record.isSuccess && <small role="status">Actual effort saved.</small>}
  </section>
}
