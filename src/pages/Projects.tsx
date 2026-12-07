import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, CalendarDays, CircleCheck, ClipboardList, FolderOpen, Plus, Search, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { pages } from '../calendar-data'
import { can, day, db, now, pretty, rpc, statusNames, unwrap, useDirectory, values, type Engagement, type Person, type Profile } from '../data'
import { Avatar, Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle, StaffPicker, Status } from '../ui/controls'
import { TaskDetails, TaskEditor } from './Work'

type ProjectActivity = {
  id: string; engagement_id: string; title: string; status: string; priority: string
  starts_on: string | null; due_on: string | null; work_completed_on: string | null
  assignees: string[]; can_open: boolean
}
const stages = ['completed', 'submitted', 'in_progress', 'needs_revision', 'todo']
const useProjectActivities = (id?: string) => useQuery({
  queryKey: ['project-activities', id],
  queryFn: () => pages<ProjectActivity>((start, end) => db.rpc('project_activities', id ? { project_id: id } : {}).range(start, end)),
  refetchInterval: 30_000,
})
const memberName = (people: Person[], id: string) => people.find(person => person.id === id)?.full_name ?? 'Former employee'
const dates = (start: string | null, end: string | null) => start && end
  ? pretty(start) + ' – ' + pretty(end)
  : start ? 'Starts ' + pretty(start) : end ? 'Due ' + pretty(end) : 'No dates set'
const overdue = (activity: ProjectActivity, today: string) =>
  activity.status !== 'completed' && !!activity.due_on && activity.due_on < today

function progressFor(activities: ProjectActivity[]) {
  const counts = Object.fromEntries(stages.map(stage => [stage, 0]))
  for (const activity of activities) counts[activity.status]++
  const total = activities.length
  const completed = counts.completed
  return {
    counts, total, completed, percent: total ? Math.round(completed / total * 100) : 0,
    status: total && completed === total ? 'Completed' : counts.todo === total ? 'Not started' : 'In progress',
  }
}

function ProjectProgress({ progress }: { progress: ReturnType<typeof progressFor> }) {
  return <div className="project-progress">
    <div><span>{progress.completed} of {progress.total} {progress.total === 1 ? 'activity' : 'activities'} complete</span><strong>{progress.percent}%</strong></div>
    <div className="project-progress-track" role="progressbar" aria-label="Completed activities" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
      <span className="completed" style={{ width: progress.percent + '%' }}/>
    </div>
  </div>
}

export function Projects({ user }: { user: Profile }) {
  const [search, setSearch] = useState('')
  const [add, setAdd] = useState(false)
  const projects = useQuery({ queryKey: ['audit_engagements', 'projects'], queryFn: () =>
    pages<Engagement>((start, end) => db.from('audit_engagements').select('*').order('created_at', { ascending: false }).order('id').range(start, end)) })
  const activities = useProjectActivities()
  const staff = useDirectory()
  const people = staff.data ?? []
  const grouped = new Map<string, ProjectActivity[]>()
  for (const activity of activities.data ?? []) {
    const group = grouped.get(activity.engagement_id) ?? []
    group.push(activity)
    grouped.set(activity.engagement_id, group)
  }
  const filtered = projects.data?.filter(project => [project.title, project.description, memberName(people, project.lead_id)]
    .some(text => text.toLowerCase().includes(search.trim().toLowerCase()))) ?? []
  return <>
    <PageTitle title="Projects" icon={FolderOpen} description="See each project’s schedule, assignments, and progress.">
      {can(user, 'task:create') && <Button variant="primary" onClick={() => setAdd(true)}><Plus size={17}/> New project</Button>}
    </PageTitle>
    <div className="work-filters"><label className="search"><Search size={16}/>
      <input aria-label="Search projects" placeholder="Search projects" value={search} onChange={event => setSearch(event.target.value)}/>
    </label></div>
    <ErrorText issue={projects.error || activities.error || staff.error}/>
    {projects.isPending || activities.isPending ? <Busy/> : filtered.length ? <div className="projects-grid">
      {filtered.map(project => {
        const progress = progressFor(grouped.get(project.id) ?? [])
        const lead = memberName(people, project.lead_id)
        return <Link className="project-card card" key={project.id} to={'/projects/' + project.id}>
          <div className="project-card-top"><span className="stat-icon mint"><FolderOpen size={19}/></span>
            <span className="badge">{progress.status}</span></div>
          <h2>{project.title}</h2>
          {(project.kind === 'audit' || project.description) && <p className="project-card-summary">
            {project.kind === 'audit' ? project.audited_office : project.description}
          </p>}
          <p className="inline muted"><CalendarDays size={15}/> {dates(project.planned_start, project.planned_end)}</p>
          <ProjectProgress progress={progress}/>
          <div className="project-card-footer"><Avatar name={lead}/><span>{lead}</span><ArrowUpRight size={18}/></div>
        </Link>
      })}
    </div> : <Card><Empty title={search ? 'No matching projects' : 'No projects yet'} icon={FolderOpen}/></Card>}
    {add && <ProjectEditor user={user} people={people} close={() => setAdd(false)}/>}
  </>
}

