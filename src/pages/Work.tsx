import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, ChevronDown, ChevronRight, ClipboardList, FolderOpen, GitBranch, LayoutGrid, List, Plus, Search, UsersRound } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Link,Navigate,useParams,useSearchParams } from 'react-router-dom'
import { can,day,db,now,pretty,rpc,statusNames,unwrap,useAction,useDirectory,useRows,values,type Engagement,type Person,type Profile,type Task } from '../data'
import { Avatar,Busy,Button,Card,Dialog,Empty,ErrorText,Field,PageTitle,StaffPicker,Status } from '../ui/controls'
import { pages } from '../calendar-data'
import { useAssignedTasks } from '../workspace-schedule'
import { useAuditMilestones } from '../audit-milestones'
import { MilestoneDialog, ProjectMilestones } from '../ui/ProjectMilestones'
import { canEditEngagementPhase, useAuditPhases } from '../audit-phases'
import { EngagementSchedule } from '../ui/EngagementSchedule'
import { EngagementWorkload } from '../ui/EngagementWorkload'
import { EngagementPhase } from '../ui/EngagementPhase'
import { WorkspaceConversationButton } from '../ui/WorkspaceConversationButton'

import { taskInReview, taskOpen, taskStages as statuses, useWorkflowSettings, workflowName } from '../workflows'
const taskQueues = [['all','All visible'],['mine','Assigned to me'],['created','Assigned by me'],
  ['review','For my review'],['today','Due today'],['upcoming','Upcoming'],['overdue','Overdue'],['completed','Completed']] as const
import { useTaskDependencies } from '../task-dependencies'
import { taskTemplateKey, useTaskTemplates } from '../task-templates'
import { RecurringTasks, recurringTasksKey } from '../ui/RecurringTasks'
import { EffortInput, TaskEffort } from '../ui/TaskEffort'
import { SaveTaskTemplate } from '../ui/SaveTaskTemplate'
import { TaskDependencies } from '../ui/TaskDependencies'

const workKeys=['tasks','task_activity','task_assignees','task_comments','audit_engagements','project-activities','task-dependencies','audit_engagement_members','notifications','accomplishment-source','reports']
const useWorkspaces=()=>useQuery({queryKey:['audit_engagements'],queryFn:()=>unwrap<Engagement[]>(db.from('audit_engagements').select('*').order('title'))})
const useMembers=(id?:string)=>useQuery({queryKey:['audit_engagement_members',id],enabled:!!id,
  queryFn:()=>unwrap<{user_id:string}[]>(db.from('audit_engagement_members').select('user_id').eq('engagement_id',id!))})
