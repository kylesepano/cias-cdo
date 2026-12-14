import { useId, useState } from 'react'
import { ArrowLeft, Building2, CalendarOff, Check, Crosshair, GripVertical, Pencil, UserRoundPlus, X } from 'lucide-react'
import { avatars, genders } from '../data/avatars.js'
import { statuses } from '../data/employees.js'
import { workstations } from '../data/layout.js'
import { cleanStatusNote, statusNoteLimit } from '../data/roster.js'
import { formatTime } from '../sim/engine.js'
import { Activity, Portrait } from './People.jsx'

function EmployeeForm({ person, desks, save, close, adding = false }) {
  const fieldId = useId()
  const [draft, change] = useState(person)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const update = event => {
    change({ ...draft, [event.target.name]: event.target.value })
    setError('')
  }
  return <form className="edit-form" onSubmit={async event => {
    event.preventDefault()
    if (saving) return
    const profile = { ...draft, name: draft.name.trim(), role: draft.role.trim() }
    if (!profile.name || !profile.role) setError('Enter a name and role.')
    else if (!desks.some(desk => desk.id === profile.desk)) setError('Choose an available workstation.')
    else {
      setSaving(true)
      setError('')
      try {
        if (!await save(profile)) setError('Choose an available workstation.')
      } catch (failure) { setError(failure.message) }
      finally { setSaving(false) }
    }
  }}>
    <label>Name<input required maxLength={30} name="name" value={draft.name} onChange={update} autoFocus={adding} /></label>
    <label>Role<input required maxLength={34} name="role" value={draft.role} onChange={update} /></label>
    <label><span id={fieldId + '-gender'}>Gender</span><select name="gender" aria-labelledby={fieldId + '-gender'} value={draft.gender} onChange={update}>
      {Object.entries(genders).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <label className="color-field">Clothing color<input type="color" name="color" value={draft.color} onChange={update} /></label>
    <label><span id={fieldId + '-desk'}>Workstation</span><select name="desk" aria-labelledby={fieldId + '-desk'} value={draft.desk} onChange={update}>
      {!desks.some(desk => desk.id === draft.desk) && <option value={draft.desk} disabled>Select an available workstation</option>}
      {desks.map(desk => <option key={desk.id} value={desk.id}>{desk.name}</option>)}
    </select></label>
    <fieldset className="avatar-picker">
      <legend>Avatar</legend>
      <div className="avatar-grid">{Object.entries(avatars).map(([id, { label }]) => <label className="avatar-option" key={id} title={label}>
        <input className="sr-only" type="radio" name="avatar" value={id} checked={draft.avatar === id} onChange={update} />
        <span className="avatar-tile"><Portrait person={{ ...draft, avatar: id }} /><span>{label}</span></span>
      </label>)}</div>
    </fieldset>
    {error && <p className="form-note" role="alert">{error}</p>}
    <div className="flex gap-2">
      <button type="submit" className="solid-button" disabled={saving}>{saving ? 'Saving…' : adding ? 'Add employee' : 'Save changes'}</button>
      <button type="button" className="secondary-button" disabled={saving} onClick={close}>Cancel</button>
    </div>
  </form>
}

export function AddEmployee({ person, desks, save, close }) {
  return <>
    <div className="panel-back"><button onClick={close}><ArrowLeft size={16} /> Team directory</button>
      <button className="icon-button" aria-label="Close new employee form" onClick={close}><X size={17} /></button></div>
    <div className="profile-body">
      <div className="profile-person"><span className="side-heading-icon"><UserRoundPlus size={20} /></span><h3>Add employee</h3></div>
      <EmployeeForm {...{ person, desks, save, close }} adding />
    </div>
  </>
}

function StatusNote({ note, save }) {
  const id = useId()
  const [draft, setDraft] = useState(note)
  const value = cleanStatusNote(draft)
  return <form className="status-note-form" onSubmit={event => {
    event.preventDefault()
    if (value !== note) save(value)
  }}>
    <label htmlFor={id}>Status note</label>
    <textarea id={id} value={draft} maxLength={statusNoteLimit} rows={2}
      placeholder="e.g. Meeting at Tourism Hall" onChange={event => setDraft(event.target.value)} />
    <div className="status-note-actions">
      <button type="submit" className="secondary-button" disabled={value === note}>Save note</button>
      {note && <button type="button" className="note-clear" onClick={() => save('')}>Clear note</button>}
    </div>
  </form>
}

export function Profile({ person, live, activity, desks, follow, onFollow, close, save, setStatus, saveNote, canEdit, employeeDetails }) {
  const [editing, setEditing] = useState(false)
  const statusId = useId()
  const desk = workstations.find(item => item.id === person.desk)
  const active = ['task', 'walk', 'orient', 'lowering', 'rising'].includes(live.phase) ? live.target?.event?.id : null
  return <>
    <div className="panel-back"><button onClick={close}><ArrowLeft size={16} /> Team directory</button>
      <button className="icon-button" title="Close profile" aria-label="Close profile" onClick={close}><X size={17} /></button></div>
    <div className="profile-body">
      <div className="profile-person"><Portrait person={person} large /><div><h3>{person.name}</h3>
        <p>{person.role}{person.gender !== 'unspecified' && <span className="profile-gender"> · {genders[person.gender]}</span>}</p></div></div>
      <div className="profile-status"><Activity activity={activity} /><span><Building2 size={13} />{desk.name}</span></div>
      {editing ? <EmployeeForm {...{ person, desks }} save={async draft => {
        if (!await save(draft)) return false
        setEditing(false)
        return true
      }} close={() => setEditing(false)} /> : <>
        {employeeDetails}
        {canEdit && <div className="status-setting">
          <label htmlFor={statusId}>Set status</label>
          <select id={statusId} value={person.status ?? 'automatic'} onChange={event => setStatus(event.target.value)}>
            {Object.entries(statuses).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>}
        {canEdit ? <StatusNote key={person.note ?? ''} note={person.note ?? ''} save={saveNote} /> :
          person.note && <p className="team-status-note">{person.note}</p>}
        <div className="profile-actions">
          <button className={follow ? 'solid-button' : 'secondary-button'} aria-pressed={follow} onClick={onFollow}><Crosshair size={16} /> {follow ? 'Following' : 'Follow'}</button>
          {canEdit && <button className="secondary-button" onClick={() => setEditing(true)}><Pencil size={15} /> Edit profile</button>}
        </div>
        <h4 className="section-label">Today’s schedule</h4>
        <ol className="schedule">{live.schedule.map(event => <li key={event.id}
          className={live.skipped.has(event.id) ? 'schedule-skipped' : event.id === active ? 'schedule-active' : ''}>
          <span className="schedule-marker">{live.done.has(event.id) ? <Check size={11} /> :
            live.skipped.has(event.id) ? <span className="sr-only">Skipped</span> : <i />}</span>
          <div><strong>{event.title}</strong><time>{formatTime(event.at)}{event.until && <>–{formatTime(event.until)}</>}</time></div>
        </li>)}</ol>
      </>}
    </div>
  </>
}

export function TeamRow({ person, activity, open, locate, startDrag, toggleLeave }) {
  return <li className="team-item"><button className="team-row" onClick={open} onPointerDown={event => {
    if (event.pointerType !== 'touch' || event.target.closest('.drag-handle')) startDrag?.(event, person.id)
  }}>
    <Portrait person={person} />
    <span className="team-name"><strong>{person.name}</strong><small>{person.role}</small>
      {person.note && <span className="team-status-note">{person.note}</span>}
    </span>
    <Activity activity={activity} withLabel={false} />
    {startDrag && <span className="drag-handle" title="Drag to assign a workstation"><GripVertical size={15} aria-hidden="true" /></span>}
  </button>
    <button type="button" className="icon-button team-locate" aria-label={'Locate ' + person.name}
      title={'Locate ' + person.name} onClick={locate}><Crosshair size={16} aria-hidden="true" /></button>
    {toggleLeave && <button type="button" className="leave-toggle" aria-label={'Toggle leave for ' + person.name} aria-pressed={Boolean(person.onLeave)}
      title={person.onLeave ? 'Clear leave' : 'Mark on leave'} onClick={toggleLeave}>
      <CalendarOff size={13} aria-hidden="true" /><span>{person.onLeave ? 'On leave' : 'Leave'}</span>
    </button>}
  </li>
}
