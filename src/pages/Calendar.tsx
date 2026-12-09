import { useQuery } from '@tanstack/react-query'
import { BookOpen, Building2, Cake, CalendarDays, CalendarPlus, Clock3, Download, Flag, List, MapPin, Plane, Sparkles, Sun, Upload, UsersRound } from 'lucide-react'
import { useState,type FormEvent } from 'react'
import { Link,useSearchParams } from 'react-router-dom'
import Papa from 'papaparse'
import { can,day,db,localInput,now,pickerValue,rpc,unwrap,useAction,useDirectory,values,type Profile } from '../data'
import { birthdayEvents,expandEvents,type Category,type EventRow,type ExceptionRow,type Occurrence } from '../recurrence'
import { Busy,Button,Dialog,Empty,ErrorText,Field,PageTitle } from '../ui/controls'
import { CalendarBoard,initialCalendarRange } from '../ui/CalendarBoard'
import { calendarMutationKeys as invalidate,canEditCalendarEvent,pages,useCalendarWorkspaces,useCategories,useEvents,useExceptions } from '../calendar-data'
import { EventEditor } from '../ui/CalendarEventEditor'
const icons = {calendar:CalendarDays,cake:Cake,users:UsersRound,building:Building2,plane:Plane,flag:Flag,book:BookOpen,sun:Sun,sparkles:Sparkles}

function linkedOccurrence(event:EventRow, exceptions:ExceptionRow[], occurrence:string|null):Occurrence|undefined {
  const start = new Date(occurrence ? Number(occurrence)*1000 : event.starts_at)
  if (!Number.isFinite(start.getTime())) return
  const original = start.toISOString()
  if (occurrence) {
    const override = exceptions.find(row=>row.event_id===event.id && Date.parse(row.occurrence_at)===start.getTime())
    const effectiveStart = new Date(override?.starts_at ?? original)
    const end = new Date(effectiveStart.getTime()+1)
    return expandEvents([event],exceptions,effectiveStart.toISOString(),end.toISOString()).find(item=>item.original===original)
  }
  const end = new Date(start.getTime()+94*24*60*60*1000)
  return expandEvents([event],exceptions,original,end.toISOString())[0] ??
    {id:event.id+'@'+original,original,title:event.title,start:event.starts_at,end:event.ends_at,allDay:event.all_day,event}
}

