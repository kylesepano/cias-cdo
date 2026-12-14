import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, CalendarDays, CircleCheck, ClipboardList, FolderOpen, Plus, Search, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { pages } from '../calendar-data'
import { can, day, db, now, pretty, rpc, unwrap, useDirectory, useAction, values, type Engagement, type Person, type Profile } from '../data'
import { Avatar, Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle, StaffPicker, Status } from '../ui/controls'
import { TaskDetails, TaskEditor } from './Work'
import { useProjectTemplates } from '../project-templates'
import { SaveProjectTemplate } from '../ui/SaveProjectTemplate'
import { useTaskDependencies } from '../task-dependencies'
import { useProjectMilestones, type ProjectMilestone } from '../project-milestones'
import { MilestoneDialog, MilestoneStatus, ProjectMilestones } from '../ui/ProjectMilestones'
import { WorkspaceConversationButton } from '../ui/WorkspaceConversationButton'

type ProjectActivity = {
  id: string; engagement_id: string; title: string; status: string; priority: string
  starts_on: string | null; due_on: string | null; work_completed_on: string | null
  assignees: string[]; can_open: boolean
}
import { projectStages, taskOpen, taskStages as stages, useWorkflowSettings, workflowName } from '../workflows'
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
  taskOpen(activity.status) && !!activity.due_on && activity.due_on < today

function progressFor(activities: ProjectActivity[], milestones: ProjectMilestone[]) {
  const counts = Object.fromEntries(stages.map(stage => [stage, 0]))
  for (const activity of activities) counts[activity.status]++
  const total = activities.length - counts.cancelled + milestones.length
  const completed = counts.completed + milestones.filter(item=>item.completed_at).length
  return {
    counts, total, completed, milestoneCount:milestones.length, percent: total ? Math.round(completed / total * 100) : 0,
    status: total && completed === total ? 'completed' : counts.assigned + counts.todo + counts.cancelled === activities.length && completed === 0 ? 'todo' : 'in_progress',
  }
}

function ProjectProgress({ progress }: { progress: ReturnType<typeof progressFor> }) {
  return <div className="project-progress">
    <div><span>{progress.completed} of {progress.total} {progress.milestoneCount ? 'activities and milestones' : progress.total === 1 ? 'activity' : 'activities'} complete</span><strong>{progress.percent}%</strong></div>
    <div className="project-progress-track" role="progressbar" aria-label={progress.milestoneCount ? 'Completed activities and milestones' : 'Completed activities'} aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
      <span className="completed" style={{ width: progress.percent + '%' }}/>
    </div>
  </div>
}