export function Tasks({user}:{user:Profile}) {
  const [searchParams,setParams]=useSearchParams()
  const [search,setSearch]=useState(''), [status,setStatus]=useState(''), [view,setView]=useState('list'), [scope,setScope]=useState('')
  const [add,setAdd]=useState(false)
  const [showRecurring,setShowRecurring]=useState(false)
  const tasks=useQuery({queryKey:['tasks','worklist'],queryFn:()=>pages<Task>((first,last)=>
    db.from('tasks').select('*').order('created_at',{ascending:false}).order('id').range(first,last))})
  const assigned=useAssignedTasks(user.id), workspaces=useWorkspaces()
  const workflow=useWorkflowSettings()
  const queue=taskQueues.find(([id])=>id===searchParams.get('queue'))?.[0] ?? 'all'
  const today=now().toISODate()!
  const mine=new Set(assigned.data?.map(task=>task.id))
  const selected=searchParams.get('task')
  const visible=(tasks.data || []).filter(task => {
    const open=taskOpen(task.status)
    switch (queue) {
      case 'mine': return mine.has(task.id)
      case 'created': return task.creator_id===user.id
      case 'review': return task.reviewer_id===user.id && taskInReview(task.status)
      case 'today': return mine.has(task.id) && open && task.due_on===today
      case 'upcoming': return mine.has(task.id) && open && !!task.due_on && task.due_on>today
      case 'overdue': return mine.has(task.id) && open && !!task.due_on && task.due_on<today
      case 'completed': return mine.has(task.id) && task.status==='completed'
      default: return true
    }
  }).filter(task=>(!status || task.status===status) &&
    (!scope || (scope==='standalone' ? task.engagement_id===null : task.engagement_id===scope)) &&
    [task.title,task.description].some(text=>text.toLowerCase().includes(search.trim().toLowerCase())))
  const visibleWorkspaceIds=new Set(workspaces.data?.map(item=>item.id))
  const otherAssignments=visible.filter(task=>task.engagement_id && !visibleWorkspaceIds.has(task.engagement_id))
  const updateParam = (name:string,value:string|null) => setParams(current=>{
    const next=new URLSearchParams(current)
    if (value) next.set(name,value)
    else next.delete(name)
    return next
  })
  const open = (id:string) => updateParam('task',id)
  return <><PageTitle title="My tasks" icon={ClipboardList} description="Manage assignments, submit work, and track reviews.">
    <Button onClick={()=>setShowRecurring(true)}>Recurring tasks</Button>
    <Button asChild><Link to="/projects"><FolderOpen size={17}/> Projects</Link></Button>
    {can(user,'task:create') && <Button variant="primary" onClick={()=>setAdd(true)}><Plus size={17}/> New task</Button>}
  </PageTitle>
  <nav className="segmented workspace-queues" aria-label="Task queues">
    {taskQueues.filter(([id])=>id!=='created' || can(user,'task:create')).map(([id,label])=>
      <button key={id} type="button" aria-pressed={queue===id} onClick={()=>updateParam('queue',id==='all' ? null : id)}>{label}</button>)}
  </nav>
  <div className="work-filters">
    <label className="search"><Search size={16}/><input aria-label="Search tasks" placeholder="Search tasks" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <select aria-label="Task status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map(item=><option value={item} key={item}>{workflowName('task',item,workflow.data)}</option>)}</select>
    <select aria-label="Task engagement" value={scope} onChange={e=>setScope(e.target.value)}><option value="">All engagements</option><option value="standalone">Standalone</option>{workspaces.data?.map(item=><option value={item.id} key={item.id}>{item.title}</option>)}</select>
    <div className="segmented"><button aria-pressed={view==='list'} onClick={()=>setView('list')}><List size={16}/> List</button><button aria-pressed={view==='board'} onClick={()=>setView('board')}><LayoutGrid size={16}/> Board</button></div>
  </div>
  <ErrorText issue={tasks.error || workspaces.error || assigned.error}/>
  {tasks.isPending || workspaces.isPending || (assigned.isPending && ['mine','today','upcoming','overdue','completed'].includes(queue)) ? <Busy/> : !visible.length ? <Card><Empty title="No matching tasks"/></Card> :
    view==='board' ? <div className="kanban task-workflow-board">{statuses.filter(item=>!status || status===item).map(item=><section className="kanban-column" key={item}>
      <h2>{workflowName('task',item,workflow.data)} <span>{visible.filter(task=>task.status===item).length}</span></h2>
      {visible.filter(task=>task.status===item).map(task=><TaskRow key={task.id} task={task} open={open}/>)}
    </section>)}</div> : <div className="stack">
    {[null,...(workspaces.data || [])].map(engagement=>{
      const group=visible.filter(task=>task.engagement_id===(engagement?.id || null))
      return group.length ? <Card key={engagement?.id || 'standalone'} title={engagement?.title || 'Standalone tasks'} icon={ClipboardList}><div className="record-list">
        {group.map(task=><TaskRow key={task.id} task={task} open={open}/>)}</div></Card> : null
    })}
    {!!otherAssignments.length && <Card title="Other assignments" icon={ClipboardList}><div className="record-list">
      {otherAssignments.map(task=><TaskRow key={task.id} task={task} open={open}/>)}</div></Card>}
    </div>}
  {can(user,'task:create') && (add || searchParams.get('action')==='new') && <TaskEditor user={user} close={()=>{
    setAdd(false)
    if (searchParams.has('action')) updateParam('action',null)
  }}/>}
  {showRecurring && <RecurringTasks userId={user.id} close={()=>setShowRecurring(false)}/>}
  {selected && <TaskDetails key={selected} user={user} id={selected} close={()=>updateParam('task',null)}/>}</>
}
function TaskRow({task,open,depth=0}:{task:Task;open:(id:string)=>void;depth?:number}) {
  const overdue=taskOpen(task.status) && task.due_on && task.due_on<now().toISODate()!
  return <button className="record-row task-row" type="button" onClick={()=>open(task.id)} style={{paddingInlineStart:16+Math.min(depth,6)*18}}>
    <span className="stat-icon mint">{task.parent_id ? <GitBranch size={15}/> : <ClipboardList size={16}/>}</span>
    <div><strong>{task.title}</strong><small>{task.due_on ? 'Due '+pretty(task.due_on) : 'No due date'} · {task.priority} priority</small></div>
    {overdue && <span className="badge declined">Overdue</span>}<Status task status={task.status}/><ChevronRight size={16}/>
  </button>
}
export function Engagements({user}:{user:Profile}) {
  const list=useWorkspaces(), people=useDirectory(), phases=useAuditPhases()
  const [phase,setPhase]=useState('')
  const [add,setAdd]=useState(false), [search,setSearch]=useState('')
  const filtered=(list.data || []).filter(item=>item.kind!=='project' && (!phase || (item.phase_id ?? 'unassigned')===phase) && (item.title+' '+item.code+' '+item.audited_office).toLowerCase().includes(search.toLowerCase()))
  return <><PageTitle title="Audit engagements" icon={FolderOpen} description="Workspaces shared with assigned audit team members.">
    {can(user,'engagement:create') && <Button variant="primary" onClick={()=>setAdd(true)}><Plus size={17}/> New engagement</Button>}
  </PageTitle><div className="work-filters"><label className="search"><Search size={16}/><input aria-label="Search engagements" placeholder="Search engagements" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <select aria-label="Audit phase filter" value={phase} onChange={event=>setPhase(event.target.value)}>
      <option value="">All phases</option><option value="unassigned">Unassigned</option>
      {phases.data?.map(item=><option key={item.id} value={item.id}>{item.name}{!item.active && ' (archived)'}</option>)}
    </select></div>
  <ErrorText issue={list.error || people.error || phases.error}/>{list.isPending ? <Busy/> : filtered.length ? <div className="engagement-grid">{filtered.map(item=>
    <Card key={item.id} className="engagement-card"><span className="stat-icon mint"><FolderOpen size={19}/></span><span className="badge">{item.code}</span>
      {phases.isSuccess && <span className="badge">{phases.data.find(phase=>phase.id===item.phase_id)?.name ?? 'Phase unassigned'}</span>}
      <h2><Link to={'/engagements/'+item.id}>{item.title}</Link></h2><p>{item.audited_office}</p>
      <div className="engagement-footer"><span>{people.data?.find(person=>person.id===item.lead_id)?.full_name || 'Audit lead'}</span>
        <Link className="text-link" to={'/engagements/'+item.id}>Open workspace <ChevronRight size={15}/></Link></div>
    </Card>)}</div> : <Card><Empty title="No engagements to display" detail="Engagements appear here when you are added to the audit team."/></Card>}
  {add && <EngagementEditor personList={people.data || []} close={()=>setAdd(false)}/>}</>
}
const auditSections = [
  ['overview','Overview'],['team','Team'],['tasks','Tasks'],
  ['schedule','Schedule'],['milestones','Milestones'],['history','Activity History'],
] as const

