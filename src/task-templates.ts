import { useQuery } from '@tanstack/react-query'
import { pages } from './calendar-data'
import { db } from './data'

export type TaskTemplate = {
  id:string; name:string; title:string; description:string; priority:string; duration_days:number|null
}

export const taskTemplateKey = 'task-templates'
export const useTaskTemplates = (userId:string, enabled:boolean) => useQuery({
  queryKey:[taskTemplateKey,userId],enabled,
  queryFn:()=>pages<TaskTemplate>((first,last)=>db.from('task_templates')
    .select('id,name,title,description,priority,duration_days')
    .eq('owner_id',userId).is('archived_at',null).order('name').order('id').range(first,last)),
})
