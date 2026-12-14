import { useQuery } from '@tanstack/react-query'
import type { ReportPeriod } from '../accomplishments'
import { pages } from '../calendar-data'
import { day,db } from '../data'
import { Busy,ErrorText } from './controls'

const actions={
  submitted:'Submitted',reviewer_assigned:'Reviewer assigned',reviewer_changed:'Reviewer changed',
  review_started:'Review started',returned:'Returned for revision',resubmitted:'Resubmitted',approved:'Approved',
}
type HistoryEntry={revision:number;action:keyof typeof actions;actor_name:string;reviewer_name:string|null;occurred_at:string}

export const accomplishmentHistoryKey=(ownerId:string,period:ReportPeriod)=>['accomplishment-history',ownerId,period] as const

export function AccomplishmentHistory({ownerId,viewerId,period}:{ownerId:string;viewerId:string;period:ReportPeriod}) {
  const history=useQuery({
    queryKey:[...accomplishmentHistoryKey(ownerId,period),viewerId],gcTime:0,
    queryFn:()=>pages<HistoryEntry>((first,last)=>db.from('accomplishment_workflow_history')
      .select('revision,action,actor_name,reviewer_name,occurred_at').eq('owner_id',ownerId)
      .eq('period_start',period.from_date).eq('period_end',period.to_date)
      .order('revision',{ascending:false}).range(first,last)),
  })
  return <section className="stack" aria-label="Report workflow history">
    <h3>Workflow history</h3>
    <ErrorText issue={history.error}/>
    {history.isPending ? <Busy/> : history.isSuccess && (history.data.length ? <ol className="simple-list">
      {history.data.map(event=><li key={event.revision}><div className="preserve">
        <strong>{actions[event.action]}{event.reviewer_name && ' · '+event.reviewer_name}</strong>
        <small>{event.actor_name} · <time dateTime={event.occurred_at}>{day(event.occurred_at).toFormat('MMM d, yyyy, h:mm a')} PHT</time></small>
      </div></li>)}
    </ol> : <p className="muted">No workflow changes have been recorded for this report.</p>)}
  </section>
}
