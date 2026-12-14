import { useQuery } from '@tanstack/react-query'
import { pages, useEvents, useExceptions } from './calendar-data'
import { calendarDateWindow, type CalendarDateFilter } from './calendar-range'
import { day, db, type Engagement, type Task, ZONE } from './data'
import type { AuditMilestone } from './audit-milestones'
import type { ProjectMilestone } from './project-milestones'
import { expandEvents, type Category, type Occurrence } from './recurrence'
import { taskOpen } from './workflows'

export const scheduleCategories: Category[] = [
  { id: 'task-deadline', name: 'Task deadlines', color: '#785798', description: '', icon: 'calendar', sort_order: 100 },
  { id: 'project-target', name: 'Project target dates', color: '#23635a', description: '', icon: 'calendar', sort_order: 101 },
  { id: 'project-milestone', name: 'Project milestones', color: '#836026', description: '', icon: 'flag', sort_order: 103 },
  { id: 'audit-milestone', name: 'Audit milestones', color: '#9b5233', description: '', icon: 'flag', sort_order: 104 },
  { id: 'audit-target', name: 'Audit target dates', color: '#8a4c3b', description: '', icon: 'calendar', sort_order: 102 },
]

export const useAssignedTasks = (userId: string, viewerId=userId) => useQuery({
  queryKey: ['tasks', 'assigned', userId,viewerId],
  queryFn: async () => {
    const rows = await pages<{ tasks: Task }>((start, end) => db.from('task_assignees')
      .select('tasks!inner(*)').eq('user_id', userId).order('task_id').range(start, end))
    return rows.map(row => row.tasks)
  },
})

export function useEmployeeSchedule(employeeId:string,viewerId:string,range:CalendarDateFilter,upcoming=false) {
  const [from,to]=calendarDateWindow(range)
  const events=useEvents(from,to), exceptions=useExceptions()
  const assignments=useAssignedTasks(employeeId,viewerId)
  const invitations=useQuery({
    queryKey:['event_attendees','profile-schedule',viewerId,employeeId],
    queryFn:()=>pages<{event_id:string}>((first,last)=>db.from('event_attendees').select('event_id')
      .eq('user_id',employeeId).order('event_id').range(first,last)),
  })
  const invited=new Set(invitations.data?.map(row=>row.event_id))
  const personal=(events.data ?? []).filter(event=>event.owner_id===employeeId || invited.has(event.id))
  const tasks=(assignments.data ?? []).filter(task=>upcoming ? taskOpen(task.status) : task.status!=='cancelled')
  return {
    items:[...expandEvents(personal,exceptions.data ?? [],from,to),...sourceSchedule(tasks,[],from,to)]
      .sort((a,b)=>Date.parse(a.start)-Date.parse(b.start) || a.title.localeCompare(b.title)),
    error:events.error || exceptions.error || assignments.error || invitations.error,
    pending:events.isPending || exceptions.isPending || assignments.isPending || invitations.isPending,
  }
}

export const useMemberWorkspaces = (userId: string, viewerId=userId) => useQuery({
  queryKey: ['audit_engagements', 'member', userId,viewerId],
  queryFn: async () => {
    const rows = await pages<{ audit_engagements: Engagement }>((start, end) => db.from('audit_engagement_members')
      .select('audit_engagements!inner(*)').eq('user_id', userId).order('engagement_id').range(start, end))
    return rows.map(row => row.audit_engagements)
  },
})

export function sourceSchedule(tasks: Task[], workspaces: Engagement[], from: string, to: string, milestones: ProjectMilestone[] = [], auditMilestones:AuditMilestone[] = []): Occurrence[] {
  const first = day(from).toISODate()!, end = day(to).toISODate()!
  const items: Occurrence[] = []
  function add(id: string, category: string, title: string, date: string | null, workspace: string | null) {
    if (!date || date < first || date >= end) return
    const start = day(date).toUTC().toISO()!, finish = day(date).plus({ days: 1 }).toUTC().toISO()!
    const event = {
      id, title, category_id: category, engagement_id: workspace, starts_at: start, ends_at: finish, all_day: true,
      description: '', location: '', meeting_url: null, timezone: ZONE, rrule: null,
      visibility: 'personal', owner_id: null, managed_leave: false,
    }
    items.push({ id, title, start, end: finish, original: start, allDay: true, event })
  }
  for (const task of tasks) {
    add('task-' + task.id, 'task-deadline', 'Task due · ' + task.title, task.due_on, task.engagement_id)
  }
  const archived=new Set(workspaces.filter(workspace=>workspace.archived_at).map(workspace=>workspace.id))
  for (const workspace of workspaces) {
    if (archived.has(workspace.id)) continue
    const project = workspace.kind === 'project'
    add((project ? 'project-' : 'audit-') + workspace.id, project ? 'project-target' : 'audit-target',
      (project ? 'Project target · ' : 'Audit target · ') + workspace.title, workspace.planned_end, workspace.id)
  }
  for (const milestone of milestones) {
    if (archived.has(milestone.project_id)) continue
    add('milestone-' + milestone.id, 'project-milestone',
      'Milestone: ' + milestone.title + (milestone.completed_at ? ' (completed)' : ''), milestone.due_on, milestone.project_id)
  }
  for (const milestone of auditMilestones) {
    add('audit-milestone-' + milestone.id,'audit-milestone',
      'Audit milestone: '+milestone.title+(milestone.completed_at ? ' (completed)' : ''),milestone.due_on,milestone.engagement_id)
  }
  return items
}

export function scheduleHref(item: Occurrence) {
  const { id } = item.event
  if (id.startsWith('task-')) return '/tasks?task=' + id.slice(5)
  if (id.startsWith('milestone-')) return '/projects/' + item.event.engagement_id + '?milestone=' + id.slice(10)
  if (id.startsWith('project-')) return '/projects/' + id.slice(8)
  if (id.startsWith('audit-milestone-')) return '/engagements/' + item.event.engagement_id + '?milestone=' + id.slice('audit-milestone-'.length)
  if (id.startsWith('audit-')) return '/engagements/' + id.slice(6)
  return '/?event=' + encodeURIComponent(id) + '&occurrence=' + Date.parse(item.original) / 1000
}
