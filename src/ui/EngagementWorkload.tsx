import { useQuery } from '@tanstack/react-query'
import { ChevronRight, ClipboardList, UsersRound } from 'lucide-react'
import { pages } from '../calendar-data'
import { db, now, pretty, type Person, type Task } from '../data'
import { taskOpen } from '../workflows'
import { Avatar, Busy, Card, Empty, ErrorText, Status } from './controls'

type WorkloadTask = Pick<Task,'id'|'title'|'status'|'due_on'>
type Assignment = {user_id:string; tasks:WorkloadTask}

export function EngagementWorkload({engagementId,people,ready,openTask}:{
  engagementId:string; people:Person[]; ready:boolean; openTask:(id:string)=>void
}) {
  const assignments=useQuery({
    queryKey:['task_assignees','audit-workload',engagementId], enabled:ready && !!people.length,
    queryFn:()=>pages<Assignment>((start,end)=>db.from('task_assignees')
      .select('user_id,tasks!inner(id,title,status,due_on)').eq('tasks.engagement_id',engagementId)
      .order('task_id').order('user_id').range(start,end)),
  })
  const localNow=now()
  const today=localNow.toISODate()!, through=localNow.plus({days:7}).toISODate()!
  const byEmployee=new Map(people.map(person=>[person.id,[] as WorkloadTask[]]))
  for (const assignment of assignments.data ?? []) {
    if (taskOpen(assignment.tasks.status)) byEmployee.get(assignment.user_id)?.push(assignment.tasks)
  }
  return <Card title="Team workload" className="full-span" icon={UsersRound}
    description="Visible open assignments by team member. Due soon covers today through the next seven days.">
    <ErrorText issue={assignments.error}/>
    {ready && (people.length===0 ? <Empty title="No team members to display" icon={UsersRound}/> :
      assignments.isPending ? <Busy/> : assignments.isSuccess && <div className="workload-list">
        {people.map(person=>{
          const tasks=byEmployee.get(person.id)!
          tasks.sort((a,b)=>Number(!a.due_on)-Number(!b.due_on)
            || (a.due_on ?? '').localeCompare(b.due_on ?? '') || a.title.localeCompare(b.title))
          const overdue=tasks.filter(task=>task.due_on && task.due_on<today).length
          const dueSoon=tasks.filter(task=>task.due_on && task.due_on>=today && task.due_on<=through).length
          return <details key={person.id} className="workload-member">
            <summary>
              <Avatar name={person.full_name}/>
              <strong>{person.full_name}</strong>
              <span className="workload-counts">
                <span className="badge">{tasks.length} open</span>
                <span className={dueSoon ? 'badge pending' : 'badge'}>{dueSoon} due soon</span>
                <span className={overdue ? 'badge declined' : 'badge'}>{overdue} overdue</span>
              </span>
              <ChevronRight size={16} aria-hidden="true"/>
            </summary>
            {tasks.length ? <div className="record-list">{tasks.map(task=>
              <button type="button" className="record-row task-row" key={task.id} onClick={()=>openTask(task.id)}>
                <span className="stat-icon mint"><ClipboardList size={16}/></span>
                <div><strong>{task.title}</strong><small>{task.due_on ? 'Due '+pretty(task.due_on) : 'No due date'}</small></div>
                <Status task status={task.status}/><ChevronRight size={16}/>
              </button>)}</div> : <Empty title="No visible open assignments" icon={ClipboardList}/>}
          </details>
        })}
      </div>)}
  </Card>
}
