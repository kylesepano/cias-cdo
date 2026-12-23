import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { rpc } from '../data'
import { Button, Card, Dialog, ErrorText, Field } from './controls'

const resetOptions = {
  inventory:{name:'Inventory',description:'Delete every inventory category, supply, stock balance, stock movement and employee issuance record, equipment record (including returned equipment), and equipment maintenance history.'},
  leave:{name:'Leave',description:'Delete leave requests, decisions, balances, credit history, and linked calendar entries. Leave types remain available.'},
  calendar:{name:'Calendar',description:'Delete saved calendar events, recurring schedules, reminders, and attendance records. Leave entries, birthdays, and work deadlines stay on the calendar.'},
  all:{name:'All workspace data',description:'Delete Inventory (including stock/issuance and equipment maintenance history), Leave, saved Calendar events, projects, audits, tasks, messages, announcements, reports, training records, overtime, the shared Simulator, and notifications. Staff accounts, the employee directory, office settings, and Knowledge Repository files and acknowledgments remain available.'},
} as const
type ResetScope = keyof typeof resetOptions
const confirmationText='DELETE DATA'

export function WorkspaceDataReset() {
  const cache=useQueryClient()
  const [scope,setScope]=useState<ResetScope|null>(null)
  const [confirmation,setConfirmation]=useState('')
  const [completed,setCompleted]=useState<ResetScope|null>(null)
  const reset=useMutation({
    mutationFn:({scope,confirmation}:{scope:ResetScope;confirmation:string})=>
      rpc('reset_workspace_data',{reset_scope:scope,confirmation}),
    onSuccess:async (_result,{scope})=>{
      await cache.invalidateQueries()
      setScope(null)
      setCompleted(scope)
    },
  })

  return <Card title="Reset workspace data" icon={Trash2} description="Permanently clear records after testing.">
    {completed && <p className="badge completed" role="status">{resetOptions[completed].name} reset completed.</p>}
    <ul className="simple-list">
      {(Object.keys(resetOptions) as ResetScope[]).map(key=><li key={key}>
        <div><strong>{resetOptions[key].name}</strong><small>{resetOptions[key].description}</small></div>
        <Button variant="danger" size="small" onClick={()=>{
          reset.reset()
          setCompleted(null)
          setConfirmation('')
          setScope(key)
        }}>Reset {resetOptions[key].name.toLowerCase()}</Button>
      </li>)}
    </ul>
    {scope && <Dialog title={`Reset ${resetOptions[scope].name.toLowerCase()}?`} close={()=>{if (!reset.isPending) setScope(null)}}>
      <form className="stack" onSubmit={event=>{
        event.preventDefault()
        if (confirmation===confirmationText && !reset.isPending) reset.mutate({scope,confirmation})
      }}>
        <p>{resetOptions[scope].description} This action is permanent.</p>
        <Field label="Type DELETE DATA to confirm"><input value={confirmation} disabled={reset.isPending}
          autoComplete="off" onChange={event=>setConfirmation(event.target.value)}/></Field>
        <ErrorText issue={reset.error}/>
        <div className="dialog-actions">
          <Button disabled={reset.isPending} onClick={()=>setScope(null)}>Cancel</Button>
          <Button variant="danger" type="submit" disabled={reset.isPending || confirmation!==confirmationText}>
            {reset.isPending ? 'Resetting…' : 'Permanently reset data'}
          </Button>
        </div>
      </form>
    </Dialog>}
  </Card>
}