function ProjectEditor({ user, people, close }: { user: Profile; people: Person[]; close: () => void }) {
  const [members, setMembers] = useState<string[]>([])
  const navigate = useNavigate()
  const cache = useQueryClient()
  const create = useMutation({
    mutationFn: (input: Record<string, string>) => rpc<string>('create_project', {
      data: { ...input, planned_start: input.planned_start || null, planned_end: input.planned_end || null }, members,
    }),
    onSuccess: id => {
      void cache.invalidateQueries({ queryKey: ['audit_engagements'] })
      close()
      navigate('/projects/' + id)
    },
  })
  return <Dialog title="New project" close={close}><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    create.mutate(values(event.currentTarget))
  }}>
    <Field label="Project title" wide><input name="title" required maxLength={160}/></Field>
    <Field label="Project lead" wide><select name="lead_id" required defaultValue={user.id}>
      {people.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
    </select></Field>
    <Field label="Planned start"><input name="planned_start" type="date"/></Field>
    <Field label="Planned end"><input name="planned_end" type="date"/></Field>
    <Field label="Description" wide><textarea name="description" rows={3} maxLength={4000}/></Field>
    <StaffPicker label="Project team" people={[user, ...people.filter(person => person.id !== user.id)]}
      requiredIds={[user.id]} selected={members} setSelected={setMembers}/>
    <p className="muted wide">You’re included as the project creator.</p>
    <ErrorText issue={create.error}/>
    <div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={create.isPending}>Create project</Button></div>
  </form></Dialog>
}

export function ProjectDetails({ user }: { user: Profile }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState('activities')
  const [status, setStatus] = useState('')
  const [add, setAdd] = useState(false)
  const details = useQuery({ queryKey: ['audit_engagements', id], enabled: !!id, queryFn: () =>
    unwrap<Engagement | null>(db.from('audit_engagements').select('*').eq('id', id!).maybeSingle()) })
  const activities = useProjectActivities(id)
  const staff = useDirectory()
  const project = details.data
  if (details.isPending || activities.isPending) return <Busy/>
  if (!project) return <><Link className="text-link back-link" to="/projects"><ArrowLeft size={16}/> Projects</Link>
    <ErrorText issue={details.error}/><Card><Empty title="Project unavailable"/></Card></>
  const work = activities.data ?? []
  const people = staff.data ?? []
  const progress = progressFor(work)
  const today = now().toISODate()!
  const late = work.filter(activity => overdue(activity, today)).length
  const visible = status ? work.filter(activity => status === 'overdue' ? overdue(activity, today) : activity.status === status) : work
  const activityId = params.get('activity')
  const active = work.find(activity => activity.id === activityId && activity.can_open)
  return <>
    <Link className="text-link back-link" to="/projects"><ArrowLeft size={16}/> Projects</Link>
    <PageTitle title={project.title} icon={FolderOpen}>
      {can(user, 'task:create') && <Button variant="primary" onClick={() => setAdd(true)}><Plus size={17}/> New activity</Button>}
    </PageTitle>
    <ErrorText issue={activities.error || staff.error}/>
    <Card className="project-overview">
      <div><div className="actions"><span className="badge">{progress.status}</span>
        {!!late && <span className="badge declined">{late} overdue</span>}</div>
        {project.description && <p className="preserve">{project.description}</p>}
        <div className="project-overview-meta">
          <span className="inline"><UsersRound size={16}/> {memberName(people, project.lead_id)}</span>
          <span className="inline"><CalendarDays size={16}/> {dates(project.planned_start, project.planned_end)}</span>
        </div>
      </div>
      <div>
        <ProjectProgress progress={progress}/>
        <div className="project-stage-totals">{stages.filter(stage => progress.counts[stage] > 0).map(stage =>
          <span key={stage}><strong>{progress.counts[stage]}</strong> {statusNames[stage]}</span>)}</div>
      </div>
    </Card>
    <div className="project-view-controls">
      <div className="segmented" aria-label="Project view">
        <button type="button" aria-pressed={view === 'activities'} onClick={() => setView('activities')}><ClipboardList size={16}/> Activities</button>
        <button type="button" aria-pressed={view === 'timeline'} onClick={() => setView('timeline')}><CalendarDays size={16}/> Timeline</button>
      </div>
      {view === 'activities' && <select aria-label="Activity status" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>{stages.map(stage => <option value={stage} key={stage}>{statusNames[stage]}</option>)}
        <option value="overdue">Overdue</option>
      </select>}
    </div>
    {view === 'timeline' ? <ProjectTimeline project={project} work={work} open={activity => setParams({ activity })}/> :
      visible.length ? <div className="projects-grid">{visible.map(activity => <ActivityCard key={activity.id} activity={activity}
        people={people} today={today} open={() => setParams({ activity: activity.id })}/>)}</div> :
        <Card><Empty title={status ? 'No activities with this status' : 'No activities yet'}/></Card>}
    {add && <TaskEditor user={user} project={project} close={() => setAdd(false)}/>}
    {active ? <TaskDetails key={active.id} user={user} id={active.id} close={() => setParams({})}/> :
      activityId && <Dialog title="Activity details" close={() => setParams({})}><Empty title="Activity unavailable"/></Dialog>}
  </>
}

