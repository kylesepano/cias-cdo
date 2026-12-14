import { ArrowDownRight, ArrowRight, BellRing, CalendarDays, Cake, ChevronLeft, ChevronRight, ClipboardList, FolderOpen, ListChecks, Megaphone, MessageSquare, Settings2, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { can,day,db,now,pretty,rpc,unwrap,useDirectory,useRows,type Alert,type Notice,type Profile,type Task } from '../data'
import { birthdayEvents,expandEvents } from '../recurrence'
import { Avatar,Button,Card,Dialog,Empty,ErrorText,Status } from '../ui/controls'
import { pages,useCategories,useEvents,useExceptions } from '../calendar-data'
import { usePendingLeave, usePendingLeaveCancellations } from '../leave-data'
import { useMarkNotificationRead } from '../notification-data'
import { availabilityLabels, useEmployeeAvailability } from '../employee-availability'
import { taskOpen } from '../workflows'
import { scheduleCategories, scheduleHref, sourceSchedule, useAssignedTasks, useMemberWorkspaces } from '../workspace-schedule'

type WidgetSetting = { label:string; hidden:boolean }

function readLayout(key:string):WidgetSetting[] {
  try {
    const value:unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter(item=>item && typeof item.label==='string' && typeof item.hidden==='boolean') : []
  } catch {
    return []
  }
}

export default function Dashboard({user}:{user:Profile}) {
  const [today,setToday]=useState(now)
  useEffect(()=>{
    const timer=setInterval(()=>setToday(now()),30_000)
    return ()=>clearInterval(timer)
  },[])
  const todayIso=today.toISODate()!
  const [month,setMonth]=useState(today.startOf('month'))
  const [activeDay,setActiveDay]=useState(todayIso)
  const layoutKey='cias-dashboard-layout-'+user.id
  const [layout,setLayout]=useState(()=>readLayout(layoutKey))
  const [customizing,setCustomizing]=useState(false)
  const [layoutError,setLayoutError]=useState('')
  const from = month.startOf('week').toUTC().toISO()!
  const to = month.endOf('month').endOf('week').plus({milliseconds:1}).toUTC().toISO()!
  const events=useEvents(from,to), exceptions=useExceptions(), categories=useCategories(), people=useDirectory()
  const weekFrom=today.startOf('day').toUTC().toISO()!, weekTo=today.startOf('day').plus({days:7}).toUTC().toISO()!
  const weekEvents=useEvents(weekFrom,weekTo)
  const availability=useEmployeeAvailability(todayIso)
  const notices=useQuery({queryKey:['announcements','dashboard'],queryFn:()=>unwrap<Notice[]>(
    db.from('announcements').select('*').not('released_at','is',null).is('archived_at',null)
      .or('expires_at.is.null,expires_at.gt.'+now().toUTC().toISO())
      .order('pinned',{ascending:false}).order('created_at',{ascending:false}).limit(4)),refetchInterval:30_000})
  const workspaces=useMemberWorkspaces(user.id), assignments=useAssignedTasks(user.id)
  const projectActivities=useQuery({queryKey:['project-activities','dashboard'],queryFn:()=>pages<{engagement_id:string;status:string}>((first,last)=>
    db.rpc('project_activities').select('id,engagement_id,status').order('id').range(first,last))})
  const reviewQueue=useQuery({queryKey:['tasks','review-queue',user.id],queryFn:()=>pages<Task>((first,last)=>
    db.from('tasks').select('*').eq('reviewer_id',user.id).in('status',['submitted','under_review']).order('id').range(first,last))})
  const unreadNotices=useQuery({queryKey:['notifications','unread-announcements'],queryFn:async()=>{
    const {count,error}=await db.from('notifications').select('id',{count:'exact',head:true})
      .eq('title','New announcement').is('read_at',null)
    if (error) throw new Error(error.message)
    return count ?? 0
  }})
  const activity=useRows<Alert>('notifications','created_at',4)
  const markNotificationRead=useMarkNotificationRead()
  const pendingLeave=usePendingLeave(user.id,can(user,'leave:approve'))
  const pendingCancellations=usePendingLeaveCancellations(user)
  const unread=useQuery({queryKey:['conversation_unread'],queryFn:()=>rpc<{unread:number}[]>('conversation_unread'),refetchInterval:15000})
  const work=assignments.data ?? []
  const open=work.filter(item=>taskOpen(item.status))
  const overdue=open.filter(item=>!!item.due_on && item.due_on<todayIso)
  const dueToday=open.filter(item=>item.due_on===todayIso)
  const reviews=reviewQueue.data ?? []
  const engagements=(workspaces.data ?? []).filter(item=>item.kind==='audit')
  const pendingApprovals=reviews.length+(pendingLeave.data ?? 0)+(pendingCancellations.data ?? 0)
  const activityByProject=new Map<string,{completed:number; total:number}>()
  for (const task of projectActivities.data ?? []) {
    if (task.status==='cancelled') continue
    const group=activityByProject.get(task.engagement_id) ?? {completed:0,total:0}
    group.total++
    if (task.status==='completed') group.completed++
    activityByProject.set(task.engagement_id,group)
  }
  const activeProjects=(workspaces.data ?? []).filter(project=>{
    if (project.workflow_status==='completed' || project.workflow_status==='cancelled' || project.workflow_status==='on_hold') return false
    const group=activityByProject.get(project.id)
    return project.kind==='project' && !project.archived_at && (!project.planned_start || project.planned_start<=todayIso) &&
      (!group || group.completed<group.total)
  })
  const birthdays=(people.data || []).filter(person=>person.birth_month===today.month)
  const schedule=[
    ...expandEvents([...(events.data || []),...birthdayEvents(people.data || [])],exceptions.data || [],from,to),
    ...sourceSchedule(work,workspaces.data ?? [],from,to),
  ].sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))
  const selected=day(activeDay)
  const agenda=schedule.filter(item=>day(item.start)<selected.plus({days:1}) &&
    (item.end ? day(item.end)>selected : day(item.start)>=selected))
  const weekSchedule=expandEvents(weekEvents.data ?? [],exceptions.data ?? [],weekFrom,weekTo)
  const upcoming=weekSchedule.filter(item=>!item.event.managed_leave && day(item.end ?? item.start)>=today)
  const leaveToday=weekSchedule.filter(item=>item.event.managed_leave && day(item.start)<today.startOf('day').plus({days:1}))
  const ownAvailability=availability.ready ? availability.forEmployee(user.id) : null
  const scheduleLoading=weekEvents.isPending || exceptions.isPending
  const weekStart=month.startOf('week')
  const calendarDays=Array.from({length:Math.round(month.endOf('month').endOf('week').startOf('day').diff(weekStart,'days').days)+1},
    (_,index)=>weekStart.plus({days:index}))
  const stats=[
    {label:'My active tasks',value:assignments.data && open.length,icon:ClipboardList,to:'/tasks?queue=mine',className:'mint'},
    {label:'Tasks due today',value:assignments.data && dueToday.length,icon:CalendarDays,to:'/tasks?queue=today',className:'blue'},
    {label:'Overdue tasks',value:assignments.data && overdue.length,icon:ClipboardList,to:'/tasks?queue=overdue',className:'sand'},
    {label:'Upcoming meetings',value:!scheduleLoading && !weekEvents.error && !exceptions.error ? upcoming.filter(item=>item.event.category_id==='meeting').length : undefined,detail:'Next 7 calendar days',icon:UsersRound,to:'/',className:'violet'},
    {label:'Upcoming events',value:!scheduleLoading && !weekEvents.error && !exceptions.error ? upcoming.length : undefined,detail:'Next 7 calendar days',icon:CalendarDays,to:'/',className:'blue'},
    {label:'Unread messages',value:unread.data?.reduce((sum,row)=>sum+row.unread,0),icon:MessageSquare,to:'/messages',className:'violet'},
    {label:'Unread announcements',value:unreadNotices.data,icon:Megaphone,to:'/announcements',className:'sand'},
    {label:'Active projects',value:workspaces.data && projectActivities.data ? activeProjects.length : undefined,icon:FolderOpen,to:'/projects',className:'mint'},
    {label:'My engagements',value:workspaces.data && engagements.length,icon:FolderOpen,to:'/engagements',className:'sand'},
    {label:'Employees on leave today',value:!scheduleLoading && !weekEvents.error && !exceptions.error ? new Set(leaveToday.map(item=>item.event.owner_id ?? item.event.id)).size : undefined,icon:UsersRound,to:'/',className:'blue'},
  ]
  if (can(user,'leave:approve') || can(user,'task:review') || reviews.length || pendingCancellations.data) {
    stats.push({label:'Pending approvals',value:pendingApprovals,icon:ListChecks,to:'/dashboard#approval-queue',className:'sand'})
  }
  const orderedWidgets = [...new Set([...layout.map(item=>item.label),...stats.map(item=>item.label)])].flatMap(label=>{
    const stat=stats.find(item=>item.label===label)
    return stat ? [{...stat, hidden:layout.find(item=>item.label===label)?.hidden ?? false}] : []
  })
  function saveLayout(next:WidgetSetting[]) {
    try {
      localStorage.setItem(layoutKey,JSON.stringify(next))
      setLayout(next)
      setLayoutError('')
    } catch {
      setLayoutError('Dashboard layout could not be saved on this device.')
    }
  }
  function moveWidget(index:number,offset:number) {
    const next=orderedWidgets.map(({label,hidden})=>({label,hidden}))
    const [item]=next.splice(index,1)
    next.splice(index+offset,0,item)
    saveLayout(next)
  }
  function moveMonth(step:number) {
    const next=month.plus({months:step})
    setMonth(next)
    setActiveDay(next.hasSame(today,'month') ? today.toISODate()! : next.toISODate()!)
  }
  return <>
    <section className="welcome">
      <div className="welcome-art" aria-hidden="true"><i/><i/><i/><i/></div>
      <div className="welcome-content">
        <h1>Good {today.hour<12 ? 'morning' : today.hour<18 ? 'afternoon' : 'evening'}, {user.full_name}.</h1>
        <p className="dashboard-person">{user.designation}{!scheduleLoading && !weekEvents.error && !exceptions.error &&
          (ownAvailability ? ' · '+availabilityLabels[ownAvailability.status] : '')}</p>
        <div className="actions">
          <Button asChild className="hero-button"><Link to="/tasks">View my tasks <ArrowRight size={16}/></Link></Button>
          <Button asChild className="calendar-hero-button"><Link to="/"><CalendarDays size={16}/> Calendar</Link></Button>
        </div>
      </div>
      <time className="welcome-date" dateTime={today.toISO()!}>
        <span>{today.toFormat('EEEE')}</span><strong>{today.toFormat('dd')}</strong><span>{today.toFormat('MMMM yyyy')}</span>
        <span>{today.toFormat('h:mm a')} PHT</span>
      </time>
    </section>
    <div className="dashboard-actions" aria-label="Dashboard quick actions">
      {can(user,'task:create') && <Button asChild size="small"><Link to="/tasks?action=new">Create task</Link></Button>}
      <Button asChild size="small"><Link to="/messages?action=new">Compose message</Link></Button>
      <Button asChild size="small"><Link to="/leave?action=new">File leave</Link></Button>
      <Button asChild size="small"><Link to="/reports">Record accomplishment</Link></Button>
      {can(user,'task:create') && <Button asChild size="small"><Link to="/projects?action=new">Create project</Link></Button>}
      {can(user,'notices:manage') && <Button asChild size="small"><Link to="/announcements?action=new">Post announcement</Link></Button>}
      <Button size="small" onClick={()=>setCustomizing(true)}><Settings2 size={15}/> Customize widgets</Button>
    </div>
    <section id="approval-queue" aria-label="Approval queue">
    {!!pendingLeave.data && <Link to="/leave?view=review" className="dashboard-leave-notice card">
      <span className="stat-icon sand"><BellRing size={19}/></span>
      <div><strong>{pendingLeave.data} {pendingLeave.data===1 ? 'leave request needs' : 'leave requests need'} review</strong>
        <small>Open the leave queue to approve or deny.</small></div><ArrowRight size={18}/>
    </Link>}
    {!!pendingCancellations.data && <Link to="/leave?view=review&status=cancellation" className="dashboard-leave-notice card">
      <span className="stat-icon sand"><BellRing size={19}/></span>
      <div><strong>{pendingCancellations.data} {pendingCancellations.data===1 ? 'leave cancellation needs' : 'leave cancellations need'} confirmation</strong>
        <small>Confirm or decline requests to cancel approved leave.</small></div><ArrowRight size={18}/>
    </Link>}
    {!!reviews.length && <Link to="/tasks?queue=review" className="dashboard-leave-notice card">
      <span className="stat-icon sand"><ListChecks size={19}/></span>
      <div><strong>{reviews.length} {reviews.length===1 ? 'task needs' : 'tasks need'} review</strong></div><ArrowRight size={18}/>
    </Link>}
    </section>
    <div className="stat-grid">
      {orderedWidgets.filter(item=>!item.hidden).map(({label,value,detail,icon:Icon,to,className})=><Link className="stat card" key={label} to={to}>
        <div><span className={'stat-icon '+className}><Icon size={19}/></span><ArrowDownRight className="stat-arrow" size={16}/></div>
        <strong>{value ?? '—'}</strong><h2>{label}</h2>{detail && <p>{detail}</p>}</Link>)}
    </div>
    {customizing && <Dialog title="Customize dashboard widgets" close={()=>setCustomizing(false)}>
      <p className="muted">Changes save on this device.</p>
      <ul className="dashboard-layout-list">{orderedWidgets.map(({label,hidden},index)=><li key={label}>
        <label className="check"><input type="checkbox" checked={!hidden} onChange={event=>saveLayout(orderedWidgets.map(item=>
          ({label:item.label,hidden:item.label===label ? !event.target.checked : item.hidden})))}/>{label}</label>
        <div className="actions">
          <Button size="small" aria-label={'Move '+label+' up'} disabled={index===0} onClick={()=>moveWidget(index,-1)}>Up</Button>
          <Button size="small" aria-label={'Move '+label+' down'} disabled={index===orderedWidgets.length-1} onClick={()=>moveWidget(index,1)}>Down</Button>
        </div>
      </li>)}</ul>
      {layoutError && <p role="alert" className="error">{layoutError}</p>}
      <div className="dialog-actions"><Button onClick={()=>saveLayout([])}>Restore default layout</Button></div>
    </Dialog>}
    <ErrorText issue={events.error || weekEvents.error || exceptions.error || categories.error || people.error || assignments.error || reviewQueue.error ||
      notices.error || unread.error || unreadNotices.error || workspaces.error || projectActivities.error || activity.error || pendingLeave.error || pendingCancellations.error}/>
    <div className="dashboard-grid">
      <Card title="Office schedule" icon={CalendarDays} description="Upcoming events in Philippine time" action={<Link className="text-link" to="/calendar">Full calendar <ArrowRight size={14}/></Link>}>
        <div className="schedule-grid">
          <div className="mini-calendar">
            <div className="mini-head"><strong>{month.toFormat('MMMM yyyy')}</strong><div className="actions">
              <Button variant="ghost" size="icon" aria-label="Previous month" onClick={()=>moveMonth(-1)}><ChevronLeft size={16}/></Button>
              <Button variant="ghost" size="icon" aria-label="Next month" onClick={()=>moveMonth(1)}><ChevronRight size={16}/></Button>
            </div></div>
            <div className="date-grid">
              {['M','T','W','T','F','S','S'].map((label,index)=><span key={index}>{label}</span>)}
              {calendarDays.map(date=>{
                const iso=date.toISODate()!
                return <button key={iso} className={[(date.month!==month.month?'outside':''),(iso===activeDay?'chosen':'')].join(' ')}
                  aria-label={date.toFormat('MMMM d, yyyy')} aria-pressed={activeDay===iso} onClick={()=>setActiveDay(iso)}>
                  {date.day}{schedule.some(item=>day(item.start).toISODate()===iso) && <i/>}
                </button>
              })}
            </div>
          </div>
          <div className="agenda">
            <h3>{activeDay===todayIso ? 'Today’s agenda' : selected.toFormat('EEEE, MMMM d')}</h3>
            {agenda.length ? agenda.map(item=>{
              const category=[...(categories.data ?? []),...scheduleCategories].find(row=>row.id===item.event.category_id)
              return <Link className="agenda-row" key={item.id} to={scheduleHref(item)}>
                <span style={{background:category?.color}}/><div><strong>{item.title}</strong>
                <small>{day(item.start).toFormat('EEE, MMM d')} · {item.allDay ? 'All day' : day(item.start).toFormat('h:mm a')}</small></div>
              </Link>
            }) : <Empty title="Nothing scheduled for this date"/>}
          </div>
        </div>
      </Card>
      <Card title="Announcements" icon={Megaphone} description="Latest notices from the office" action={<Link className="text-link" to="/announcements">View all <ArrowRight size={14}/></Link>}>
        {notices.data?.length ? <div className="record-list">{notices.data.map(item=><Link to={'/announcements?notice='+item.id} key={item.id} className="record-row"><span className="stat-icon sand"><Megaphone size={17}/></span>
          <div><strong>{item.title}</strong><small>{pretty(item.created_at)}</small></div></Link>)}</div> :
          <Empty title="You're all caught up" detail="New office notices will appear here."/>}
      </Card>
      <Card title="My assignments" icon={ClipboardList} action={<Link className="text-link" to="/tasks">View tasks <ArrowRight size={14}/></Link>}>
        {open.length ? <div className="record-list">{open.slice(0,5).map(item=><Link key={item.id} to={'/tasks?task='+item.id} className="record-row"><ListChecks size={18}/>
          <div><strong>{item.title}</strong><small>{item.due_on ? 'Due '+pretty(item.due_on) : 'No due date'}</small></div><Status task status={item.status}/></Link>)}</div> : <Empty title="No open assignments"/>}
      </Card>
      {(can(user,'task:review') || reviews.length>0) && <Card title="Pending reviews" icon={ListChecks} action={<Link className="text-link" to="/tasks?queue=review">Review queue <ArrowRight size={14}/></Link>}>
        {reviews.length ? <div className="record-list">{reviews.map(item=><Link key={item.id} to={'/tasks?task='+item.id} className="record-row"><ListChecks size={18}/><strong>{item.title}</strong><Status task status={item.status}/></Link>)}</div> : <Empty title="No tasks awaiting review"/>}
      </Card>}
      <Card title="My engagements" icon={FolderOpen} action={<Link className="text-link" to="/engagements">View all <ArrowRight size={14}/></Link>}>
        {engagements.length ? <div className="record-list">{engagements.slice(0,5).map(item=><Link key={item.id} to={'/engagements/'+item.id} className="record-row"><FolderOpen size={18}/><div><strong>{item.title}</strong><small>{item.code} · {item.audited_office}</small></div></Link>)}</div> :
          <Empty title="No assigned engagements"/>}
      </Card>
      <Card title="Birthdays this month" icon={Cake} action={<Link className="text-link" to="/employees">Directory <ArrowRight size={14}/></Link>}>
        {birthdays.length ? <div className="record-list">{birthdays.map(person=><Link to="/employees" key={person.id} className="record-row"><Avatar name={person.full_name}/><div><strong>{person.full_name}</strong><small>{today.toFormat('MMMM')} {person.birth_day}</small></div><Cake size={18}/></Link>)}</div> : <Empty title="No shared birthdays this month"/>}
      </Card>
      <Card title="Recent activity" icon={BellRing} action={<Link className="text-link" to="/notifications">Notifications <ArrowRight size={14}/></Link>}>
        <ErrorText issue={markNotificationRead.error}/>
        {activity.data?.length ? <div className="record-list">{activity.data.map(item=><Link to={item.href} key={item.id} className="record-row" onClick={()=>{
          if (!item.read_at) markNotificationRead.mutate(item.id)
        }}><BellRing size={18}/><div><strong>{item.title}</strong><small>{pretty(item.created_at)}</small></div></Link>)}</div> : <Empty title="No recent activity"/>}
      </Card>
    </div>
  </>
}

