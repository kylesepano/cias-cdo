import { useState } from 'react'
import { db, unwrap } from '../../data'
import { Button, ErrorText, Field } from '../../ui/controls'
import { day } from '../data/employees.js'
import { formatTime } from '../sim/engine.js'

const minutes = value => {
  const [hours, mins] = value.split(':').map(Number)
  return hours * 60 + mins
}
const timeValue = minute => [Math.floor(minute / 60), minute % 60].map(part => String(part).padStart(2, '0')).join(':')

export default function Overtime({ date, holiday, records, people, canManage, refresh }) {
  const [employee, setEmployee] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState(null)
  const linked = records.filter(row => people.some(person => person.id === row.employee_id))

  function select(id) {
    const record = records.find(row => row.employee_id === id)
    setEmployee(id)
    setStart(timeValue(record?.start_minute ?? (holiday ? day.workStart : day.workEnd)))
    setEnd(timeValue(record?.end_minute ?? (holiday ? 12 * 60 : 19 * 60)))
    setIssue(null)
  }

  async function update(request) {
    setBusy(true)
    setIssue(null)
    try {
      await unwrap(request)
      await refresh()
    } catch (error) {
      setIssue(error)
    } finally {
      setBusy(false)
    }
  }

  function save(event) {
    event.preventDefault()
    const start_minute = holiday ? minutes(start) : day.workEnd
    const end_minute = minutes(end)
    if (!people.some(person => person.id === employee) || !Number.isInteger(start_minute) ||
        !Number.isInteger(end_minute) || end_minute <= start_minute) {
      setIssue(new Error('Select an employee and set the end time after the start time.'))
      return
    }
    void update(db.from('office_overtime').upsert({ work_date: date, employee_id: employee, start_minute, end_minute }))
  }

  return <details className="office-links">
    <summary>Overtime ({linked.length})</summary>
    <div className="office-links-panel">
      {linked.length ? <ul className="office-overtime-list">{linked.map(row =>
        <li key={row.employee_id}>
          <span>{people.find(person => person.id === row.employee_id).full_name} · {formatTime(holiday ? row.start_minute : day.workEnd)}–{formatTime(row.end_minute)}</span>
          {canManage && <Button size="small" variant="ghost" disabled={busy} onClick={() => void update(
            db.from('office_overtime').delete().eq('work_date', date).eq('employee_id', row.employee_id)
          )}>Remove</Button>}
        </li>
      )}</ul> : <p>No overtime scheduled.</p>}
      {canManage && (people.length ? <form className="office-actions" onSubmit={save}>
        <Field label="Overtime employee"><select required value={employee} disabled={busy} onChange={event => select(event.target.value)}>
          <option value="">Select a linked employee</option>
          {people.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
        </select></Field>
        {holiday && <Field label="Overtime starts"><input type="time" required value={start} onChange={event => setStart(event.target.value)} /></Field>}
        <Field label="Overtime ends"><input type="time" required value={end} onChange={event => setEnd(event.target.value)} /></Field>
        <Button type="submit" variant="primary" disabled={busy || !employee}>Save overtime</Button>
      </form> : <p>Link employees to their avatars to schedule overtime.</p>)}
      {canManage && !holiday && people.length > 0 && <p>Overtime begins at {formatTime(day.workEnd)} on regular days.</p>}
      <ErrorText issue={issue} />
    </div>
  </details>
}
