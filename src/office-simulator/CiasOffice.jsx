import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { can, day, db, now, rpc, unwrap, useDirectory } from '../data'
import { useEvents, useExceptions } from '../calendar-data'
import { expandEvents } from '../recurrence'
import { Busy, Button, ErrorText } from '../ui/controls'
import Simulator from './App.jsx'
import { linkExactMatches, populateEmptyOffice, readOfficeExport, starterOffice } from './data/ciasOffice.js'
import { day as simulationDay } from './data/employees.js'
import Overtime from './ui/Overtime.jsx'
import LinkedEmployeeDetails from './ui/LinkedEmployeeDetails'
import './styles.css'

const officeKey = ['office-simulator']
const leaveKey = ['office-simulator-leave']
const overtimeKey = ['office_overtime']
const readShared = () => unwrap(db.from('office_simulator').select('version,data').eq('id', 1).maybeSingle())

function EmployeeLinks({ staff, directory, busy, save }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(staff.map(person => [person.id, person.employeeId || ''])))
  const unlinked = staff.filter(person => !directory.some(record => record.id === person.employeeId)).length
  const changed = staff.some(person => (person.employeeId || '') !== (draft[person.id] || ''))
  const ids = Object.values(draft).filter(Boolean)
  const duplicate = new Set(ids).size !== ids.length
  const suggest = () => {
    const proposed = staff.map(person => ({ ...person, employeeId: draft[person.id] || undefined }))
    setDraft(Object.fromEntries(linkExactMatches(proposed, directory).map(person => [person.id, person.employeeId || ''])))
  }
  return <details className="office-links">
    <summary>Employee links ({unlinked} to review)</summary>
    <div className="office-links-panel">
      <p>Link each avatar to its CIAS employee record for approved leave and overtime. The avatar and workstation stay as saved.</p>
      <div className="office-links-grid">
        {staff.map(person => <label key={person.id}>{person.name} · {person.desk}
          <select value={draft[person.id] || ''} onChange={event => setDraft({ ...draft, [person.id]: event.target.value })}>
            <option value="">Unlinked</option>
            {draft[person.id] && !directory.some(record => record.id === draft[person.id]) &&
              <option value={draft[person.id]}>Previously linked employee (inactive)</option>}
            {directory.map(record => <option value={record.id} key={record.id}>{record.full_name} · {record.designation}</option>)}
          </select>
        </label>)}
      </div>
      {duplicate && <p role="alert">A CIAS employee can be linked to one avatar.</p>}
      <div className="office-actions">
        <Button variant="outline" onClick={suggest}>Match exact names</Button>
        <Button disabled={busy || !changed || duplicate} onClick={() => save(staff.map(person => ({
          ...person, employeeId: draft[person.id] || undefined,
        })))}>Save employee links</Button>
      </div>
    </div>
  </details>
}