export function Projects({ user }: { user: Profile }) {
  const [params,setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [add, setAdd] = useState(false)
  const [view, setView] = useState('cards')
  const [state, setState] = useState('')
  const [archiveFilter,setArchiveFilter] = useState<'active'|'archived'>('active')
  const [sort, setSort] = useState('recent')
  const projects = useQuery({ queryKey: ['audit_engagements', 'projects'], queryFn: () =>
    pages<Engagement>((start, end) => db.from('audit_engagements').select('*').order('created_at', { ascending: false }).order('id').range(start, end)) })
  const activities = useProjectActivities()
  const milestones = useProjectMilestones()
  const staff = useDirectory()
  const people = staff.data ?? []
  const grouped = new Map<string, ProjectActivity[]>()
  for (const activity of activities.data ?? []) {
    const group = grouped.get(activity.engagement_id) ?? []
    group.push(activity)
    grouped.set(activity.engagement_id, group)
  }
  const milestonesByProject = new Map<string,ProjectMilestone[]>()
  for (const item of milestones.data ?? []) {
    const group = milestonesByProject.get(item.project_id) ?? []
    group.push(item)
    milestonesByProject.set(item.project_id,group)
  }
  const today = now().toISODate()!
  const workflow = useWorkflowSettings()
  const filtered = (projects.data ?? []).filter(project=>!!project.archived_at===(archiveFilter==='archived')).map(project=>({project, progress:progressFor(grouped.get(project.id) ?? [],milestonesByProject.get(project.id) ?? [])})).map(entry=>({...entry, stage:entry.project.workflow_status ?? entry.progress.status}))
    .filter(({project,stage}) => (!state || stage===state) && [project.title, project.description, memberName(people, project.lead_id)]
      .some(text => text.toLowerCase().includes(search.trim().toLowerCase())))
    .sort((a,b)=>sort==='name' ? a.project.title.localeCompare(b.project.title) :
      sort==='due' ? (a.project.planned_end ?? '9999').localeCompare(b.project.planned_end ?? '9999') :
      b.project.created_at.localeCompare(a.project.created_at))
  const portfolioStates = projectStages
  const projectCard = ({project,progress,stage}:typeof filtered[number]) => {
    const lead = memberName(people, project.lead_id)
    return <Link className="project-card card" key={project.id} to={'/projects/' + project.id}>
      <div className="project-card-top"><span className="stat-icon mint"><FolderOpen size={19}/></span>
        <span className="badge">{project.archived_at ? 'Archived' : workflowName('project',stage,workflow.data)}</span></div>
      <h2>{project.title}</h2>
      {view!=='list' && (project.kind === 'audit' || project.description) && <p className="project-card-summary">
        {project.kind === 'audit' ? project.audited_office : project.description}
      </p>}
      <p className="inline muted"><CalendarDays size={15}/> {dates(project.planned_start, project.planned_end)}
        {!project.archived_at && project.planned_end && project.planned_end<today && taskOpen(stage) && <span className="badge declined">Overdue</span>}</p>
      <ProjectProgress progress={progress}/>
      <div className="project-card-footer"><Avatar name={lead}/><span>{lead}</span><ArrowUpRight size={18}/></div>
    </Link>
  }
  return <>
    <PageTitle title="Projects" icon={FolderOpen} description="See each project’s schedule, assignments, and progress.">
      {can(user, 'task:create') && <Button variant="primary" onClick={() => setAdd(true)}><Plus size={17}/> New project</Button>}
    </PageTitle>
    <div className="work-filters">
      <select aria-label="Project archive filter" value={archiveFilter} onChange={event=>setArchiveFilter(event.target.value as 'active'|'archived')}>
        <option value="active">Active projects</option><option value="archived">Archived projects</option>
      </select>
      <label className="search"><Search size={16}/>
      <input aria-label="Search projects" placeholder="Search projects" value={search} onChange={event => setSearch(event.target.value)}/>
    </label>
      <select aria-label="Project status" value={state} onChange={event=>setState(event.target.value)}>
        <option value="">All progress states</option>{portfolioStates.map(item=><option key={item} value={item}>{workflowName('project',item,workflow.data)}</option>)}
      </select>
      <select aria-label="Sort projects" value={sort} onChange={event=>setSort(event.target.value)}>
        <option value="recent">Newest first</option><option value="name">Name</option><option value="due">Target date</option>
      </select>
      <div className="segmented" aria-label="Project view" role="group">{['cards','list','board'].map(item=>
        <button key={item} type="button" aria-pressed={view===item} onClick={()=>setView(item)}>{item[0].toUpperCase()+item.slice(1)}</button>
      )}</div>
    </div>
    <ErrorText issue={projects.error || activities.error || milestones.error || staff.error}/>
    {projects.isPending || activities.isPending || milestones.isPending ? <Busy/> : !filtered.length
      ? <Card><Empty title={search || state ? 'No matching projects' : archiveFilter==='archived' ? 'No archived projects' : 'No projects yet'} icon={FolderOpen}/></Card>
      : view==='board' ? <div className="project-portfolio-board">{portfolioStates.filter(item=>!state || item===state).map(item=>{
        const group=filtered.filter(({stage})=>stage===item)
        return <section className="kanban-column" key={item}><h2>{workflowName('project',item,workflow.data)} <span>{group.length}</span></h2>
          {group.length ? group.map(projectCard) : <p className="muted">No projects</p>}
        </section>
      })}</div> : <div className={view==='list' ? 'project-portfolio-list' : 'projects-grid'}>{filtered.map(projectCard)}</div>}
    {can(user,'task:create') && (add || params.get('action')==='new') && <ProjectEditor user={user} people={people} close={() => {
      setAdd(false)
      if (params.has('action')) { params.delete('action'); setParams(params,{replace:true}) }
    }}/>}
  </>
}

function ProjectEditor({ user, people, close }: { user: Profile; people: Person[]; close: () => void }) {
  const [members, setMembers] = useState<string[]>([])
  const [lead,setLead] = useState(user.id)
  const [templateId,setTemplateId] = useState('')
  const [description,setDescription] = useState('')
  const [confirmArchive,setConfirmArchive] = useState(false)
  const templates=useProjectTemplates(user.id)
  const template=templates.data?.find(item=>item.id===templateId)
  const archive=useAction(()=>rpc('archive_project_template',{template:templateId}),['project-templates'],()=>{
    setTemplateId('')
    setConfirmArchive(false)
  })
  const roster=[user,...people.filter(person=>person.id!==user.id)]
  const team=roster.filter(person=>person.id===user.id || person.id===lead || members.includes(person.id))
  const needsReview=template?.activities.some(activity=>activity.review)
  const navigate = useNavigate()
  const cache = useQueryClient()
  const create = useMutation({
    mutationFn: (input: Record<string, string>) => {
      const {assignee,reviewer,...fields}=input
      const data={...fields,planned_start:fields.planned_start || null,planned_end:fields.planned_end || null}
      return templateId ? rpc<string>('create_project_from_template',{
        template:templateId,data,members,assignee:assignee || null,reviewer:reviewer || null,
      }) : rpc<string>('create_project',{data,members})
    },
    onSuccess: id => {
      for (const key of ['audit_engagements','project-activities','project_milestones','task-dependencies','tasks','notifications']) {
        void cache.invalidateQueries({queryKey:[key]})
      }
      close()
      navigate('/projects/' + id)
    },
  })
  return <Dialog title="New project" close={close}><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    create.mutate(values(event.currentTarget))
  }}>
    <Field label="Project template" wide><select aria-label="Project template" value={templateId} onChange={event=>{
      const next=event.target.value
      setTemplateId(next)
      setConfirmArchive(false)
      if (next) setDescription(templates.data?.find(item=>item.id===next)?.description ?? '')
    }}>
      <option value="">Blank project</option>
      {templates.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></Field>
    {template && <div className="wide stack">
      <p className="muted">{template.activities.length} {template.activities.length===1 ? 'activity' : 'activities'} and {template.milestones.length} {template.milestones.length===1 ? 'milestone' : 'milestones'}. Their dates follow the planned start.</p>
      <div className="actions">{confirmArchive ? <>
        <Button onClick={()=>setConfirmArchive(false)}>Keep template</Button>
        <Button variant="danger" disabled={archive.isPending} onClick={()=>archive.mutate()}>Confirm archive</Button>
      </> : <Button onClick={()=>setConfirmArchive(true)}>Archive template</Button>}</div>
    </div>}
    <Field label="Project title" wide><input name="title" required maxLength={160}/></Field>
    <Field label="Project lead" wide><select name="lead_id" required value={lead} onChange={event=>setLead(event.target.value)}>
      {roster.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
    </select></Field>
    <Field label="Planned start"><input name="planned_start" type="date" required={!!template}/></Field>
    <Field label="Planned end"><input name="planned_end" type="date"/></Field>
    <Field label="Description" wide><textarea name="description" rows={3} maxLength={4000} value={description} onChange={event=>setDescription(event.target.value)}/></Field>
    <StaffPicker label="Project team" people={roster}
      requiredIds={[user.id,lead]} selected={members} setSelected={setMembers}/>
    <p className="muted wide">You’re included as the project creator.</p>
    {!!template?.activities.length && <Field label="Template activity assignee" wide><select name="assignee" required defaultValue="">
      <option value="" disabled>Choose a project team member</option>
      {team.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}
    </select></Field>}
    {needsReview && <Field label="Template activity reviewer" wide><select name="reviewer" required defaultValue="">
      <option value="" disabled>Choose a different project team member</option>
      {team.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}
    </select></Field>}
    <ErrorText issue={create.error || templates.error || archive.error}/>
    <div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={create.isPending || archive.isPending || !!templateId && !template}>Create project</Button></div>
  </form></Dialog>
}

export function ProjectDetails({ user }: { user: Profile }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState('activities')
  const [saveTemplate,setSaveTemplate] = useState(false)
  const [templateSaved,setTemplateSaved] = useState(false)
  const [confirmArchive,setConfirmArchive] = useState(false)
  const [status, setStatus] = useState('')
  const [add, setAdd] = useState(false)
  const details = useQuery({ queryKey: ['audit_engagements', id], enabled: !!id, queryFn: () =>
    unwrap<Engagement | null>(db.from('audit_engagements').select('*').eq('id', id!).maybeSingle()) })
  const activities = useProjectActivities(id)
  const milestones = useProjectMilestones(id)
  const dependencies = useTaskDependencies(id)
  const staff = useDirectory()
  const workflow = useWorkflowSettings()
  const project = details.data
  const changeStage = useAction((stage:string)=>rpc('set_project_workflow_status',{
    project:id,next_status:stage || null,expected_status:project?.workflow_status ?? null,
  }),['audit_engagements','activity_logs'])
  const changeArchive = useAction((archive:boolean)=>rpc('set_project_archived',{
    project:id,archive,expected_archived_at:project?.archived_at ?? null,
  }),['audit_engagements','project_milestones','activity_logs'],()=>setConfirmArchive(false))
  if (details.isPending || activities.isPending || milestones.isPending) return <Busy/>
  if (!project) return <><Link className="text-link back-link" to="/projects"><ArrowLeft size={16}/> Projects</Link>
    <ErrorText issue={details.error}/><Card><Empty title="Project unavailable"/></Card></>
  const work = activities.data ?? []
  const people = staff.data ?? []
  const points = milestones.data ?? []
  const blocked = new Set(dependencies.data?.filter(row=>row.status!=='completed').map(row=>row.task_id))
  const progress = progressFor(work,points)
  const today = now().toISODate()!
  const late = work.filter(activity => overdue(activity, today)).length
  const visible = status ? work.filter(activity => status === 'overdue' ? overdue(activity, today) : activity.status === status) : work
  const milestoneId = params.get('milestone')
  const activeMilestone = points.find(item=>item.id===milestoneId)
  const manageProject = project.kind==='project' &&
    (project.lead_id===user.id || project.creator_id===user.id || can(user,'task:create'))
  const milestoneEditor=manageProject && !project.archived_at
  const activityId = params.get('activity')
  const active = work.find(activity => activity.id === activityId && activity.can_open)
  return <>
    <Link className="text-link back-link" to="/projects"><ArrowLeft size={16}/> Projects</Link>
    <PageTitle title={project.title} icon={FolderOpen}>
      <WorkspaceConversationButton workspaceId={project.id}/>
      {project.kind==='project' && can(user,'task:create') && <Button onClick={()=>{setTemplateSaved(false);setSaveTemplate(true)}}>Save as template</Button>}
      {manageProject && <Button onClick={()=>setConfirmArchive(true)}>{project.archived_at ? 'Restore project' : 'Archive project'}</Button>}
      {!project.archived_at && can(user, 'task:create') && <Button variant="primary" onClick={() => setAdd(true)}><Plus size={17}/> New activity</Button>}
    </PageTitle>
    {project.archived_at && <p className="muted" role="status">Archived {pretty(project.archived_at)}. Existing activities and history remain available.</p>}
    {confirmArchive && <Dialog title={project.archived_at ? 'Restore project' : 'Archive project'} close={()=>{if (!changeArchive.isPending) setConfirmArchive(false)}}>
      <p>{project.archived_at ? 'Restore this project to the active portfolio and resume planning.' :
        'Move this project to the archived portfolio. Existing activities, conversations, and history remain available.'}</p>
      <ErrorText issue={changeArchive.error}/>
      <div className="dialog-actions">
        <Button onClick={()=>setConfirmArchive(false)} disabled={changeArchive.isPending}>Cancel</Button>
        <Button variant={project.archived_at ? 'primary' : 'danger'} disabled={changeArchive.isPending}
          onClick={()=>changeArchive.mutate(!project.archived_at)}>{project.archived_at ? 'Confirm restore' : 'Confirm archive'}</Button>
      </div>
    </Dialog>}
    {templateSaved && <p role="status">Project template saved.</p>}
    {saveTemplate && <SaveProjectTemplate projectId={project.id} close={()=>setSaveTemplate(false)} saved={()=>{setSaveTemplate(false);setTemplateSaved(true)}}/>}
    <ErrorText issue={activities.error || milestones.error || staff.error || dependencies.error || changeStage.error}/>
    <Card className="project-overview">
      <div><div className="actions"><span className="badge">{workflowName('project',project.workflow_status ?? progress.status,workflow.data)}</span>
        {!!late && <span className="badge declined">{late} overdue</span>}</div>
        {milestoneEditor && <Field label="Project stage">
          <select aria-label="Project stage" value={project.workflow_status ?? ''} disabled={changeStage.isPending} onChange={event=>changeStage.mutate(event.target.value)}>
            <option value="">Automatic from progress</option>
            {projectStages.map(stage=><option key={stage} value={stage}>{workflowName('project',stage,workflow.data)}</option>)}
          </select>
        </Field>}
        {project.description && <p className="preserve">{project.description}</p>}
        <div className="project-overview-meta">
          <span className="inline"><UsersRound size={16}/> {memberName(people, project.lead_id)}</span>
          <span className="inline"><CalendarDays size={16}/> {dates(project.planned_start, project.planned_end)}</span>
        </div>
      </div>
      <div>
        <ProjectProgress progress={progress}/>
        <div className="project-stage-totals">{stages.filter(stage => progress.counts[stage] > 0).map(stage =>
          <span key={stage}><strong>{progress.counts[stage]}</strong> {workflowName('task',stage,workflow.data)}</span>)}</div>
      </div>
    </Card>
    <div className="project-view-controls">
      <div className="segmented" aria-label="Project view">
        <button type="button" aria-pressed={view === 'activities'} onClick={() => setView('activities')}><ClipboardList size={16}/> Activities</button>
        {project.kind==='project' && <button type="button" aria-pressed={view==='milestones'} onClick={()=>setView('milestones')}>Milestones</button>}
        <button type="button" aria-pressed={view === 'timeline'} onClick={() => setView('timeline')}><CalendarDays size={16}/> Timeline</button>
      </div>
      {view === 'activities' && <select aria-label="Activity status" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All statuses</option>{stages.map(stage => <option value={stage} key={stage}>{workflowName('task',stage,workflow.data)}</option>)}
        <option value="overdue">Overdue</option>
      </select>}
    </div>
    {view==='milestones' ? <ProjectMilestones items={points} editable={milestoneEditor}
      open={milestone=>setParams({milestone})} add={()=>setParams({milestone:'new'})}/> :
      view === 'timeline' ? <ProjectTimeline project={project} work={work} blocked={blocked} milestones={points} open={activity => setParams({ activity })} openMilestone={milestone=>setParams({milestone})}/> :
      visible.length ? <div className="projects-grid">{visible.map(activity => <ActivityCard key={activity.id} activity={activity}
        people={people} today={today} blocked={blocked.has(activity.id)} open={() => setParams({ activity: activity.id })}/>)}</div> :
        <Card><Empty title={status ? 'No activities with this status' : 'No activities yet'}/></Card>}
    {milestoneId && (activeMilestone || milestoneId==='new' && milestoneEditor ?
      <MilestoneDialog key={milestoneId} projectId={project.id} item={activeMilestone ?? null} editable={milestoneEditor} close={()=>setParams({})}/> :
      <Dialog title="Milestone details" close={()=>setParams({})}><Empty title="Milestone unavailable"/></Dialog>)}
    {add && !project.archived_at && <TaskEditor user={user} project={project} close={() => setAdd(false)}/>}
    {active ? <TaskDetails key={active.id} user={user} id={active.id} close={() => setParams({})}/> :
      activityId && <Dialog title="Activity details" close={() => setParams({})}><Empty title="Activity unavailable"/></Dialog>}
  </>
}

function ActivityCard({ activity, people, today, blocked, open }: { activity: ProjectActivity; people: Person[]; today: string; blocked:boolean; open: () => void }) {
  const names = activity.assignees.map(id => memberName(people, id))
  return <Card className="project-activity-card">
    <div className="project-card-top"><Status task status={activity.status}/>
      {blocked && <span className="badge needs_revision">Blocked</span>}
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

function ProjectTimeline({ project, work, blocked, milestones, open, openMilestone }: { project: Engagement; work: ProjectActivity[]; blocked:Set<string>; milestones: ProjectMilestone[]; open: (id: string) => void; openMilestone:(id:string)=>void }) {
  const workflow = useWorkflowSettings()
  const scheduled = work.filter(activity => activity.starts_on || activity.due_on)
  const bounds = [project.planned_start, project.planned_end, ...milestones.map(item=>item.due_on), ...scheduled.flatMap(activity => [activity.starts_on, activity.due_on])]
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
    <div className="project-timeline" role="region" tabIndex={0} aria-label="Project schedule">
      <div className="project-timeline-row project-timeline-header"><span>Project schedule</span><div>
        {ticks.map((tick, index) => <span key={tick} style={{ left: (ticks.length === 1 ? 0 : tick / (duration - 1) * 100) + '%',
          transform: index === 0 ? 'none' : index === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }}>
          {from.plus({ days: tick }).toFormat('MMM d, yyyy')}</span>)}
      </div></div>
      {(project.planned_start || project.planned_end) && <div className="project-timeline-row">
        <div><strong>Project schedule</strong><small>{dates(project.planned_start, project.planned_end)}</small></div>
        <div className="project-timeline-track" aria-hidden="true"><span className="planned"
          style={track(project.planned_start ?? project.planned_end!, project.planned_end ?? project.planned_start!)}/></div>
      </div>}
      {milestones.map(item=><div className="project-timeline-row" key={item.id}>
        <div><button type="button" className="text-link" onClick={()=>openMilestone(item.id)}>{item.title}</button>
          <small>{pretty(item.due_on)} <MilestoneStatus item={item}/></small></div>
        <div className="project-timeline-track" aria-hidden="true"><span className={'milestone-marker '+(item.completed_at ? 'completed' : 'planned')}
          style={{left:(offset(item.due_on)+0.5)/duration*100+'%'}}/></div>
      </div>)}
      {scheduled.map(activity => {
        const start = activity.starts_on ?? activity.due_on!
        const end = activity.due_on ?? activity.starts_on!
        return <div className="project-timeline-row" key={activity.id}>
          <div>{activity.can_open ? <button type="button" className="text-link" onClick={() => open(activity.id)}>{activity.title}</button> : <strong>{activity.title}</strong>}
            <small>{dates(activity.starts_on, activity.due_on)} · {blocked.has(activity.id) ? 'Blocked' : workflowName('task',activity.status,workflow.data)}</small></div>
          <div className="project-timeline-track" aria-hidden="true"><span className={activity.status} style={track(start,end)}/></div>
        </div>
      })}
    </div>
    {scheduled.length !== work.length && <p className="muted">{work.length - scheduled.length} without dates. View them in Activities.</p>}
  </Card>
}
