import { useQuery } from '@tanstack/react-query'
import { db, statusNames, unwrap } from './data'

export const taskStages=['assigned','todo','in_progress','submitted','under_review','needs_revision','completed','on_hold','cancelled']
export const projectStages=['planning','todo','in_progress','under_review','on_hold','completed','cancelled']
const projectNames:Record<string,string>={planning:'Planning',todo:'Not started',in_progress:'In progress',under_review:'Under review',
  on_hold:'On hold',completed:'Completed',cancelled:'Cancelled'}

export type WorkflowSettings = {
  task_labels:Record<string,string>; project_labels:Record<string,string>
  initial_task_status:string; updated_at:string
}

export const useWorkflowSettings = () => useQuery({
  queryKey:['workflow-settings'],
  queryFn:()=>unwrap<WorkflowSettings>(db.from('workflow_settings').select('*').single()),
  staleTime:60_000,
})

export function workflowName(scope:'task'|'project',stage:string,settings?:WorkflowSettings) {
  return (scope==='task' ? settings?.task_labels[stage] ?? statusNames[stage] : settings?.project_labels[stage] ?? projectNames[stage]) ?? stage
}

export const taskOpen=(status:string)=>status!=='completed' && status!=='cancelled'
export const taskInReview=(status:string)=>status==='submitted' || status==='under_review'
