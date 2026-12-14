import { useState, type FormEvent } from 'react'
import { findCalendarConflicts, type ScheduleDraft } from '../calendar-conflicts'
import { calendarMutationKeys } from '../calendar-data'
import { day, localInput, pickerValue, rpc, useAction, values } from '../data'
import type { Occurrence } from '../recurrence'
import { Button, Dialog, ErrorText, Field } from './controls'
import { CalendarConflicts } from './CalendarConflicts'

export function CalendarReschedule({item,start,end,close,saved}: {
  item: Occurrence; start: string; end: string|null; close: () => void; saved: () => void
}) {
  const [preview,setPreview] = useState<{draft: ScheduleDraft; conflicts: Occurrence[]}|null>(null)
  const check = useAction(async (draft: ScheduleDraft) => {
    if (draft.ends_at && day(draft.ends_at)<=day(draft.starts_at)) throw new Error('The end must be after the start.')
    setPreview({draft,conflicts:await findCalendarConflicts(draft,item.event.id,item.original)})
  },[])
  const save = useAction((draft: ScheduleDraft) => rpc('reschedule_calendar_event',{
    target:item.event.id, original_start:item.original, expected_start:item.start, expected_end:item.end,
    new_start:draft.starts_at, new_end:draft.ends_at,
  }),calendarMutationKeys,saved)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (preview) {save.mutate(preview.draft);return}
    const data = values(event.currentTarget)
    const finalEnd = item.allDay ? day(data.end || data.start).plus({days:1}).toUTC().toISO() : data.end ? pickerValue(data.end) : null
    check.mutate({starts_at:pickerValue(data.start)!,ends_at:finalEnd,all_day:item.allDay,rrule:null})
  }
  const inputType = item.allDay ? 'date' : 'datetime-local'
  const busy = check.isPending || save.isPending
  return <Dialog title="Reschedule event" close={()=>{if (!busy) close()}}>
    <p><strong>{item.title}</strong></p>
    {item.event.rrule && <p className="muted">This moves only the selected date. Use Edit entire series to change the recurring schedule.</p>}
    <form className="form-grid" onSubmit={submit} onChange={()=>{setPreview(null);save.reset()}}>
      <Field label="New start (Philippine time)"><input name="start" type={inputType} required disabled={busy} defaultValue={localInput(start,item.allDay)}/></Field>
      <Field label={item.allDay ? 'Last day' : 'New end (optional)'}><input name="end" type={inputType} disabled={busy}
        defaultValue={item.allDay && end ? day(end).minus({days:1}).toISODate()! : localInput(end,item.allDay)}/></Field>
      {preview && <CalendarConflicts items={preview.conflicts}/>}
      {preview && !preview.conflicts.length && <p className="muted wide" role="status">No visible calendar conflicts found.</p>}
      <ErrorText issue={check.error || save.error}/>
      <div className="dialog-actions wide">
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>{check.isPending ? 'Checking schedule...' :
          preview ? preview.conflicts.length ? 'Move despite conflicts' : 'Confirm move' : 'Check schedule'}</Button>
      </div>
    </form>
  </Dialog>
}
