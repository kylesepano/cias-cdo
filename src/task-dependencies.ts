import { useQuery } from '@tanstack/react-query'
import { pages } from './calendar-data'
import { db } from './data'

export type TaskDependency = {
  task_id:string; prerequisite_id:string; title:string; status:string; can_open:boolean
}

export function useTaskDependencies(project?:string|null) {
  return useQuery({
    queryKey:['task-dependencies',project],enabled:!!project,
    queryFn:()=>pages<TaskDependency>((start,end)=>db.rpc('project_task_dependencies',{project}).range(start,end)),
  })
}
