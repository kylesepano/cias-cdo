import { useQuery } from '@tanstack/react-query'
import { pages } from '../calendar-data'
import { db, pretty, rpc, useAction } from '../data'
import { useState } from 'react'
import { Busy, Button, Dialog, Empty, ErrorText } from './controls'

export const recurringTasksKey = 'recurring-tasks'
type Series = {
  id:string;title:string;frequency:string;next_on:string|null;last_on:string|null
  stopped_at:string|null;needs_attention:boolean
}

export function RecurringTasks({userId,close}:{userId:string;close:()=>void}) {
  const [confirm,setConfirm]=useState<string|null>(null)
  const schedules=useQuery({queryKey:[recurringTasksKey,userId],queryFn:()=>pages<Series>((start,last)=>
    db.from('task_series').select('id,title,frequency,next_on,last_on,stopped_at,needs_attention')
      .eq('creator_id',userId).order('first_on',{ascending:false}).order('id').range(start,last))})
  const stop=useAction((id:string)=>rpc('stop_recurring_task',{target:id}),[recurringTasksKey],()=>setConfirm(null))
  return <Dialog title="Recurring tasks" close={close}>
    <ErrorText issue={schedules.error || stop.error}/>
    {schedules.isPending ? <Busy/> : schedules.data?.length ? <ul className="simple-list">
      {schedules.data.map(item=><li key={item.id}>
        <div><strong>{item.title}</strong><small>{item.frequency[0].toUpperCase()+item.frequency.slice(1)}
          {item.last_on && ' through '+pretty(item.last_on)}</small>
          <small>{item.stopped_at ? 'Stopped' : item.needs_attention ? 'Needs attention. Check assignee, reviewer, and creator access, or stop this schedule.' :
            item.next_on ? 'Next task '+pretty(item.next_on) : 'Schedule complete'}</small>
        </div>
        {!item.stopped_at && item.next_on && (confirm===item.id ? <div className="actions">
          <Button size="small" onClick={()=>setConfirm(null)} disabled={stop.isPending}>Keep schedule</Button>
          <Button size="small" variant="danger" disabled={stop.isPending} onClick={()=>stop.mutate(item.id)}>Confirm stop</Button>
        </div> : <Button size="small" onClick={()=>setConfirm(item.id)} disabled={stop.isPending}>Stop schedule</Button>)}
      </li>)}
    </ul> : <Empty title="No recurring task schedules"/>}
  </Dialog>
}
