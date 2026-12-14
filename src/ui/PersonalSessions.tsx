import { useQuery } from '@tanstack/react-query'
import { Shield } from 'lucide-react'
import { useState } from 'react'
import { day,rpc,useAction } from '../data'
import { Busy,Button,Card,Dialog,Empty,ErrorText } from './controls'
import { personalAccountActivityKey } from './PersonalAccountActivity'

type PersonalSession={id:string;signed_in_at:string|null;last_refreshed_at:string|null;is_current:boolean}
const sessionTime=(value:string)=>day(value).toFormat('MMM d, yyyy, h:mm a')+' PHT'

export function PersonalSessions({userId}:{userId:string}) {
  const sessions=useQuery({
    queryKey:['personal-sessions',userId],
    queryFn:()=>rpc<PersonalSession[]>('list_personal_sessions'),
  })
  const [confirmation,setConfirmation]=useState<{target:string|null}|null>(null)
  const [result,setResult]=useState<number|null>(null)
  const revoke=useAction(async (target:string|null)=>{
    const count=await rpc<number>('revoke_personal_sessions',{target})
    setResult(count)
  },['personal-sessions',personalAccountActivityKey,'activity_logs'],()=>setConfirmation(null))
  const others=sessions.data?.some(session=>!session.is_current)
  const confirm=(target:string|null)=>{revoke.reset();setResult(null);setConfirmation({target})}
  return <Card title="Sign-in sessions" icon={Shield} description="Review your CIAS sign-ins and sign out of other sessions."
    action={others && <Button size="small" disabled={revoke.isPending} onClick={()=>confirm(null)}>Sign out other sessions</Button>}>
    <ErrorText issue={sessions.error}/>
    {result!==null && <p role="status">{result===0 ? 'Those sessions are already signed out.' :
      result===1 ? 'One session signed out.' : result+' sessions signed out.'}</p>}
    {sessions.isPending ? <Busy/> : sessions.isSuccess && (sessions.data.length ? <ul className="simple-list">
      {sessions.data.map(session=><li key={session.id}>
        <div><strong>{session.is_current ? 'Current session' : 'Other session'}</strong>
          {session.signed_in_at && <small>Signed in {sessionTime(session.signed_in_at)}</small>}
          {session.last_refreshed_at && <small>Last refreshed {sessionTime(session.last_refreshed_at)}</small>}
        </div>
        {!session.is_current && <Button size="small" disabled={revoke.isPending}
          onClick={()=>confirm(session.id)}>Sign out session</Button>}
      </li>)}
    </ul> : <Empty title="No sign-in sessions available"/>)}
    {confirmation && <Dialog title={confirmation.target ? 'Sign out this session?' : 'Sign out all other sessions?'}
      close={()=>{if (!revoke.isPending) setConfirmation(null)}}>
      <p>Your current session will stay signed in.</p>
      <ErrorText issue={revoke.error}/>
      <div className="dialog-actions">
        <Button disabled={revoke.isPending} onClick={()=>setConfirmation(null)}>Cancel</Button>
        <Button variant="danger" disabled={revoke.isPending} onClick={()=>revoke.mutate(confirmation.target)}>Confirm sign out</Button>
      </div>
    </Dialog>}
  </Card>
}
