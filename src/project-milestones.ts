import { useQuery } from '@tanstack/react-query'
import { pages } from './calendar-data'
import { day, db } from './data'

export type Milestone = {
  id: string; title: string; description: string; due_on: string
  completed_at: string | null; updated_at: string
}

export type ProjectMilestone = Milestone & {project_id:string}

export function useProjectMilestones(projectId?: string, range?: [string,string]) {
  const first = range && day(range[0]).toISODate()!
  const end = range && day(range[1]).toISODate()!
  return useQuery({
    queryKey: ['project_milestones',projectId,first,end],
    queryFn: () => pages<ProjectMilestone>((start, last) => {
      const query = db.from('project_milestones').select('*')
      if (projectId) query.eq('project_id',projectId)
      if (first && end) query.gte('due_on',first).lt('due_on',end)
      return query.order('due_on').order('id').range(start,last)
    }),
  })
}
