import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Copy, List, Pencil, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { canEditCalendarEvent,useCalendarEventList,useCategories,useRemoveCalendarEvent } from '../calendar-data'
import { day,type Profile } from '../data'
import type { EventRow } from '../recurrence'
import { EventEditor } from '../ui/CalendarEventEditor'
import { Busy,Button,Card,Dialog,Empty,ErrorText,PageTitle } from '../ui/controls'

const pageSize=25
const repeatLabels:Record<string,string>={ DAILY:'Daily',WEEKLY:'Weekly',MONTHLY:'Monthly',YEARLY:'Yearly' }
const visibilityLabels:Record<string,string>={ office:'Office',private:'Private',selected:'Selected employees',engagement:'Workspace' }

export default function Events({user}:{user:Profile}) {
  const events=useCalendarEventList(), categories=useCategories()
  const [search,setSearch]=useState('')
  const [category,setCategory]=useState('')
  const [repeat,setRepeat]=useState('')
  const [period,setPeriod]=useState('')
  const [page,setPage]=useState(0)
  const [editor,setEditor]=useState<EventRow|'new'|null>(null)
  const [duplicate,setDuplicate]=useState<EventRow|null>(null)
  const [removing,setRemoving]=useState<EventRow|null>(null)
  const remove=useRemoveCalendarEvent(()=>setRemoving(null))
  const categoryLabels=new Map(categories.data?.map(item=>[item.id,item]))
  const query=search.trim().toLowerCase()
  const currentTime=Date.now()
  const matches=(events.data ?? []).filter(event=>
    (!category || event.category_id===category) &&
    (!repeat || Boolean(event.rrule)===(repeat==='recurring')) &&
    (!period || (!event.rrule && (Date.parse(event.ends_at ?? event.starts_at)>=currentTime)===(period==='upcoming'))) &&
    (event.title.toLowerCase().includes(query) || event.location.toLowerCase().includes(query)))
  const pages=Math.ceil(matches.length/pageSize)
  const current=Math.min(page,Math.max(0,pages-1))
  const first=current*pageSize
  return <>
    <PageTitle title="Events" icon={List} description="Find saved events and recurring series, including those outside the current calendar view.">
      <Button asChild><Link to="/"><CalendarDays size={16}/> Calendar</Link></Button>
      <Button variant="primary" onClick={()=>setEditor('new')} disabled={!categories.data?.length}><CalendarPlus size={17}/> New event</Button>
    </PageTitle>
    <Card className="event-list-card">
      <div className="work-filters event-list-filters">
        <label className="search"><Search size={16} aria-hidden="true"/><input type="search" aria-label="Search events"
          placeholder="Search title or location" value={search} onChange={event=>{setSearch(event.target.value);setPage(0)}}/></label>
        <select aria-label="Event category" value={category} onChange={event=>{setCategory(event.target.value);setPage(0)}}>
          <option value="">All categories</option>
          {categories.data?.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
        <select aria-label="Event recurrence" value={repeat} onChange={event=>{setRepeat(event.target.value);setPage(0)}}>
          <option value="">All schedules</option><option value="recurring">Recurring</option><option value="one-time">One-time</option>
        </select>
        <select aria-label="Event period" value={period} onChange={event=>{setPeriod(event.target.value);setPage(0)}}>
          <option value="">All periods</option><option value="upcoming">Upcoming one-time events</option><option value="past">Past one-time events</option>
        </select>
      </div>
      <ErrorText issue={events.error || categories.error}/>
      {events.isPending ? <Busy/> : !matches.length ? <Empty icon={CalendarDays} title="No matching events"/> : <>
        <div className="event-list-head" aria-hidden="true"><span>Event</span><span>Start date</span><span>Schedule</span><span>Actions</span></div>
        <ul className="event-list" aria-label="Saved events">
          {matches.slice(first,first+pageSize).map(event=>{
            const starts=day(event.starts_at)
            const category=categoryLabels.get(event.category_id)
            const frequency=event.rrule?.match(/(?:^|;)FREQ=([A-Z]+)/)?.[1] ?? ''
            const editable=canEditCalendarEvent(user,event)
            return <li key={event.id} className="event-list-row">
              <div className="event-list-name">
                <Link to={'/?event='+event.id} className="event-title-link">{event.title}</Link>
                <small>{category && <i style={{backgroundColor:category.color}} aria-hidden="true"/>}
                  {category?.name || event.category_id} · {visibilityLabels[event.visibility] || event.visibility}</small>
                {event.location && <small>{event.location}</small>}
                {event.attendance_required && <small>Attendance required</small>}
              </div>
              <div><time dateTime={event.starts_at}>{starts.toFormat(frequency==='YEARLY' ? 'MMM d' : 'MMM d, yyyy')}</time>
                <small>{event.all_day ? 'All day' : starts.toFormat('h:mm a')+' PHT'}</small></div>
              <div><span className={'badge'+(event.rrule ? ' in_progress' : '')}>{event.rrule ? repeatLabels[frequency] || 'Recurring' : 'One-time'}</span></div>
              <div className="actions event-list-actions">
                {editable ? <>
                  <Button size="small" onClick={()=>setEditor(event)} disabled={!categories.data?.length}><Pencil size={14}/>{event.rrule ? 'Edit series' : 'Edit event'}</Button>
                  <Button size="small" variant="ghost" onClick={()=>setDuplicate(event)} disabled={!categories.data?.length}><Copy size={14}/> Duplicate</Button>
                  <Button size="small" variant="ghost" onClick={()=>{remove.reset();setRemoving(event)}}><Trash2 size={14}/> Remove</Button>
                </> : event.managed_leave && <small>Managed in Leave</small>}
              </div>
            </li>
          })}
        </ul>
        {pages>1 && <div className="event-list-pagination">
          <span>{first+1}–{Math.min(first+pageSize,matches.length)} of {matches.length} events</span>
          <div className="actions">
            <Button size="small" disabled={current===0} onClick={()=>setPage(current-1)}><ChevronLeft size={15}/> Previous</Button>
            <Button size="small" disabled={current===pages-1} onClick={()=>setPage(current+1)}>Next <ChevronRight size={15}/></Button>
          </div>
        </div>}
      </>}
    </Card>
    {editor && <EventEditor event={editor==='new' ? null : editor} user={user} categories={categories.data ?? []} close={()=>setEditor(null)}/>}
    {duplicate && <EventEditor event={duplicate} duplicate user={user} categories={categories.data ?? []} close={()=>setDuplicate(null)}/>}
    {removing && <Dialog title={removing.rrule ? 'Remove recurring series?' : 'Remove event?'} close={()=>{if (!remove.isPending) setRemoving(null)}}>
      <div className="stack">
        <p><strong>{removing.title}</strong></p>
        <p>{removing.rrule ? 'This removes the series and all its dates from the calendar.' : 'This removes the event from the calendar.'}</p>
        <ErrorText issue={remove.error}/>
        <div className="dialog-actions">
          <Button disabled={remove.isPending} onClick={()=>setRemoving(null)}>Keep event</Button>
          <Button variant="danger" disabled={remove.isPending} onClick={()=>remove.mutate(removing.id)}>{removing.rrule ? 'Remove series' : 'Remove event'}</Button>
        </div>
      </div>
    </Dialog>}
  </>
}
