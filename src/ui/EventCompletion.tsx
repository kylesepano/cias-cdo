import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck, Printer } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { day, db, pretty, rpc, unwrap, useAction, type Person, type Profile } from '../data'
import type { Occurrence } from '../recurrence'
import { Busy, Button, Dialog, ErrorText, Field } from './controls'

type Attendance = {user_id:string;attended:boolean}
type Completion = {
  occurrence_at:string; effective_start:string; occurrence_title:string; summary:string; recorded_at:string
  event_attendance:Attendance[]
}
const completionColumns='occurrence_at,effective_start,occurrence_title,summary,recorded_at,event_attendance(user_id,attended)'
const completionKeys=['event_completion','event_history','accomplishment-source','reports']
const attendanceText=(value:boolean)=>value ? 'Attendance verified' : 'Recorded as absent'

export function EventCompletion({item,user,editor,people,invitees}:{item:Occurrence;user:Profile;editor:boolean;people:Pick<Person,'id'|'full_name'>[];invitees:{user_id:string}[]}) {
  const [editing,setEditing]=useState(false)
  const completion=useQuery({queryKey:['event_completion',item.event.id,item.original],queryFn:()=>unwrap<Completion|null>(
    db.from('event_completion').select(completionColumns).eq('event_id',item.event.id).eq('occurrence_at',item.original).maybeSingle())})
  const moved=!!completion.data && Date.parse(completion.data.effective_start)!==Date.parse(item.start)
  const record=moved ? null : completion.data
  const mine=record?.event_attendance.find(row=>row.user_id===user.id)
  return <section className="stack">
    <ErrorText issue={completion.error}/>
    {moved && <p className="muted">The verified record for this occurrence is listed in completion history under its actual date.</p>}
    {record?.summary && <div><h3>Completion summary</h3><p className="preserve">{record.summary}</p></div>}
    {mine && <p className="badge">{attendanceText(mine.attended)}</p>}
    {editor && !moved && <div className="actions">
      <Button size="small" disabled={!completion.isSuccess}
        onClick={()=>setEditing(true)}><ClipboardCheck size={16}/> Record attendance</Button>
    </div>}
    {editing && <CompletionForm item={item} record={record ?? null} invitees={invitees}
      people={people} close={()=>setEditing(false)}/>}
  </section>
}

export function EventCompletionHistory({eventId,userId,editor,people}:{eventId:string;userId:string;editor:boolean;people:Pick<Person,'id'|'full_name'>[]}) {
  const [open,setOpen]=useState(false)
  const history=useQuery({queryKey:['event_completion',eventId,'history'],enabled:open,
    queryFn:()=>pages<Completion>((first,last)=>db.from('event_completion').select(completionColumns).eq('event_id',eventId)
      .order('effective_start',{ascending:false}).order('occurrence_at').range(first,last))})
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Completion history</summary>
    {open && <div className="stack">
      <ErrorText issue={history.error}/>
      {history.isPending ? <Busy/> : history.data?.length ? <ul className="simple-list completion-history">
        {history.data.map(record=>{
          const mine=record.event_attendance.find(row=>row.user_id===userId)
          return <li key={record.occurrence_at}>
            <strong>{pretty(record.effective_start)} · {record.occurrence_title}</strong>
            {record.summary && <p className="preserve">{record.summary}</p>}
            {mine && <span className="badge">{attendanceText(mine.attended)}</span>}
            {editor && record.event_attendance.length>0 && <ul className="simple-list">
              {record.event_attendance.map(row=><li key={row.user_id}><span>{people.find(person=>person.id===row.user_id)?.full_name ?? 'Former employee'}</span>
                <small>{row.attended ? 'Attended' : 'Absent'}</small></li>)}
            </ul>}
          </li>
        })}
      </ul> : !history.error && <p className="muted">No verified occurrences yet.</p>}
    </div>}
  </details>
}

function CompletionForm({item,record,invitees,people,close}:{
  item:Occurrence; record:Completion|null; invitees:{user_id:string}[]; people:Pick<Person,'id'|'full_name'>[]; close:()=>void
}) {
  const [draft,setDraft]=useState<Record<string,boolean>>({})
  const [notes,setNotes]=useState(record?.summary ?? '')
  const [revision]=useState(record?.recorded_at ?? null)
  const save=useAction(()=>rpc('save_occurrence_completion',{
    target:item.event.id,original_start:item.original,expected_start:item.start,expected_end:item.end,
    expected_recorded_at:revision,attendance:draft,summary_text:notes,
  }),completionKeys,close)
  const recorded=new Map(record?.event_attendance.map(row=>[row.user_id,row.attended]))
  const participants=[...new Set([...invitees.map(row=>row.user_id),...recorded.keys()])].map(id=>({
    id, name:people.find(person=>person.id===id)?.full_name ?? 'Former employee',
    value:draft[id] ?? recorded.get(id), canEdit:invitees.some(row=>row.user_id===id),
  })).sort((a,b)=>a.name.localeCompare(b.name))
  return <Dialog title="Verify event attendance" close={close}>
    <form className="stack attendance-print" onSubmit={event=>{event.preventDefault();save.mutate()}}>
      <div><h3>{item.title}</h3><p>{pretty(item.start)}{!item.allDay && ' · '+day(item.start).toFormat('h:mm a')}
        {item.event.location && ' · '+item.event.location}</p></div>
      {item.event.attendance_required && <p>Attendance required</p>}
      {item.event.attendance_instructions && <p className="preserve">{item.event.attendance_instructions}</p>}
      <p className="muted">Record actual participation after checking the attendance sheet.</p>
      {participants.length ? <ul className="simple-list">{participants.map(({id,name,value,canEdit})=><li key={id}>
        <span>{name}</span>{canEdit ? <select aria-label={'Attendance for '+name}
          value={value===undefined ? '' : String(value)} onChange={event=>{
            const next=event.target.value
            setDraft(current=>{const updated={...current};if(next==='') delete updated[id];else updated[id]=next==='true';return updated})
          }}>
          <option value="" disabled={recorded.has(id)}>Unverified</option>
          <option value="true">Attended</option><option value="false">Absent</option>
        </select> : <span>{value ? 'Attended' : 'Absent'}</span>}
      </li>)}</ul> : <p className="muted">Add participants to the event before verifying attendance.</p>}
      <Field label="Completion summary"><textarea maxLength={4000} rows={4} value={notes} onChange={event=>setNotes(event.target.value)}/></Field>
      {save.isPending && <Busy/>}<ErrorText issue={save.error}/>
      <div className="dialog-actions attendance-actions">
        <Button onClick={()=>window.print()}><Printer size={16}/> Print attendance sheet</Button>
        <Button variant="primary" type="submit" disabled={save.isPending}>Save completion</Button>
      </div>
    </form>
  </Dialog>
}
