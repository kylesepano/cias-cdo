import { useQuery } from '@tanstack/react-query'
import { pages } from './calendar-data'
import { day, db } from './data'
import type { Milestone } from './project-milestones'

export type AuditMilestone = Milestone & {engagement_id:string}

export function useAuditMilestones(engagementId?:string, range?:[string,string], enabled=true) {
  const first=range && day(range[0]).toISODate()!
  const end=range && day(range[1]).toISODate()!
  return useQuery({
    queryKey:['audit_milestones',engagementId,first,end],enabled,
    queryFn:()=>pages<AuditMilestone>((start,last)=>{
      const query=db.from('audit_milestones').select('*')
      if (engagementId) query.eq('engagement_id',engagementId)
      if (first && end) query.gte('due_on',first).lt('due_on',end)
      return query.order('due_on').order('id').range(start,last)
    }),
  })
}
