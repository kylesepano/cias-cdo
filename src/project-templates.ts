import { useQuery } from '@tanstack/react-query'
import { pages } from './calendar-data'
import { db } from './data'

export type ProjectTemplate = {
  id:string; name:string; description:string; duration_days:number|null
  activities:{review:boolean}[]; milestones:unknown[]
}

export const useProjectTemplates = (userId:string, enabled=true) => useQuery({
  queryKey:['project-templates',userId],enabled,
  queryFn:()=>pages<ProjectTemplate>((first,last)=>db.from('project_templates')
    .select('id,name,description,duration_days,activities,milestones')
    .eq('owner_id',userId).is('archived_at',null).order('name').order('id').range(first,last)),
})