export function Workspace({user}:{user:Profile}) {
  const {id}=useParams()
  const [params,setParams]=useSearchParams()
  const milestoneId=params.get('milestone')
  const section=auditSections.find(([key])=>key===params.get('tab'))?.[0] ?? (milestoneId ? 'milestones' : 'overview')
  const sectionUrl=(tab:typeof auditSections[number][0])=>{
    const next=new URLSearchParams(params)
    if (tab==='overview') next.delete('tab')
    else next.set('tab',tab)
    next.delete('milestone')
    return next.size ? '?' + next.toString() : ''
  }
  const details=useQuery({queryKey:['audit_engagements',id],queryFn:()=>unwrap<Engagement|null>(db.from('audit_engagements').select('*').eq('id',id!).maybeSingle())})
  const tasks=useQuery({queryKey:['tasks','engagement',id],queryFn:()=>unwrap<Task[]>(db.from('tasks').select('*').eq('engagement_id',id!).order('created_at'))})
  const audit=useQuery({queryKey:['task_activity','engagement',id],enabled:section==='history' && !!tasks.data?.length,queryFn:()=>unwrap<Activity[]>(db.from('task_activity').select('*').in('task_id',tasks.data!.map(t=>t.id)).order('id',{ascending:false}).limit(20))})
  const staff=useDirectory(), members=useMembers(id)
  const [adding,setAdding]=useState(false), [memberEdit,setMemberEdit]=useState(false), [active,setActive]=useState('')
  const row=details.data
  const milestones=useAuditMilestones(id,undefined,!!id && row?.kind==='audit' &&
    (section==='schedule' || section==='milestones' || !!milestoneId))
  if (details.isPending) return <Busy/>
  if (row?.kind==='project') return <Navigate to={'/projects/'+row.id} replace/>
  if (!row) return <><PageTitle title="Engagement unavailable"><Button asChild><Link to="/engagements"><ArrowLeft size={16}/> All engagements</Link></Button></PageTitle>
    <Card><ErrorText issue={details.error}/><Empty title="This workspace is unavailable"/></Card></>
  const currentMilestone=milestones.data?.find(item=>item.id===milestoneId)
  const canEditMilestones=canEditEngagementPhase(user,row)
  const selectMilestone=(milestone:string|null)=>setParams(previous=>{
    const next=new URLSearchParams(previous)
    if (section!=='overview') next.set('tab',section)
    if (milestone) next.set('milestone',milestone)
    else next.delete('milestone')
    return next
  },{replace:milestone===null,preventScrollReset:true})
  const work=tasks.data || []
  const staffInSpace=(staff.data || []).filter(person=>members.data?.some(m=>m.user_id===person.id))
  const completed=work.filter(task=>task.status==='completed').length
  const progress=work.length ? Math.round(100*completed/work.length) : 0
  const renderTasks=(parent:string|null,depth:number):React.ReactNode=>work.filter(task=>parent ? task.parent_id===parent : !task.parent_id || !work.some(item=>item.id===task.parent_id))
    .map(task=><div key={task.id}><TaskRow task={task} open={setActive} depth={depth}/>{renderTasks(task.id,depth+1)}</div>)
  return <><Link className="text-link back-link" to="/engagements"><ArrowLeft size={16}/> Audit engagements</Link>
    <PageTitle title={row.title} icon={FolderOpen} description={row.code+' · '+row.audited_office}>
      <WorkspaceConversationButton workspaceId={row.id}/>
      {can(user,'task:create') && <Button variant="primary" onClick={()=>setAdding(true)}><Plus size={17}/> New task</Button>}
    </PageTitle>
    <nav className="segmented audit-workspace-tabs" aria-label="Audit workspace">
      {auditSections.map(([key,label])=><Link key={key} to={{search:sectionUrl(key)}} aria-current={section===key ? 'page' : undefined}
        preventScrollReset>{label}</Link>)}
    </nav>
    <ErrorText issue={tasks.error || ((section==='overview' || section==='team' || section==='history') && staff.error)
      || (section==='team' && members.error) || (section==='history' && audit.error)
      || ((section==='milestones' || section==='schedule' || milestoneId) && milestones.error)}/>
    <div className="dashboard-grid audit-workspace-grid">
    {section==='overview' && <><Card className="full-span" title="Summary" icon={FolderOpen}>
      {row.description && <p className="article-body preserve">{row.description}</p>}
      <p className="inline muted"><CalendarDays size={17}/> {pretty(row.planned_start)} – {pretty(row.planned_end)}</p>
      {tasks.isPending ? <Busy/> : tasks.isSuccess && <>
        <div className="progress-info"><span>Visible task progress</span><strong>{progress}%</strong></div><progress max={100} value={progress} aria-label="Visible task progress"/>
        <p className="muted">{completed} of {work.length} tasks completed</p></>}
    </Card><EngagementPhase engagement={row} user={user} people={staff.data ?? []}/></>}
    {section==='team' && <><Card className="full-span" title="Engagement team" icon={UsersRound}
      action={members.isSuccess && staff.isSuccess && can(user,'engagement:create') && [row.creator_id,row.lead_id].includes(user.id) ?
        <Button size="small" onClick={()=>setMemberEdit(true)}><UsersRound size={16}/> Edit team</Button> : undefined}>
      {staff.isPending || members.isPending ? <Busy/> : staff.isSuccess && members.isSuccess &&
        <div className="record-list">{staffInSpace.map(person=><div className="record-row" key={person.id}><Avatar name={person.full_name}/><div><strong>{person.full_name}</strong><small>{person.id===row.lead_id ? 'Engagement lead' : person.designation}</small></div></div>)}</div>}
    </Card>
    <EngagementWorkload key={row.id} engagementId={row.id} people={staffInSpace}
      ready={staff.isSuccess && members.isSuccess} openTask={setActive}/></>}
    {section==='schedule' && <EngagementSchedule key={row.id} engagement={row} tasks={tasks.data ?? []} milestones={milestones.data ?? []}
      pending={tasks.isPending || milestones.isPending} failed={tasks.isError || milestones.isError}
      openTask={setActive} openMilestone={selectMilestone}/>}
    {section==='milestones' && (milestones.isPending ? <Busy/> : milestones.isSuccess &&
      <ProjectMilestones className="full-span audit-milestones-card" items={milestones.data} editable={canEditMilestones}
        open={selectMilestone} add={()=>selectMilestone('new')}/>)}
    {section==='tasks' && <Card className="full-span" title="Tasks and subtasks" icon={ClipboardList}>
      {tasks.isPending ? <Busy/> : tasks.isSuccess && (work.length ? <div className="record-list">{renderTasks(null,0)}</div> : <Empty title="No visible tasks for this engagement"/>)}
    </Card>}
    {section==='history' && <Card className="full-span" title="Workspace activity">
      {tasks.isPending || staff.isPending || (work.length>0 && audit.isPending) ? <Busy/> :
        audit.data?.length ? <div className="record-list">{audit.data.map(line=><div className="record-row" key={line.id}><ClipboardList size={17}/>
        <div><strong>{work.find(task=>task.id===line.task_id)?.title} · {statusNames[line.status]}</strong><small>{staff.data?.find(person=>person.id===line.actor_id)?.full_name || 'Former employee'} · {pretty(line.created_at)}</small></div></div>)}</div> : <Empty title="No workspace activity yet"/>}
    </Card>}</div>
    {milestoneId && !milestones.isPending && (currentMilestone || milestoneId==='new' && canEditMilestones ?
      <MilestoneDialog audit key={milestoneId} projectId={row.id} item={currentMilestone ?? null}
        editable={canEditMilestones} close={()=>selectMilestone(null)}/> :
      <Dialog title="Milestone details" close={()=>selectMilestone(null)}><Empty title="Milestone unavailable"/></Dialog>)}
    {adding && <TaskEditor user={user} defaultEngagement={row.id} close={()=>setAdding(false)}/>}
    {active && <TaskDetails id={active} user={user} close={()=>setActive('')}/>}
    {memberEdit && <MemberEditor id={row.id} people={staff.data || []} initial={staffInSpace.map(p=>p.id)} close={()=>setMemberEdit(false)}/>}
  </>
}
function MemberEditor({id,people,initial,close}:{id:string;people:Person[];initial:string[];close:()=>void}) {
  const [selected,setSelected]=useState(initial)
  const save=useAction(()=>rpc('set_engagement_members',{target:id,members:selected}),['audit_engagement_members','tasks'],close)
  return <Dialog title="Edit engagement team" close={close}><div className="stack">
    <StaffPicker label="Engagement members" people={people} selected={selected} setSelected={setSelected}/>
    <ErrorText issue={save.error}/><div className="dialog-actions"><Button variant="primary" disabled={save.isPending} onClick={()=>save.mutate()}>Save team</Button></div>
  </div></Dialog>
}
function EngagementEditor({personList,close}:{personList:Person[];close:()=>void}) {
  const [members,setMembers]=useState<string[]>([])
  const add=useAction((input:Record<string,string>)=>rpc('create_engagement',{data:{...input,planned_start:input.planned_start || null,planned_end:input.planned_end || null},members}),
    ['audit_engagements','audit_engagement_members'],close)
  return <Dialog title="New audit engagement" close={close}><form className="form-grid" onSubmit={e=>{e.preventDefault();add.mutate(values(e.currentTarget))}}>
    <Field label="Engagement title" wide><input name="title" maxLength={160} required/></Field>
    <Field label="Audited office"><input name="audited_office" maxLength={120} required/></Field><Field label="Reference code"><input name="code" maxLength={40} required placeholder="e.g. HR-2026-01"/></Field>
    <Field label="Lead auditor" wide><select name="lead_id" required defaultValue=""><option value="" disabled>Choose the lead</option>{personList.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}</select></Field>
    <Field label="Planned start"><input name="planned_start" type="date"/></Field><Field label="Planned end"><input name="planned_end" type="date"/></Field>
    <Field label="Description" wide><textarea name="description" rows={3}/></Field>
    <StaffPicker label="Engagement members" people={personList} selected={members} setSelected={setMembers}/>
    <ErrorText issue={add.error}/><div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={add.isPending}>Create engagement</Button></div>
  </form></Dialog>
}
function ReviewerPicker({people,assignees,value,onChange}:{people:Person[];assignees:string[];value:string;onChange:(id:string)=>void}) {
  const id=useId()
  const [open,setOpen]=useState(false)
  const [search,setSearch]=useState<string|null>(null)
  const [highlight,setHighlight]=useState('')
  const options=[{id:'none',full_name:'No review required'},...people]
  const matches=options.filter(person=>person.full_name.toLowerCase().includes(search?.trim().toLowerCase() || ''))
  const enabled=matches.filter(person=>!assignees.includes(person.id))
  const active=enabled.find(person=>person.id===highlight)
  const optionId=(personId:string)=>id+'-'+personId
  useEffect(()=>{
    if (open && highlight) document.getElementById(id+'-'+highlight)?.scrollIntoView({block:'nearest'})
  },[id,open,highlight])
  const close=()=>{setOpen(false);setSearch(null);setHighlight('')}
  const choose=(personId:string)=>{onChange(personId);close()}
  return <div className="field reviewer-picker">
    <label htmlFor={id}>Independent reviewer</label>
    <div className="reviewer-combobox">
      <input id={id} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={open}
        aria-controls={id+'-options'} aria-activedescendant={open && active ? optionId(active.id) : undefined}
        placeholder="Search or choose a reviewer" value={search ?? options.find(person=>person.id===value)?.full_name ?? ''}
        onFocus={event=>{setOpen(true);event.currentTarget.select()}} onClick={()=>setOpen(true)} onBlur={close}
        onChange={event=>{setSearch(event.target.value);setOpen(true);setHighlight('')}}
        onKeyDown={event=>{
          if (event.key==='ArrowDown' || event.key==='ArrowUp') {
            event.preventDefault()
            setOpen(true)
            const current=enabled.findIndex(person=>person.id===highlight)
            const next=event.key==='ArrowDown' ? Math.min(current+1,enabled.length-1) : current<0 ? enabled.length-1 : Math.max(0,current-1)
            setHighlight(enabled[next]?.id || '')
          } else if (event.key==='Enter' && open) {
            event.preventDefault()
            if (active || enabled[0]) choose((active || enabled[0]).id)
          } else if (event.key==='Escape' && open) {
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }}/>
      <ChevronDown size={16} aria-hidden="true"/>
      <ul id={id+'-options'} role="listbox" aria-label="Reviewers" hidden={!open}>
        {matches.map(person=>{
          const disabled=assignees.includes(person.id)
          return <li key={person.id} id={optionId(person.id)} role="option" aria-selected={value===person.id}
            aria-disabled={disabled || undefined} data-highlighted={active?.id===person.id || undefined}
            onMouseDown={event=>event.preventDefault()} onClick={()=>{if(!disabled) choose(person.id)}}>
            {person.full_name}
          </li>
        })}
        {!matches.length && <li role="presentation" className="muted">No matching reviewers</li>}
      </ul>
    </div>
  </div>
}

export function TaskEditor({user,defaultEngagement,project,close}:{user:Profile;defaultEngagement?:string;project?:Engagement;close:()=>void}) {
  const [engagement,setEngagement]=useState(project?.id || defaultEngagement || '')
  const [templateId,setTemplateId]=useState('')
  const [confirmArchive,setConfirmArchive]=useState(false)
  const [title,setTitle]=useState('')
  const [description,setDescription]=useState('')
  const [priority,setPriority]=useState('normal')
  const [start,setStart]=useState('')
  const [due,setDue]=useState('')
  const [autoDue,setAutoDue]=useState(true)
  const [cadence,setCadence]=useState('')
  const [parent,setParent]=useState('')
  const [requestId]=useState(()=>crypto.randomUUID())
  const standalone=!engagement && !project
  const templates=useTaskTemplates(user.id,standalone && can(user,'task:create'))
  const template=templates.data?.find(row=>row.id===templateId)
  const archive=useAction(()=>rpc('archive_task_template',{template:templateId}),[taskTemplateKey],()=>{
    setTemplateId('')
    setConfirmArchive(false)
  })
  function shiftDue(value:string,duration?:number|null) {
    if (duration==null) return
    setDue(value ? day(value).plus({days:duration}).toISODate() ?? '' : '')
  }
  function chooseTemplate(id:string) {
    const selected=templates.data?.find(row=>row.id===id)
    setTemplateId(id)
    setConfirmArchive(false)
    setAutoDue(true)
    if (selected) {
      setTitle(selected.title)
      setDescription(selected.description)
      setPriority(selected.priority)
      if (selected.duration_days==null) setDue('')
      else shiftDue(start,selected.duration_days)
    }
  }
  const [assignees,setAssignees]=useState<string[]>([])
  const [reviewer,setReviewer]=useState(can(user,'task:review') ? user.id : '')
  const people=useDirectory(), workspaces=useWorkspaces(), members=useMembers(engagement)
  const parents=useRows<Task>('tasks')
  const selectedWorkspace=project || workspaces.data?.find(row=>row.id===engagement)
  const isProjectActivity=selectedWorkspace?.kind==='project'
  const projectManager=isProjectActivity && [selectedWorkspace.creator_id,selectedWorkspace.lead_id].includes(user.id)
  const reviewers=useQuery({queryKey:['project-reviewers',engagement],enabled:selectedWorkspace?.kind==='audit',
    queryFn:()=>rpc<{id:string}[]>('project_reviewers',{project_id:engagement})})
  const peopleInSpace=(people.data || []).filter(person=>!engagement || projectManager || members.data?.some(member=>member.user_id===person.id))
  const eligibleReviewers=isProjectActivity ? people.data || [] : engagement
    ? peopleInSpace.filter(person=>reviewers.data?.some(row=>row.id===person.id))
    : peopleInSpace
  const reviewerValue=isProjectActivity && reviewer==='none' ? reviewer :
    !assignees.includes(reviewer) && eligibleReviewers.some(person=>person.id===reviewer) ? reviewer : ''
  const recurring=standalone && !parent && !!cadence
  const create=useAction((input:Record<string,string>)=>{
    const {repeat_through,...fields}=input
    const data={...fields,estimated_minutes:input.estimated_minutes || null,engagement_id:engagement || null,parent_id:input.parent_id || null,
      reviewer_id:reviewerValue==='none' ? null : reviewerValue,starts_on:input.starts_on || null,due_on:input.due_on || null}
    if (recurring) return rpc('schedule_recurring_task',{request_id:requestId,data,assignees,cadence,final_day:repeat_through || null})
    return rpc(isProjectActivity ? 'create_project_activity' : 'create_task',{data,assignees})
  },[...workKeys,recurringTasksKey],close)
  return <Dialog title={project ? 'New activity' : 'New task'} close={close}><form className="form-grid" onSubmit={e=>{e.preventDefault();create.mutate(values(e.currentTarget))}}>
    {standalone && <Field label="Task template" wide><select aria-label="Task template" value={templateId} onChange={event=>chooseTemplate(event.target.value)}>
      <option value="">Blank task</option>
      {templates.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
    </select></Field>}
    {template && <div className="wide actions">
      {template.duration_days!==null && <small className="muted">The due date follows the chosen start date until you edit it.</small>}
      {confirmArchive ? <>
        <Button onClick={()=>setConfirmArchive(false)}>Keep template</Button>
        <Button variant="danger" disabled={archive.isPending} onClick={()=>archive.mutate()}>Confirm archive</Button>
      </> : <Button onClick={()=>setConfirmArchive(true)}>Archive template</Button>}
    </div>}
    <Field label={project ? 'Activity title' : 'Task title'} wide><input name="title" maxLength={160} required value={title} onChange={event=>setTitle(event.target.value)}/></Field>
    {!project && <><Field label="Engagement"><select value={engagement} onChange={e=>{setEngagement(e.target.value);setAssignees([]);setParent('');setCadence('');setTemplateId('');setConfirmArchive(false)}}>
      <option value="">Standalone task</option>{workspaces.data?.filter(item=>!item.archived_at).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>
    <Field label="Parent task"><select name="parent_id" value={parent} onChange={event=>{setParent(event.target.value);setCadence('')}}><option value="">None</option>
      {parents.data?.filter(item=>item.engagement_id===(engagement || null)).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></Field></>}
    {standalone && !parent && <Field label="Repeats" wide><select aria-label="Repeats" value={cadence} onChange={event=>setCadence(event.target.value)}>
      <option value="">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
    </select></Field>}
    {recurring && <>
      <Field label="Repeat through (optional)" wide><input type="date" name="repeat_through" min={start || now().toISODate()!}/></Field>
      <p className="muted wide">CIAS creates each assignment on its start date in Philippine time. Monthly schedules use the last day in shorter months.</p>
    </>}
    <Field label="Start date"><input name="starts_on" type="date" required={recurring} min={recurring ? now().toISODate()! : undefined} value={start} onChange={event=>{
      setStart(event.target.value)
      if (standalone && autoDue) shiftDue(event.target.value,template?.duration_days)
    }}/></Field>
    <Field label="Due date"><input name="due_on" type="date" value={due} onChange={event=>{setDue(event.target.value);setAutoDue(false)}}/></Field>
    <Field label="Estimated effort (minutes, optional)"><EffortInput name="estimated_minutes"/></Field>
    <Field label="Priority"><select name="priority" value={priority} onChange={event=>setPriority(event.target.value)}>{['low','normal','high','urgent'].map(item=><option key={item}>{item}</option>)}</select></Field>
    {isProjectActivity ? <ReviewerPicker people={eligibleReviewers} assignees={assignees} value={reviewerValue} onChange={setReviewer}/> :
      <Field label="Independent reviewer"><select name="reviewer_id" aria-label="Independent reviewer" required
        value={reviewerValue} onChange={event=>setReviewer(event.target.value)}>
        <option value="" disabled>Choose a reviewer</option>
        {eligibleReviewers.map(person=><option key={person.id} disabled={assignees.includes(person.id)} value={person.id}>{person.full_name}</option>)}
      </select></Field>}
    <Field label="Description" wide><textarea name="description" rows={3} value={description} onChange={event=>setDescription(event.target.value)}/></Field>
    <StaffPicker label={project ? 'Assign employees' : 'Assignees'} people={peopleInSpace} selected={assignees} setSelected={setAssignees}/>
    {project && <p className="muted wide">{assignees.length} selected. {projectManager ? 'Assigned employees and reviewers join the project team.' : 'Choose one or more project members.'}</p>}
    <ErrorText issue={create.error || people.error || workspaces.error || members.error || parents.error || reviewers.error || templates.error || archive.error}/>
    <div className="dialog-actions wide"><Button type="submit" variant="primary" disabled={create.isPending || archive.isPending || !assignees.length || !reviewerValue}>{recurring ? 'Schedule recurring task' : project ? 'Assign activity' : 'Assign task'}</Button></div>
  </form></Dialog>
}
type Activity={id:number;task_id:string;actor_id:string;status:string;note:string|null;created_at:string}
export function TaskDetails({user,id,close}:{user:Profile;id:string;close:()=>void}) {
  const query=useQuery({queryKey:['tasks','detail',id],queryFn:()=>unwrap<Task|null>(db.from('tasks').select('*').eq('id',id).maybeSingle())})
  const people=useDirectory(), names=(person?:string|null)=>people.data?.find(row=>row.id===person)?.full_name || 'Former employee'
  const workspaces=useWorkspaces()
  const children=useQuery({queryKey:['tasks','children',id],queryFn:()=>unwrap<Task[]>(db.from('tasks').select('*').eq('parent_id',id).order('created_at'))})
  const assignees=useQuery({queryKey:['task_assignees',id],queryFn:()=>unwrap<{user_id:string}[]>(db.from('task_assignees').select('user_id').eq('task_id',id))})
  const comments=useQuery({queryKey:['task_comments',id],queryFn:()=>unwrap<{id:string;author_id:string;body:string;created_at:string}[]>(db.from('task_comments').select('*').eq('task_id',id).order('created_at').limit(500))})
  const history=useQuery({queryKey:['task_activity',id],queryFn:()=>unwrap<Activity[]>(db.from('task_activity').select('*').eq('task_id',id).order('id',{ascending:false}))})
  const [body,setBody]=useState(''), [note,setNote]=useState(''), [child,setChild]=useState('')
  const today=now().toISODate()!
  const [completedOn,setCompletedOn]=useState(today)
  const status=useAction((next:string)=>rpc('transition_task',{target:id,next_status:next,note_text:note || null,
    completed_date:next==='submitted' || (next==='completed' && query.data?.reviewer_id===null) ? completedOn : null}),workKeys,()=>setNote(''))
  const comment=useAction(()=>unwrap(db.from('task_comments').insert({task_id:id,body})),['task_comments'],()=>setBody(''))
  const task=query.data
  const project=workspaces.data?.find(row=>row.id===task?.engagement_id && row.kind==='project')
  const dependencies=useTaskDependencies(project?.id)
  const prerequisites=dependencies.data?.filter(row=>row.task_id===id) ?? []
  const blocked=prerequisites.some(row=>row.status!=='completed')
  const dependencyPending=!!project && !dependencies.isSuccess
  const assigned=assignees.data?.some(row=>row.user_id===user.id)
  const isProjectActivity=!!project
  const workflow=useWorkflowSettings()
  const [confirmCancel,setConfirmCancel]=useState(false)
  const [saveTemplate,setSaveTemplate]=useState(false)
  const [templateSaved,setTemplateSaved]=useState(false)
  const manager=task?.creator_id===user.id && can(user,'task:create')
  const review=task && taskInReview(task.status) && task.reviewer_id===user.id && task.submitted_by!==user.id &&
    (isProjectActivity || can(user,'task:review'))
  if (saveTemplate && task) return <SaveTaskTemplate taskId={id} close={()=>setSaveTemplate(false)} saved={()=>{setSaveTemplate(false);setTemplateSaved(true)}}/>
  if (child) return <TaskDetails key={child} user={user} id={child} close={()=>setChild('')}/>
  return <Dialog title={task?.title || 'Task details'} close={close}><div className="stack">
    <ErrorText issue={query.error || assignees.error || comments.error || history.error || children.error || status.error || comment.error || dependencies.error}/>
    {query.isPending ? <Busy/> : !task ? <Empty title="This task is unavailable"/> : <>
      <div className="actions"><Status task status={task.status}/><span className="badge">{task.priority} priority</span>{task.due_on && <span className="inline muted"><CalendarDays size={16}/> Due {pretty(task.due_on)}</span>}</div>
      {task.engagement_id===null && can(user,'task:create') && <div className="actions">
        <Button onClick={()=>{setTemplateSaved(false);setSaveTemplate(true)}}>Save as task template</Button>
        {templateSaved && <span role="status">Task template saved.</span>}
      </div>}
      {task.description && <p className="preserve">{task.description}</p>}
      <div className="task-people"><span><strong>Assignees</strong> {assignees.data?.map(row=>names(row.user_id)).join(', ') || '—'}</span><span><strong>Reviewer</strong> {task.reviewer_id ? names(task.reviewer_id) : 'No review required'}</span>
        {task.submitted_by && <span><strong>Submitted by</strong> {names(task.submitted_by)}</span>}
        {task.work_completed_on && <span><strong>Work completed</strong> {pretty(task.work_completed_on)}</span>}
        {task.reviewed_by && <span><strong>Reviewed by</strong> {names(task.reviewed_by)}</span>}</div>
      <TaskEffort key={task.id} task={task} userId={user.id} assigned={!!assigned} canEstimate={manager}/>
      {children.data?.length ? <div><h3>Subtasks</h3><div className="record-list">{children.data.map(row=><TaskRow key={row.id} task={row} open={setChild}/>)}</div></div> : null}
      {project && dependencies.isSuccess && <TaskDependencies taskId={id} project={project.id} items={prerequisites} open={setChild}
        editable={!project.archived_at && (project.lead_id===user.id || project.creator_id===user.id || task.creator_id===user.id && can(user,'task:create'))}/> }
      {review && <Field label="Review note (required for revision)"><textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={4000} rows={2}/></Field>}
      {assigned && task.status==='in_progress' && <Field label="Work completed on">
        <input type="date" min={task.starts_on || undefined} max={today} value={completedOn} onChange={event=>setCompletedOn(event.target.value)} required/>
      </Field>}
      <div className="actions">
        {assigned && ['assigned','todo','needs_revision'].includes(task.status) && <Button variant="primary" disabled={status.isPending || blocked || dependencyPending} onClick={()=>status.mutate('in_progress')}>Start work</Button>}
        {assigned && task.status==='in_progress' && <Button variant="primary" disabled={status.isPending || blocked || dependencyPending || !completedOn || completedOn>today || !!task.starts_on && completedOn<task.starts_on}
          onClick={()=>status.mutate(task.reviewer_id ? 'submitted' : 'completed')}>{task.reviewer_id ? 'Submit for review' : 'Mark complete'}</Button>}
        {assigned && task.status==='assigned' && <Button disabled={status.isPending} onClick={()=>status.mutate('todo')}>Mark not started</Button>}
        {manager && ['assigned','todo','in_progress','needs_revision'].includes(task.status) && <Button disabled={status.isPending} onClick={()=>status.mutate('on_hold')}>Put on hold</Button>}
        {manager && task.status==='on_hold' && task.resume_status && <Button disabled={status.isPending || blocked || dependencyPending} onClick={()=>status.mutate(task.resume_status!)}>Resume work</Button>}
        {manager && taskOpen(task.status) && (confirmCancel ? <>
          <Button disabled={status.isPending} onClick={()=>setConfirmCancel(false)}>Keep task</Button>
          <Button variant="danger" disabled={status.isPending} onClick={()=>status.mutate('cancelled')}>Confirm cancellation</Button>
        </> : <Button variant="danger" disabled={status.isPending} onClick={()=>setConfirmCancel(true)}>Cancel task</Button>)}
        {review && task.status==='submitted' && <Button disabled={status.isPending} onClick={()=>status.mutate('under_review')}>Begin review</Button>}
        {review && <><Button disabled={status.isPending || !note.trim()} onClick={()=>status.mutate('needs_revision')}>Request revision</Button>
          <Button variant="primary" disabled={status.isPending || blocked || dependencyPending} onClick={()=>status.mutate('completed')}>Approve completion</Button></>}
      </div>
      <div><h3>Comments</h3><div className="record-list">{comments.data?.map(item=><div key={item.id} className="record-row"><Avatar name={names(item.author_id)}/>
        <div><strong>{names(item.author_id)}</strong><small>{pretty(item.created_at)}</small><p className="preserve">{item.body}</p></div></div>)}</div></div>
      <form className="stack" onSubmit={e=>{e.preventDefault();comment.mutate()}}><Field label="Add a comment"><textarea value={body} onChange={e=>setBody(e.target.value)} rows={2} required maxLength={4000}/></Field>
        <div className="actions"><Button type="submit" disabled={comment.isPending || !body.trim()}>Post comment</Button></div></form>
      <div><h3>Activity history</h3><ul className="simple-list">{history.data?.map(item=><li key={item.id}><div><strong>{workflowName('task',item.status,workflow.data)}</strong><small>{names(item.actor_id)} · {pretty(item.created_at)}</small>{item.note && <p className="preserve">{item.note}</p>}</div></li>)}</ul></div>
    </>}
  </div></Dialog>
}

