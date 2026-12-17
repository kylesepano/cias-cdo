import { DateTime } from 'luxon'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { calendarMutationKeys,useCalendarWorkspaces,useRemoveCalendarEvent } from '../calendar-data'
import { can,day,db,localInput,now,pickerValue,rpc,unwrap,useAction,useDirectory,values,ZONE,type Profile } from '../data'
import { buildRule,recurrenceEditorFields,weekdays,weekdayLabels,type Category,type EventRow,type Occurrence } from '../recurrence'
import { findCalendarConflicts } from '../calendar-conflicts'
import { CalendarConflicts } from './CalendarConflicts'
import { Busy,Button,Dialog,ErrorText,Field,StaffPicker } from './controls'
import { useConfirmation } from './Confirmation'

export function EventEditor({event,user,categories,close,duplicate=false}:{event:EventRow|null;user:Profile;categories:Category[];close:()=>void;duplicate?:boolean}) {
  const confirm=useConfirmation()
  const parts = event ? recurrenceEditorFields(event.rrule,event.starts_at) : {}
  const [repeat,setRepeat] = useState(parts.BYSETPOS ? 'monthly_nth' : parts.FREQ?.toLowerCase() || 'never')
  const [endType,setEndType] = useState(parts.COUNT ? 'count' : parts.UNTIL ? 'date' : 'never')
  const [days,setDays] = useState(parts.BYDAY?.split(',') || [])
  const [allDay,setAllDay] = useState(event?.all_day || false)
  const [visibility,setVisibility] = useState(event?.visibility || (can(user,'calendar:manage') ? 'office' : 'private'))
  const [category,setCategory] = useState(event?.category_id || 'activity')
  const [publish,setPublish] = useState(!duplicate && Boolean(event?.public_calendar))
  const canPublish=can(user,'calendar:manage') && visibility==='office' && category!=='birthday' && category!=='leave'
  const people = useDirectory()
  const engagements = useCalendarWorkspaces()
  const existing = useQuery({queryKey:['event_attendees',event?.id],enabled:!!event,
    queryFn:() => unwrap<{user_id:string}[]>(db.from('event_attendees').select('user_id').eq('event_id',event!.id))})
  const [draft,setDraft] = useState<string[]|null>(null)
  const attendees = draft ?? (existing.data || []).map(row => row.user_id)
  const [conflicts,setConflicts] = useState<{key:string;items:Occurrence[]}|null>(null)
  const action = useAction(async (data:Record<string,string>) => {
    const end = data.ends ? (allDay ? day(data.ends).plus({days:1}).toUTC().toISO() : pickerValue(data.ends)) : allDay ? day(data.starts).plus({days:1}).toUTC().toISO() : null
    if (end && day(end)<=day(data.starts)) throw new Error(allDay ? 'The last day must be on or after the start date.' : 'The end time must be after the start time.')
    const schedule = {starts_at:pickerValue(data.starts)!,ends_at:end,all_day:allDay,rrule:buildRule({...data,repeat,end_type:endType},days)}
    const target = duplicate ? null : event?.id ?? null
    const key = JSON.stringify(schedule)
    const scheduleChanged = !target || +day(schedule.starts_at)!==+day(event!.starts_at) ||
      (schedule.ends_at ? +day(schedule.ends_at) : null)!==(event!.ends_at ? +day(event!.ends_at) : null) ||
      schedule.rrule!==event!.rrule || schedule.all_day!==event!.all_day
    if (scheduleChanged && conflicts?.key!==key) {
      const overlaps = await findCalendarConflicts(schedule,target ?? undefined)
      if (overlaps.length) {setConflicts({key,items:overlaps});return false}
    }
    await rpc('save_event',{target,data:{title:data.title,description:data.description,location:data.location,
      meeting_url:data.meeting_url,category_id:data.category_id,...schedule,
      attendance_required:data.attendance_required==='required',attendance_instructions:data.attendance_instructions,
      ...(can(user,'calendar:manage') ? {public_calendar:canPublish && publish} : {}),
      visibility,engagement_id:visibility==='engagement' ? data.engagement_id : null},
      attendees:visibility==='private' ? [] : attendees})
    return true
  },calendarMutationKeys)
  const remove = useRemoveCalendarEvent(close)
  const inputType = allDay ? 'date' : 'datetime-local'
  const start = localInput(event?.starts_at || now().startOf('hour').plus({hours:1}).toISO(),allDay)
  const lastDay = allDay && event?.ends_at ? day(event.ends_at).minus({days:1}).toISODate() : null
  const defaultEnd = allDay ? lastDay===start ? '' : lastDay || '' : localInput(event?.ends_at)
  return <Dialog title={duplicate ? 'Duplicate event' : event ? event.rrule ? 'Edit event series' : 'Edit event' : 'New event'} close={close}>
    <form className="form-grid" onChange={()=>setConflicts(null)} onSubmit={e => { e.preventDefault(); action.mutate(values(e.currentTarget),{onSuccess:saved=>{if (saved) close()}}) }}>
      <Field label="Title" wide><input name="title" required maxLength={160} defaultValue={duplicate ? (event?.title ?? '').slice(0,153)+' (copy)' : event?.title}/></Field>
      <Field label="Category"><select name="category_id" value={category} onChange={e=>setCategory(e.target.value)}>{categories.filter(c => c.id!=='leave').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Visibility"><select value={visibility} onChange={e=>setVisibility(e.target.value)}>
        <option value="private">Private</option>{can(user,'calendar:manage') && <><option value="office">Office</option><option value="selected">Selected employees</option></>}
        {can(user,'engagement:create') && <option value="engagement">Engagement members</option>}</select></Field>
      {canPublish && <div className="wide">
        <label className="check"><input type="checkbox" checked={publish} onChange={e=>setPublish(e.target.checked)}/> Show on signed-out calendar</label>
        <p className="muted">Anyone can see the event title and scheduled dates and times.</p>
      </div>}
      {visibility==='engagement' && (engagements.isPending ? <div className="wide"><Busy/></div> : <Field label="Engagement" wide><select name="engagement_id" required defaultValue={event?.engagement_id || ''}>
        <option value="" disabled>Choose an engagement</option>{engagements.data?.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}</select></Field>)}
      <label className="check wide"><input type="checkbox" checked={allDay} onChange={e=>setAllDay(e.target.checked)}/> All-day event</label>
      <Field label={allDay ? 'Start date' : 'Starts (Philippine time)'}><input key={inputType+'start'} name="starts" type={inputType} required
        defaultValue={start}/></Field>
      <Field label={allDay ? 'Last day (optional)' : 'Ends (optional)'}><input key={inputType+'end'} name="ends" type={inputType} defaultValue={defaultEnd}/></Field>
      <Field label="Location"><input name="location" defaultValue={event?.location}/></Field>
      <Field label="Meeting link"><input name="meeting_url" type="url" placeholder="https://" defaultValue={event?.meeting_url || ''}/></Field>
      <Field label="Description" wide><textarea name="description" rows={2} defaultValue={event?.description}/></Field>
      <Field label="Attendance requirement"><select aria-label="Attendance requirement" name="attendance_required"
        defaultValue={event?.attendance_required ? 'required' : 'optional'}>
        <option value="optional">Optional</option><option value="required">Required</option>
      </select></Field>
      <Field label="Attendance instructions" wide><textarea name="attendance_instructions" rows={2} maxLength={1000}
        defaultValue={event?.attendance_instructions}/></Field>
      <Field label="Repeats"><select value={repeat} onChange={e=>setRepeat(e.target.value)}>
        <option value="never">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
        <option value="monthly">Monthly on a date</option><option value="monthly_nth">Monthly on a weekday</option><option value="yearly">Yearly</option>
      </select></Field>
      {repeat!=='never' && <>
        <Field label="Repeat every (periods)"><input name="interval" type="number" min={1} max={365} defaultValue={parts.INTERVAL || 1} required/></Field>
        {(repeat==='daily' || repeat==='weekly') && <fieldset className="wide weekday-picker"><legend>{repeat==='daily' ? 'Limit to weekdays (optional)' : 'Weekdays (defaults to the start day)'}</legend>
          {weekdays.map((code,i) => <label key={code}><input type="checkbox" checked={days.includes(code)} onChange={e=>setDays(e.target.checked ? [...days,code] : days.filter(dayCode=>dayCode!==code))}/>{weekdayLabels[i]}</label>)}</fieldset>}
        {repeat==='monthly' && <Field label="Day of month (shorter months are skipped)" wide><input name="monthday" type="number" min={1} max={31} defaultValue={parts.BYMONTHDAY} placeholder="Use start date"/></Field>}
        {repeat==='monthly_nth' && <>
          <Field label="Week of the month"><select name="position" defaultValue={parts.BYSETPOS || '-1'}>
            {['First','Second','Third','Fourth','Last'].map((label,i) => <option key={label} value={i===4 ? -1 : i+1}>{label}</option>)}</select></Field>
          <Field label="Weekday"><select name="weekday" defaultValue={parts.BYDAY || 'FR'}>{weekdays.map((code,i)=><option key={code} value={code}>{weekdayLabels[i]}</option>)}</select></Field>
        </>}
        {repeat==='yearly' && <><Field label="Month (defaults to start month)"><input name="yearmonth" type="number" min={1} max={12} defaultValue={parts.BYMONTH}/></Field>
          <Field label="Day (defaults to start day)"><input name="yearday" type="number" min={1} max={31} defaultValue={parts.BYMONTHDAY}/></Field></>}
        <Field label="Series ends"><select value={endType} onChange={e=>setEndType(e.target.value)}><option value="never">Never</option><option value="count">After a number of dates</option><option value="date">On a date</option></select></Field>
        {endType==='count' && <Field label="Number of dates"><input name="occurrence_count" type="number" min={1} max={10000} required defaultValue={parts.COUNT}/></Field>}
        {endType==='date' && <Field label="Final date"><input name="until" type="date" required defaultValue={parts.UNTIL ?
          DateTime.fromFormat(parts.UNTIL,"yyyyMMdd'T'HHmmss'Z'",{zone:'UTC'}).setZone(ZONE).toISODate() || undefined : undefined}/></Field>}
      </>}
      {visibility!=='private' && <StaffPicker label="Invite attendees" people={people.data || []} selected={attendees} setSelected={setDraft}/>}
      {event?.rrule && !duplicate && <p className="muted wide">Changing the start or recurrence pattern clears occurrence exceptions and RSVP responses. Verified attendance stays in completion history.</p>}
      {conflicts && <CalendarConflicts items={conflicts.items} recurring={repeat!=='never'}/>}
      <ErrorText issue={action.error || remove.error || existing.error || (visibility==='engagement' && engagements.error)}/>
      <div className="dialog-actions wide">
        {event && !duplicate && <Button variant="danger" disabled={remove.isPending} onClick={()=>confirm({
          title:'Delete event?', detail:<>Permanently delete <strong>{event.title}</strong>{event.rrule && ' and all its occurrences'}.</>,
          action:'Delete event',danger:true,onConfirm:()=>remove.mutate(event.id),
        })}>Delete event</Button>}
        <Button type="submit" variant="primary" disabled={action.isPending || existing.isPending && !!event || visibility==='engagement' && !engagements.data}>{conflicts ? 'Save despite conflicts' : 'Save event'}</Button>
      </div>
    </form>
  </Dialog>
}
