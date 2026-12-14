import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { pretty } from '../data'
import { useAssignedTasks, useMemberWorkspaces } from '../workspace-schedule'
import { workflowName, useWorkflowSettings } from '../workflows'
import { Busy, Button, Empty, ErrorText, Status } from './controls'

export const profileWorkTabs = [
  ['overview','Overview'],['tasks','Assigned tasks'],['projects','Projects'],['audits','Audit engagements'],['schedule','Schedule'],['accomplishments','Accomplishments'],['leave','Leave history'],['training','Training & certificates'],['history','Activity history'],
] as const
export type ProfileWorkTab = typeof profileWorkTabs[number][0]

export function EmployeeWork({employeeId,viewerId,tab}:{employeeId:string;viewerId:string;tab:'tasks'|'projects'|'audits'}) {
  return tab==='tasks' ? <EmployeeTasks employeeId={employeeId} viewerId={viewerId}/> :
    <EmployeeWorkspaces key={tab} employeeId={employeeId} viewerId={viewerId} tab={tab}/>
}

const pageSize=15

function EmployeeTasks({employeeId,viewerId}:{employeeId:string;viewerId:string}) {
  const tasks=useAssignedTasks(employeeId,viewerId)
  const [limit,setLimit]=useState(pageSize)
  const rows=[...(tasks.data ?? [])].sort((a,b)=>(a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.title.localeCompare(b.title))
  return <section aria-label="Assigned tasks">
    <ErrorText issue={tasks.error}/>
    {tasks.isPending ? <Busy/> : tasks.isSuccess && (rows.length ? <>
      <div className="record-list">{rows.slice(0,limit).map(task=><Link key={task.id} className="record-row" to={'/tasks?task='+task.id}>
        <div><strong>{task.title}</strong><small>{task.due_on ? 'Due '+pretty(task.due_on) : 'No due date'}</small></div>
        <Status task status={task.status}/><ChevronRight size={16}/>
      </Link>)}</div>
      {rows.length>limit && <Button onClick={()=>setLimit(limit+pageSize)}>Show more tasks</Button>}
    </> : <Empty title="No assigned tasks visible"/>)}
  </section>
}

function EmployeeWorkspaces({employeeId,viewerId,tab}:{employeeId:string;viewerId:string;tab:'projects'|'audits'}) {
  const workspaces=useMemberWorkspaces(employeeId,viewerId)
  const settings=useWorkflowSettings()
  const [limit,setLimit]=useState(pageSize)
  const projects=tab==='projects'
  const rows=(workspaces.data ?? []).filter(item=>item.kind===(projects ? 'project' : 'audit'))
    .sort((a,b)=>Number(!!a.archived_at)-Number(!!b.archived_at) || a.title.localeCompare(b.title))
  return <section aria-label={projects ? 'Projects' : 'Audit engagements'}>
    <ErrorText issue={workspaces.error}/>
    {workspaces.isPending ? <Busy/> : workspaces.isSuccess && (rows.length ? <>
      <div className="record-list">{rows.slice(0,limit).map(item=><Link key={item.id} className="record-row"
        to={(projects ? '/projects/' : '/engagements/')+item.id}>
        <div><strong>{item.title}</strong>
          {!projects && item.audited_office && <small>{item.audited_office}</small>}
          {item.planned_end && <small>Target {pretty(item.planned_end)}</small>}
        </div>
        {item.archived_at ? <span className="badge">Archived</span> : item.workflow_status &&
          <span className="badge">{workflowName('project',item.workflow_status,settings.data)}</span>}
        <ChevronRight size={16}/>
      </Link>)}</div>
      {rows.length>limit && <Button onClick={()=>setLimit(limit+pageSize)}>Show more {projects ? 'projects' : 'engagements'}</Button>}
    </> : <Empty title={projects ? 'No projects visible' : 'No audit engagements visible'}/>)}
  </section>
}
