import { useQuery } from '@tanstack/react-query'
import { pages } from './calendar-data'
import { can, db, type Engagement, type Profile } from './data'

export type AuditPhase = {id:string;name:string;sort_order:number;active:boolean;updated_at:string}
export const auditPhasesKey='audit-phase-catalog'
export const useAuditPhases=()=>useQuery({
  queryKey:[auditPhasesKey],
  queryFn:()=>pages<AuditPhase>((first,last)=>db.from('audit_phase_catalog').select('*').order('sort_order').order('name').order('id').range(first,last)),
})
export const canEditEngagementPhase=(user:Profile, engagement:Engagement)=>
  can(user,'engagement:create') && [engagement.creator_id,engagement.lead_id].includes(user.id)