export default function CiasOffice({ user }) {
  const cache = useQueryClient()
  const [parameters] = useSearchParams()
  const employeeParameter = parameters.get('employee')
  const linkedEmployee = employeeParameter === 'me' ? user.id : employeeParameter
  const canManage = can(user, 'calendar:manage')
  const office = useQuery({
    queryKey: officeKey, queryFn: readShared,
    refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: 'always',
  })
  const directory = useDirectory()
  const employeeDirectory = useMemo(() => new Map(directory.data?.map(record => [record.id, record])), [directory.data])
  const [selectedDate, setSelectedDate] = useState('')
  const [today, setToday] = useState(() => now().toISODate())
  useEffect(() => {
    const timer = setInterval(() => setToday(now().toISODate()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const officeDate = selectedDate || today
  const start = day(officeDate).startOf('day')
  const from = start.toUTC().toISO()
  const to = start.plus({ days: 1 }).toUTC().toISO()
  const [instance, setInstance] = useState(0)
  // A running simulator owns its snapshot until an explicit reload. A background
  // refetch must never advance the version of an already open editor.
  const [snapshot, setSnapshot] = useState(undefined)
  const shared = snapshot === undefined ? office.data : snapshot
  const [pendingImport, setPendingImport] = useState(null)
  const [issue, setIssue] = useState(null)
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const leave = useQuery({
    queryKey: [...leaveKey, officeDate],
    queryFn: () => rpc('office_simulator_leave_windows', { office_date: officeDate }),
    enabled: Boolean(shared), refetchInterval: 60_000,
  })
  const holidays = useEvents(from, to, true)
  const exceptions = useExceptions(60_000)
  const holidayNames = useMemo(() => expandEvents(holidays.data ?? [], exceptions.data ?? [], from, to)
    .map(item => item.title), [holidays.data, exceptions.data, from, to])
  const holiday = holidayNames.length > 0
  const overtime = useQuery({
    queryKey: [...overtimeKey, officeDate],
    queryFn: () => unwrap(db.from('office_overtime').select('employee_id,start_minute,end_minute')
      .eq('work_date', officeDate).order('employee_id')),
    enabled: Boolean(shared), refetchInterval: 60_000,
  })
  const attendance = useMemo(() => ({
    date: officeDate, holiday,
    overtime: new Map((overtime.data ?? []).filter(row => holiday || row.end_minute > simulationDay.workEnd)
      .map(row => [row.employee_id, holiday ? row : { ...row, start_minute: simulationDay.workEnd }])),
  }), [officeDate, holiday, overtime.data])
  const attendanceError = leave.error || holidays.error || exceptions.error || overtime.error
  const attendanceReady = Boolean(leave.data && holidays.data && exceptions.data && overtime.data && !attendanceError)

  async function save(data, replace = false) {
    if (inFlight.current) throw new Error('An office save is already in progress.')
    inFlight.current = true
    setBusy(true)
    setIssue(null)
    try {
      const { data: version, error } = await db.rpc('save_office_simulator', {
        expected_version: shared?.version ?? 0,
        office_data: data,
      })
      if (error) {
        if (error.code === '40001') setConflict(true)
        throw new Error(error.message)
      }
      const updated = { version, data }
      cache.setQueryData(officeKey, updated)
      setSnapshot(updated)
      setConflict(false)
      if (replace) {
        setPendingImport(null)
        setInstance(value => value + 1)
        void cache.invalidateQueries({ queryKey: leaveKey })
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  function setup(data) {
    const staff = linkExactMatches(data.staff, directory.data)
    void save({ ...data, staff }, true).catch(setIssue)
  }

  async function setupEmployees() {
    try {
      await save(populateEmptyOffice(shared?.data ?? starterOffice, directory.data), true)
    } catch (error) {
      setIssue(error)
    }
  }

  async function reload() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setIssue(null)
    try {
      const latest = await readShared()
      cache.setQueryData(officeKey, latest)
      setSnapshot(latest)
      setConflict(false)
      setPendingImport(null)
      setInstance(value => value + 1)
      void cache.invalidateQueries({ queryKey: leaveKey })
    } catch (error) {
      setIssue(error)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function selectImport(event) {
    const [file] = event.target.files
    event.target.value = ''
    if (!file) return
    setIssue(null)
    setPendingImport(null)
    try {
      if (file.size > 500_000) throw new Error('Choose an office export smaller than 500 KB.')
      setPendingImport(readOfficeExport(JSON.parse(await file.text())))
    } catch (error) {
      setIssue(error instanceof SyntaxError ? new Error('The selected file is not a valid JSON export.') : error)
    }
  }

  if (snapshot === undefined && (office.isPending || office.isFetching)) return <Busy />
  if (snapshot === undefined && office.error) return <ErrorText issue={office.error} />
  // Freeze the first result before mounting the editor.
  if (snapshot === undefined && shared !== undefined) setSnapshot(shared)

  const controls = close => <div className="office-controls">
    {shared ? <>
      {shared.data.staff.some(person => person.employeeId === user.id) && linkedEmployee !== user.id &&
        <Button asChild size="small"><Link to="?employee=me" onClick={close}>My avatar</Link></Button>}
      {linkedEmployee && !shared.data.staff.some(person => person.employeeId === linkedEmployee) &&
        <span role="status">This employee has no linked avatar.</span>}
      <label className="office-date">Attendance date <input type="date" value={officeDate}
        onChange={event => setSelectedDate(day(event.target.value).isValid ? event.target.value : '')} /></label>
      {attendanceReady && holiday && <span className="office-holiday">Holiday · {holidayNames.join(', ')}</span>}
      {!attendanceReady && !attendanceError && <span role="status">Loading attendance…</span>}
      {attendanceReady && directory.data && <Overtime key={officeDate + holiday} date={officeDate} holiday={holiday}
        records={overtime.data} people={directory.data.filter(record => shared.data.staff.some(person => person.employeeId === record.id))}
        canManage={canManage} refresh={() => cache.invalidateQueries({ queryKey: [...overtimeKey, officeDate] })} />}
      {canManage && directory.data && <EmployeeLinks staff={shared.data.staff} directory={directory.data}
        busy={busy || conflict} save={staff => void save({ ...shared.data, staff }, true).catch(setIssue)} />}
    </> : <section className="office-setup" aria-label="Shared office setup">
      <p>{canManage ? 'Import an export from the standalone simulator or start with the supplied layout.' : 'An administrator can set up the shared office. The supplied layout is shown here until then.'}</p>
      {canManage && <div className="office-actions">
        <label>Office export <input type="file" accept=".json,application/json" onChange={selectImport} disabled={busy || conflict} /></label>
        {pendingImport
          ? <Button disabled={busy || conflict || !directory.data} onClick={() => setup(pendingImport)}>Import {pendingImport.staff.length} avatars</Button>
          : <Button variant="outline" disabled={busy || conflict || !directory.data?.length} onClick={() => void setupEmployees()}>Use supplied layout</Button>}
      </div>}
    </section>}
    {canManage && directory.error && <ErrorText issue={directory.error} />}
    {shared && attendanceError && <ErrorText issue={new Error('Attendance data is unavailable for this date.')} />}
    {!conflict && shared && <Button variant="ghost" onClick={() => void reload()} disabled={busy}>Reload shared office</Button>}
  </div>

  return <div className="office-page">
    <ErrorText issue={issue} />
    {(!shared || shared.data.staff.length === 0) && <section className="office-roster-notice" aria-label="Office employee setup">
      <span>{shared ? 'The saved office has no employee avatars.' : 'No shared office has been set up. This is the supplied layout.'}
        {' '}{canManage ? `Create linked avatars from the active CIAS employee directory.${!shared ? ' To restore your previous avatars and seating instead, import your office export through Set up office.' : ''}` : 'Ask an office administrator to set up the employee avatars.'}</span>
      {canManage && <Button size="small" disabled={busy || conflict || !directory.data?.length || Boolean(directory.error)}
        onClick={() => void setupEmployees()}>Create employee avatars{directory.data ? ` (${directory.data.length})` : ''}</Button>}
      {directory.error && <ErrorText issue={directory.error} />}
    </section>}
    {conflict && <div className="office-conflict" role="alert">
      <p>Someone saved a newer office. Reload to use their version and discard any open drafts.</p>
      <Button onClick={() => void reload()} disabled={busy}>Reload shared office</Button>
    </div>}
    <Simulator key={instance} data={shared?.data ?? starterOffice} canEdit={canManage && Boolean(shared)}
      saveShared={save} approvedLeave={leave.data} attendance={shared && attendanceReady ? attendance : null}
      attendanceReady={!shared || attendanceReady} initialPreviewTime={now().toFormat('HH:mm')}
      linkedEmployee={linkedEmployee} controls={controls} settingsTitle={shared ? 'Office settings' : 'Set up office'}
      employeeDirectory={employeeDirectory}
      employeeDetails={employeeId => <LinkedEmployeeDetails employeeId={employeeId} viewerId={user.id} date={officeDate}
        person={directory.data?.find(record => record.id === employeeId)} loading={directory.isPending} />} />
  </div>
}