export default function Calendar({user}:{user:Profile}) {
  const [params,setParams] = useSearchParams()
  const eventId = params.get('event')
  const [windowDates,setWindowDates] = useState(initialCalendarRange)
  const [filter,setFilter] = useState(''), [scope,setScope] = useState('')
  const [editor,setEditor] = useState<EventRow | 'new' | null>(null)
  const [selected,setSelected] = useState<Occurrence | null>(null)
  const [importing,setImporting] = useState(false)
  const categories = useCategories(), people = useDirectory()
  const events = useEvents(windowDates[0],windowDates[1]), exceptions = useExceptions()
  const linkedEvent = useQuery({queryKey:['calendar_events','detail',eventId],enabled:!!eventId,
    queryFn:()=>unwrap<EventRow|null>(db.from('calendar_events').select('*').eq('id',eventId!).maybeSingle())})
  const engagements = useCalendarWorkspaces()
  const items = expandEvents([...(events.data || []),...birthdayEvents(people.data || [])],exceptions.data || [],...windowDates)
    .filter(item => (!filter || item.event.category_id===filter) && (!scope || item.event.engagement_id===scope))
  const linked = eventId && linkedEvent.data && exceptions.data &&
    linkedOccurrence(linkedEvent.data,exceptions.data,params.get('occurrence'))
  const detail = linked || selected
  const closeDetails = () => {
    setSelected(null)
    if (eventId) setParams({}, {replace:true})
  }
  return <><PageTitle title="Calendar" icon={CalendarDays} description="Office events, scheduled duties, and approved leave.">
    <Button asChild><Link to="/events"><List size={16}/> Events list</Link></Button>
    {can(user,'calendar:manage') && <Button onClick={() => setImporting(true)}><Upload size={16}/> Import CSV</Button>}
    <Button variant="primary" onClick={() => setEditor('new')}><CalendarPlus size={17}/> New event</Button>
  </PageTitle>
  <CalendarBoard items={items} onRangeChange={setWindowDates} onSelect={setSelected}
    colorFor={item => categories.data?.find(category => category.id===item.event.category_id)?.color} filters={<>
      <select aria-label="Category" value={filter} onChange={e => setFilter(e.target.value)}><option value="">All categories</option>
        {categories.data?.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
      {!!engagements.data?.length && <select aria-label="Engagement filter" value={scope} onChange={e => setScope(e.target.value)}><option value="">All workspaces</option>
        {engagements.data.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select>}
    </>}>
    <ErrorText issue={events.error || exceptions.error || categories.error || people.error}/>
  </CalendarBoard>
  {detail && <EventDetails key={detail.id} item={detail} user={user} people={people.data || []}
    category={categories.data?.find(c=>c.id===detail.event.category_id)} close={closeDetails}
    edit={() => { setEditor(detail.event); closeDetails() }}/>}
  {eventId && !detail && <Dialog title="Calendar event" close={closeDetails}>
    {linkedEvent.isPending || exceptions.isPending ? <Busy/> :
      <><ErrorText issue={linkedEvent.error || exceptions.error}/><Empty title="Event unavailable"/></>}
  </Dialog>}
  {editor && <EventEditor event={editor==='new' ? null : editor} user={user} categories={categories.data || []}
    close={() => setEditor(null)}/>}
  {importing && <ImportEvents categories={categories.data || []} close={() => setImporting(false)}/>}
  </>
}

function EventDetails({item,user,people,category,close,edit}:{item:Occurrence;user:Profile;people:{id:string;full_name:string}[];category?:Category;close:()=>void;edit:()=>void}) {
  const event = item.event
  const birthday = event.id.startsWith('birthday-')
  const [editing,setEditing] = useState(false)
  const editor = !birthday && canEditCalendarEvent(user,event)
  const history = useQuery({queryKey:['event_history',event.id],enabled:editor,
    queryFn:() => rpc<{id:number;action:string;created_at:string}[]>('event_history',{target:event.id})})
  const invitees = useQuery({queryKey:['event_attendees',event.id],enabled:!birthday,
    queryFn:() => unwrap<{user_id:string}[]>(db.from('event_attendees').select('user_id').eq('event_id',event.id))})
  const replies = useQuery({queryKey:['event_rsvps',event.id,item.original],enabled:!birthday,
    queryFn:() => unwrap<{user_id:string;response:string}[]>(db.from('event_rsvps').select('user_id,response').eq('event_id',event.id).eq('occurrence_at',item.original))})
  const response = useAction((choice:string) => rpc('rsvp',{target:event.id,occurrence:item.original,choice}),invalidate)
  const reminderTime = day(item.start).minus({minutes:30})
  const reminder = useAction(() => rpc('set_event_reminder',{target:event.id,occurrence:item.original,reminder_at:reminderTime.toUTC().toISO()}),[])
  const change = useAction((data:Record<string,string>|null) => rpc('save_occurrence',{target:event.id,original_start:item.original,
    cancel:data===null,new_title:data?.title || null,new_start:data ? pickerValue(data.start) : null,
    new_end:data?.end ? (item.allDay ? day(data.end).plus({days:1}).toUTC().toISO() : pickerValue(data.end)) :
      data && item.allDay ? day(data.start).plus({days:1}).toUTC().toISO() : null}),invalidate,close)
  const timeLabel = item.allDay ? day(item.start).toFormat('EEEE, MMMM d, yyyy') +
    (item.end && day(item.end).diff(day(item.start),'days').days>1 ? ' – '+day(item.end).minus({days:1}).toFormat('MMM d, yyyy') : '') :
    day(item.start).toFormat('EEEE, MMMM d, yyyy · h:mm a')+(item.end ? ' – '+day(item.end).toFormat('h:mm a') : '')
  const inputType = item.allDay ? 'date' : 'datetime-local'
  const CategoryIcon = icons[category?.icon as keyof typeof icons] || CalendarDays
  return <Dialog title={item.title} close={close}>
    <div className="stack"><p className="inline"><Clock3 size={17}/>{timeLabel}</p>
      {category && <p className="inline"><CategoryIcon size={17}/>{category.name}</p>}
      {event.location && <p className="inline"><MapPin size={17}/>{event.location}</p>}{event.description && <p className="preserve">{event.description}</p>}
      {event.meeting_url && <a className="text-link" href={event.meeting_url} target="_blank" rel="noreferrer">Open meeting link</a>}
      {event.rrule && <span className="badge">Recurring event</span>}
      {!!invitees.data?.length && <div><h3>Attendance</h3><ul className="simple-list">{invitees.data.map(row => <li key={row.user_id}>
        {people.find(person => person.id===row.user_id)?.full_name || 'Former employee'} <span className="badge">{replies.data?.find(reply=>reply.user_id===row.user_id)?.response || 'invited'}</span></li>)}</ul></div>}
      {invitees.data?.some(person => person.user_id===user.id) && <div className="actions">{['accepted','tentative','declined'].map((choice,i)=><Button key={choice} size="small"
        variant={replies.data?.find(row=>row.user_id===user.id)?.response===choice ? 'primary':'outline'} onClick={()=>response.mutate(choice)}>{['Accept','Tentative','Decline'][i]}</Button>)}</div>}
      {!birthday && reminderTime.toMillis()>now().toMillis() && <div><Button size="small" disabled={reminder.isPending || reminder.isSuccess} onClick={()=>reminder.mutate()}>{reminder.isSuccess ? 'Reminder set' : 'Remind me 30 minutes before'}</Button></div>}
      {editor && <div className="actions">
        {event.rrule && <><Button onClick={()=>setEditing(!editing)}>Edit this date</Button>
          <Button variant="danger" onClick={()=>{ if(window.confirm('Cancel this date?')) change.mutate(null) }}>Cancel this date</Button></>}
        <Button onClick={edit}>{event.rrule ? 'Edit entire series' : 'Edit event'}</Button>
      </div>}
      {editing && <form className="form-grid" onSubmit={(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();change.mutate(values(e.currentTarget))}}>
        <Field label="Title" wide><input name="title" required defaultValue={item.title}/></Field>
        <Field label="Starts"><input name="start" type={inputType} required defaultValue={localInput(item.start,item.allDay)}/></Field>
        <Field label={item.allDay ? 'Last day' : 'Ends'}><input name="end" type={inputType} defaultValue={item.allDay && item.end ? day(item.end).minus({days:1}).toISODate()! : localInput(item.end,item.allDay)}/></Field>
        <div className="dialog-actions wide"><Button type="submit" variant="primary" disabled={change.isPending}>Save this date</Button></div>
      </form>}
      {editor && !!history.data?.length && <details><summary>Event history</summary><ul className="simple-list">{history.data.map(line=>
        <li key={line.id}><span>{line.action}</span><small>{day(line.created_at).toFormat('MMM d, yyyy · h:mm a')}</small></li>)}</ul></details>}
      <ErrorText issue={response.error || change.error || reminder.error || invitees.error || replies.error || history.error}/>
    </div>
  </Dialog>
}

type ImportRow = { title:string; category_id:string; starts_at:string; ends_at:string|null; visibility:string; description:string; all_day:boolean }
function ImportEvents({categories,close}:{categories:Category[];close:()=>void}) {
  const [rows,setRows] = useState<ImportRow[]>([])
  const [message,setMessage] = useState('')
  const existing = useQuery({queryKey:['calendar_events','import'],queryFn:() => pages<Pick<EventRow,'title'|'starts_at'>>((a,b)=>db.from('calendar_events').select('title,starts_at').eq('visibility','office').order('id').range(a,b))})
  const insert = useAction((records:ImportRow[]) => rpc('import_events',{records}),invalidate,close)
  return <Dialog title="Import calendar CSV" close={close}>
    <p className="muted">Use the template headers and enter dates as YYYY-MM-DD or YYYY-MM-DDTHH:mm in Philippine time. Duplicate titles at the same start time are skipped.</p>
    <Button onClick={() => { const link=document.createElement('a'); link.href='data:text/csv,title,category,start,end,description%0A'; link.download='cias-calendar-template.csv'; link.click() }}><Download size={16}/> Download template</Button>
    <Field label="Calendar file" wide><input disabled={existing.isPending || !!existing.error} type="file" accept=".csv,text/csv" onChange={e=>{
      const file=e.target.files?.[0]; if (!file) return
      setRows([]); setMessage('')
      if (file.size > 1024*1024) {setMessage('Choose a CSV smaller than 1 MB.'); return}
      Papa.parse<Record<string,string>>(file,{header:true,skipEmptyLines:'greedy',complete:report=>{
        if (report.errors.length || !['title','category','start'].every(header=>report.meta.fields?.includes(header))) {setMessage('The CSV needs title, category, and start headers with well-formed rows.'); return}
        const key = (title:string,start:string) => title.trim().toLowerCase()+'|'+new Date(start).toISOString()
        const seen=new Set(existing.data?.map(item=>key(item.title,item.starts_at)))
        let skipped=0
        const valid:ImportRow[]=[]
        for (const row of report.data) {
          const category=categories.find(c=>c.id!=='leave' && c.name.toLowerCase()===row.category?.trim().toLowerCase())
          const start=day(row.start || ''), end=row.end ? day(row.end) : null
          const allDay=/^\d{4}-\d{2}-\d{2}$/.test(row.start || '')
          const finalEnd=allDay ? (end || start).plus({days:1}) : end
          if (!row.title?.trim() || row.title.length>160 || !category || !start.isValid || finalEnd && (!finalEnd.isValid || finalEnd<=start)) {skipped++; continue}
          const startValue=start.toUTC().toISO()!
          const unique=key(row.title,startValue)
          if (seen.has(unique)) {skipped++; continue}
          seen.add(unique)
          valid.push({title:row.title.trim(),category_id:category.id,starts_at:startValue,ends_at:finalEnd?.toUTC().toISO() || null,
            description:row.description || '',visibility:'office',all_day:allDay})
        }
        if(valid.length>500) {setMessage('Import up to 500 valid entries per file.');return}
        setRows(valid);setMessage(valid.length+' ready to import · '+skipped+' invalid or duplicate')
      }})
    }}/></Field>
    {message && <p role="status">{message}</p>}{!!rows.length && <ul className="simple-list">{rows.slice(0,8).map(row=><li key={row.title+row.starts_at}>{row.title} <span>{day(row.starts_at).toFormat('MMM d, yyyy')}</span></li>)}</ul>}
    <ErrorText issue={existing.error || insert.error}/>
    <div className="dialog-actions"><Button variant="primary" disabled={!rows.length || insert.isPending} onClick={()=>insert.mutate(rows)}>Import {rows.length || ''} events</Button></div>
  </Dialog>
}

