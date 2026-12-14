import { useQuery } from '@tanstack/react-query'
import { canEditEngagementPhase, useAuditPhases } from '../audit-phases'
import { db, pretty, rpc, unwrap, useAction, type Engagement, type Person, type Profile } from '../data'
import { Busy, Card, Empty, ErrorText, Field } from './controls'

export function EngagementPhase({engagement,user,people}:{engagement:Engagement;user:Profile;people:Person[]}) {
  const phases=useAuditPhases()
  const history=useQuery({
    queryKey:['engagement-phase-history',engagement.id,user.id],
    queryFn:()=>unwrap<{id:number;phase_name:string|null;changed_at:string;actor_id:string|null}[]>(
      db.rpc('engagement_phase_history',{target:engagement.id}).order('id',{ascending:false}).limit(20)),
  })
  const change=useAction((phase:string)=>rpc('set_engagement_phase',{
    target:engagement.id,next_phase:phase || null,expected_revision:engagement.phase_revision ?? 0,
  }),['audit_engagements','engagement-phase-history','activity_logs'])
  const current=phases.data?.find(phase=>phase.id===engagement.phase_id)
  return <Card title="Audit phase" className="full-span">
    <div className="stack">
      <ErrorText issue={phases.error || history.error || change.error}/>
      {phases.isPending ? <Busy/> : phases.isSuccess && (canEditEngagementPhase(user,engagement) ?
        <Field label="Current audit phase"><select aria-label="Current audit phase" value={engagement.phase_id ?? ''} disabled={change.isPending}
          onChange={event=>change.mutate(event.target.value)}>
          <option value="">Unassigned</option>
          {phases.data.filter(phase=>phase.active || phase.id===engagement.phase_id).map(phase=>
            <option key={phase.id} value={phase.id} disabled={!phase.active}>{phase.name}{!phase.active && ' (archived)'}</option>)}
        </select></Field> : <p>{current?.name ?? 'Unassigned'}{current && !current.active && ' (archived)'}</p>)}
      {phases.isSuccess && !phases.data.some(phase=>phase.active) && <p className="muted">An administrator can configure phases in Administration.</p>}
      {change.isSuccess && <p role="status">Audit phase updated.</p>}
      <h3>Phase history</h3>
      {history.isPending ? <Busy/> : history.isSuccess && (history.data.length ? <ul className="simple-list">{history.data.map(entry=><li key={entry.id}>
        <div><strong>{entry.phase_name ?? 'Phase cleared'}</strong><small>{pretty(entry.changed_at)}
          {' / '+(people.find(person=>person.id===entry.actor_id)?.full_name ?? 'Former employee')}</small></div>
      </li>)}</ul> : <Empty title="No phase changes recorded"/>)}
    </div>
  </Card>
}