function ActivityCard({ activity, people, today, open }: { activity: ProjectActivity; people: Person[]; today: string; open: () => void }) {
  const names = activity.assignees.map(id => memberName(people, id))
  return <Card className="project-activity-card">
    <div className="project-card-top"><Status status={activity.status}/>
      {overdue(activity, today) && <span className="badge declined">Overdue</span>}</div>
    <h2>{activity.can_open ? <button type="button" onClick={open}>{activity.title}<ArrowUpRight size={16}/></button> : activity.title}</h2>
    <p className="inline muted"><CalendarDays size={15}/> {dates(activity.starts_on, activity.due_on)}</p>
    {activity.status === 'completed' && activity.work_completed_on && <p className="inline muted"><CircleCheck size={15}/> Completed {pretty(activity.work_completed_on)}</p>}
    <div className="project-assignees" aria-label="Assigned employees">
      {names.length ? names.map((name, index) => <span key={activity.assignees[index]}><Avatar name={name}/><span>{name}</span></span>) :
        <span>Unassigned</span>}
    </div>
  </Card>
}

function ProjectTimeline({ project, work, open }: { project: Engagement; work: ProjectActivity[]; open: (id: string) => void }) {
  const scheduled = work.filter(activity => activity.starts_on || activity.due_on)
  const bounds = [project.planned_start, project.planned_end, ...scheduled.flatMap(activity => [activity.starts_on, activity.due_on])]
    .filter((date): date is string => !!date).sort()
  if (!bounds.length) return <Card><Empty title="No dates on the timeline" detail="Add a start date or due date to show an activity here."/></Card>
  const from = day(bounds[0])
  const duration = Math.max(1, day(bounds.at(-1)!).diff(from, 'days').days + 1)
  const offset = (date: string) => day(date).diff(from, 'days').days
  const track = (start: string, end: string) => ({
    left: offset(start) / duration * 100 + '%', width: (offset(end) - offset(start) + 1) / duration * 100 + '%',
  })
  const ticks = [...new Set([0, ...(duration > 2 ? [Math.floor((duration - 1) / 2)] : []), duration - 1])]
  return <Card title="Project timeline">
    <div className="project-timeline" tabIndex={0} aria-label="Project schedule">
      <div className="project-timeline-row project-timeline-header"><span>Activity</span><div>
        {ticks.map((tick, index) => <span key={tick} style={{ left: (ticks.length === 1 ? 0 : tick / (duration - 1) * 100) + '%',
          transform: index === 0 ? 'none' : index === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }}>
          {from.plus({ days: tick }).toFormat('MMM d, yyyy')}</span>)}
      </div></div>
      {(project.planned_start || project.planned_end) && <div className="project-timeline-row">
        <div><strong>Project schedule</strong><small>{dates(project.planned_start, project.planned_end)}</small></div>
        <div className="project-timeline-track" aria-hidden="true"><span className="planned"
          style={track(project.planned_start ?? project.planned_end!, project.planned_end ?? project.planned_start!)}/></div>
      </div>}
      {scheduled.map(activity => {
        const start = activity.starts_on ?? activity.due_on!
        const end = activity.due_on ?? activity.starts_on!
        return <div className="project-timeline-row" key={activity.id}>
          <div>{activity.can_open ? <button type="button" className="text-link" onClick={() => open(activity.id)}>{activity.title}</button> : <strong>{activity.title}</strong>}
            <small>{dates(activity.starts_on, activity.due_on)} · {statusNames[activity.status]}</small></div>
          <div className="project-timeline-track" aria-hidden="true"><span className={activity.status} style={track(start,end)}/></div>
        </div>
      })}
    </div>
    {scheduled.length !== work.length && <p className="muted">{work.length - scheduled.length} without dates. View them in Activities.</p>}
  </Card>
}
