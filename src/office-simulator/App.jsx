import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import {
  Activity as ActivityIcon, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Box, Clock3, Focus, Layers3, Minus, Mouse, PanelRight, Pause, Play, Plus, RotateCcw,
  Info, Lock, Maximize, Minimize, PencilRuler, ScanLine, Search, Settings2, UserRoundPlus, Users, X,
} from 'lucide-react'
import { Dialog } from '../ui/controls'
import { useTheme } from '../theme'
import { day, isLunch } from './data/employees.js'
import { newEmployee } from './data/roster.js'
import { restoreOffice } from './data/ciasOffice.js'
import { OfficeSimulation, formatTime } from './sim/engine.js'
import { endMeeting, startMeeting } from './sim/meeting.js'
import { layoutGeometry } from './sim/editorLayout.js'
import { OfficeScene } from './scene/OfficeScene.jsx'
import { EventRow, Portrait } from './ui/People.jsx'
import { AddEmployee, Profile, TeamRow } from './ui/Profile.jsx'
import { useEmployeeDrag } from './ui/useEmployeeDrag.js'
import { OfficeEditor } from './ui/OfficeEditor.jsx'
import { useOfficeEditor } from './ui/useOfficeEditor.js'
import { StatusLegend } from './ui/StatusLegend.jsx'

const panKeys = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
}
const graphicsPreferenceKey = 'cias.office.low-graphics'

function IconButton({ title, onClick, children, pressed, className = '', shortcut, disabled }) {
  return <button className={'icon-button ' + className} title={title} aria-label={title} aria-pressed={pressed}
    aria-keyshortcuts={shortcut} onClick={onClick} disabled={disabled}>{children}</button>
}

function App({ data, canEdit, saveShared, approvedLeave, attendance, attendanceReady, initialPreviewTime, linkedEmployee, controls, settingsTitle, employeeDetails, employeeDirectory }) {
  const { theme } = useTheme()
  const darkMode = theme === 'dark'
  const [startingOffice] = useState(() => restoreOffice(data))
  const [staff, setStaff] = useState(startingOffice.staff)
  const [officeState, setOfficeState] = useState(startingOffice.office)
  const [defaultDesign, setDefaultDesign] = useState(startingOffice.defaultDesign)
  const rootRef = useRef(null)
  const viewportRef = useRef(null)
  const legendButtonRef = useRef(null)
  const picker = useRef(null)
  const simulationRef = useRef(null)
  if (!simulationRef.current) simulationRef.current = new OfficeSimulation(staff, officeState)
  const simulation = simulationRef.current
  const [, refresh] = useReducer(value => value + 1, 0)
  useLayoutEffect(() => {
    const windows = new Map()
    for (const row of approvedLeave ?? []) {
      const shifts = windows.get(row.employee_id) ?? []
      shifts.push([row.start_minute, row.end_minute])
      windows.set(row.employee_id, shifts)
    }
    simulation.approvedLeaveWindows = windows
    refresh()
  }, [simulation, approvedLeave])
  useLayoutEffect(() => {
    if (simulation.attendance === attendance) return
    simulation.attendance = attendance
    simulation.restart()
    refresh()
  }, [simulation, attendance])
  const [running, setRunning] = useState(true)
  const [previewTime, setPreviewTime] = useState(initialPreviewTime)
  const [speed, setSpeed] = useState(1)
  const [selection, setSelection] = useState(null)
  const [follow, setFollow] = useState(null)
  const [panelSpace, setPanelSpace] = useState({ narrow: true, tall: false })
  const [sidebarPreference, setSidebar] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const [lowGraphics, setLowGraphics] = useState(() => {
    try { return window.localStorage.getItem(graphicsPreferenceKey) === 'true' }
    catch { return false }
  })
  const changeGraphics = enabled => {
    setLowGraphics(enabled)
    try { window.localStorage.setItem(graphicsPreferenceKey, String(enabled)) }
    catch { /* The setting still applies for this visit. */ }
  }
  const sidebar = sidebarPreference ?? (!panelSpace.narrow || panelSpace.tall)
  const [tab, setTab] = useState('team')
  const [teamSearch, setTeamSearch] = useState('')
  const [locating, setLocating] = useState(null)
  const [names, setNames] = useState(true)
  const [indicators, setIndicators] = useState(true)
  const [command, setCommand] = useState(null)
  const [newDraft, setNewDraft] = useState(null)
  const [notice, setNotice] = useState(() => officeState.notice ? { text: officeState.notice } : '')
  const editor = useOfficeEditor(officeState, defaultDesign, async (result, asDefault) => {
    const nextDefault = asDefault ? result.design : defaultDesign
    await saveShared({ design: result.design, defaultDesign: nextDefault, staff: simulation.staff })
    const changed = layoutGeometry(result.layout) !== layoutGeometry(officeState.layout)
    simulation.layout = result.layout
    simulation.navigation = result.navigation
    if (changed) simulation.restart()
    setOfficeState(result)
    if (asDefault) setDefaultDesign(result.design)
    setNotice({ text: asDefault ? 'Office layout saved as shared default.' :
      changed ? 'Office layout saved. The workday has restarted.' : 'Office appearance saved.' })
  }, picker, viewportRef)
  const editingOffice = Boolean(editor.draft)
  const { workstations } = officeState.layout
  const time = simulation.minute
  const lunchBreak = !attendance?.holiday && isLunch(time)
  const lightsOff = simulation.lightsOff
  const entranceLocked = simulation.entranceLocked
  const present = simulation.people.filter(person => person.visible).length
  const meeting = simulation.meeting
  const seated = meeting && [...meeting.participants.values()].filter(participant => participant.seated).length
  const chosen = selection?.kind === 'person' ? staff.find(person => person.id === selection.id) : null
  const live = chosen && simulation.people.find(person => person.id === chosen.id)
  const inspect = selection?.kind === 'object' ? selection : null
  const progress = (time - day.start) / (day.end - day.start) * 100

  useLayoutEffect(() => {
    const root = rootRef.current
    const update = () => {
      const narrow = root.clientWidth <= 700
      const tall = root.clientHeight >= 620
      setPanelSpace(previous => previous.narrow === narrow && previous.tall === tall ? previous : { narrow, tall })
    }
    const observer = new ResizeObserver(update)
    update()
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const syncFullscreen = () => {
      setFullscreen(document.fullscreenElement === rootRef.current)
      setFullscreenError(false)
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  async function toggleFullscreen() {
    const root = rootRef.current
    if (!root) return
    try {
      if (document.fullscreenElement === root) await document.exitFullscreen()
      else await root.requestFullscreen()
    } catch {
      setFullscreenError(true)
    }
  }

  const toggleFollow = () => {
    const next = follow ? null : chosen.id
    setLocating(null)
    setFollow(next)
    if (next && panelSpace.narrow) {
      setSidebar(false)
      viewportRef.current?.focus({ preventScroll: true })
    }
  }

  const closeSelection = () => { setSelection(null); setFollow(null); setLocating(null) }
  const selectPerson = useCallback(id => {
    setNewDraft(null)
    setSelection({ kind: 'person', id })
    setSidebar(true)
    setTab('team')
    setFollow(previous => previous === id ? previous : null)
    setLocating(null)
  }, [])
  const locatePerson = person => {
    const avatar = simulation.people.find(entry => entry.id === person.id)
    const desk = workstations.find(entry => entry.id === person.desk)
    const position = avatar?.visible ? [avatar.x, .6, avatar.z] : desk && [desk.x, .9, desk.z]
    selectPerson(person.id)
    if (!position) return
    setFollow(null)
    setCommand({ type: 'locate', position })
    setLocating({ name: person.name, desk: avatar?.visible ? null : desk })
  }
  const words = teamSearch.trim().toLocaleLowerCase().split(/\s+/)
  const visibleStaff = staff.filter(person => {
    const linked = employeeDirectory?.get(person.employeeId)
    const text = [person.name, person.role, linked?.full_name, linked?.designation].join(' ').toLocaleLowerCase()
    return words.every(word => text.includes(word))
  })
  const linkedAvatar = staff.find(person => person.employeeId === linkedEmployee)?.id
  useEffect(() => {
    if (linkedAvatar) selectPerson(linkedAvatar)
  }, [linkedAvatar, selectPerson])
  const selectObject = useCallback(object => {
    const deskId = object.id?.replace(/-chair$/, '')
    const person = employeeDetails && staff.find(candidate => candidate.employeeId && candidate.desk === deskId)
    if (person) {
      selectPerson(person.id)
      return
    }
    setSelection({ kind: 'object', ...object })
    setFollow(null)
    setLocating(null)
  }, [employeeDetails,selectPerson,staff])
  const jump = type => {
    if (type === 'reset' || type === 'center') { setFollow(null); setLocating(null) }
    setCommand({ type })
  }
  const pan = (x, y) => {
    setFollow(null)
    setLocating(null)
    setCommand({ type: 'pan', x, y })
  }
  const cameraKeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Home') {
      event.preventDefault()
      jump('center')
    } else if (Object.hasOwn(panKeys, event.key)) {
      event.preventDefault()
      pan(...panKeys[event.key])
    }
  }
  const startSceneGesture = event => {
    if (editingOffice) {
      editor.onPointerDown(event)
      return
    }
    if (!canEdit || !(event.target instanceof HTMLCanvasElement)) return
    const modifiedDrag = event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey)
    if (event.button === 2 || modifiedDrag || (event.pointerType === 'touch' && !event.isPrimary)) {
      setFollow(null)
      return
    }
    if (event.button !== 0) return
    const id = picker.current?.personAt(event.clientX, event.clientY)
    if (id && startDrag(event, id, true)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  const restart = () => {
    simulation.restart()
    closeSelection()
    setCommand({ type: 'reset' })
    setRunning(true)
    refresh()
  }
  const toggleRunning = () => setRunning(value => !value)
  const toggleMeeting = () => {
    if (simulation.meeting) endMeeting(simulation)
    else if (!startMeeting(simulation)) {
      setNotice({ text: 'A meeting needs employees in the office and reachable chairs near the executive table.', error: true })
      return
    }
    setNotice('')
    setRunning(true)
    refresh()
  }

  const simulationKeydown = event => {
    if (editingOffice || settingsOpen || legendOpen || event.code !== 'Space' || event.repeat ||
        event.target.closest('input, select, textarea, button, summary, [contenteditable]')) return
    event.preventDefault()
    toggleRunning()
  }

  const save = async edited => {
    if (!canEdit || !simulation.deskAvailable(edited.desk, edited.id)) return false
    const existing = simulation.staff.find(person => person.id === edited.id)
    const next = existing
      ? simulation.staff.map(person => person.id === edited.id ? { ...existing, ...edited } : person)
      : [...simulation.staff, edited]
    await saveShared({ design: officeState.design, defaultDesign, staff: next })
    edited = next.find(person => person.id === edited.id)
    if (!simulation.saveEmployee(edited)) return false
    setStaff(simulation.staff)
    return true
  }

  const saveWithNotice = async edited => {
    try { return await save(edited) }
    catch (error) { setNotice({ text: error.message, error: true }); return null }
  }

  const assignDesk = async (id, deskId) => {
    const employee = simulation.staff.find(person => person.id === id)
    const desk = workstations.find(item => item.id === deskId)
    if (!employee || !desk || employee.desk === desk.id) return
    const saved = await saveWithNotice({ ...employee, desk: desk.id })
    if (saved === false) {
      setNotice({ text: desk.name + ' is occupied. Drop on an available workstation.', error: true })
      return
    }
    if (saved) setNotice({ text: employee.name + ' assigned to ' + desk.name + '.' })
  }
  const { draggedId, ghost, startDrag: beginDrag } = useEmployeeDrag(picker, selectPerson, assignDesk, () => {
    setFollow(null)
    setNotice('')
  })
  const startDrag = canEdit ? beginDrag : undefined
  const dragged = staff.find(person => person.id === draggedId)
  const dropDesks = dragged && workstations.filter(desk => desk.id !== dragged.desk && simulation.deskAvailable(desk.id, dragged.id))
  const openDesks = workstations.filter(desk => simulation.deskAvailable(desk.id))
  const beginAdd = () => {
    if (!openDesks.length) return
    closeSelection()
    setNewDraft(newEmployee(staff, openDesks[0].id))
  }
  const beginEditor = () => {
    closeSelection()
    setNewDraft(null)
    setNotice('')
    setSidebar(true)
    editor.begin()
  }

  return <div ref={rootRef} className="office-simulator" data-theme={darkMode ? 'dark' : 'light'} onKeyDown={simulationKeydown}>
    <header className="office-topbar">
      <div className="app-width topbar-inner">
        <div className="office-brand">
          <span className="office-brand-mark" aria-hidden="true"><Box size={19} strokeWidth={1.65} /></span>
          <h1>Office Simulator</h1>
        </div>
        <div className="office-clock">
          <Clock3 size={17} aria-hidden="true"/>
          <div><span>{lunchBreak ? 'Lunch break' : 'Office time'} · Day {simulation.dayNumber}</span><strong>{formatTime(time)}</strong></div>
        </div>
        <div className="header-actions">
          {controls && <button type="button" className="secondary-button office-settings-button" aria-label={settingsTitle}
            title={settingsTitle} onClick={() => setSettingsOpen(true)} disabled={editingOffice || Boolean(newDraft)}>
            <Settings2 size={16} aria-hidden="true"/><span>{settingsTitle}</span>
          </button>}
          {canEdit && <button type="button" className="secondary-button edit-office-button" onClick={beginEditor} disabled={editingOffice || Boolean(meeting)} aria-label="Edit office"><PencilRuler size={16} /><span>Edit office</span></button>}
          {document.fullscreenEnabled && <IconButton title={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            onClick={toggleFullscreen} pressed={fullscreen}>
            {fullscreen ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
          </IconButton>}
          <IconButton title={sidebar ? 'Hide sidebar' : 'Show sidebar'} onClick={() => setSidebar(!sidebar)} pressed={sidebar}
            disabled={editingOffice}><PanelRight size={19} /></IconButton>
        </div>
      </div>
    </header>

    <div className="app-width office-stage">
      {fullscreenError && <p className="office-fullscreen-error" role="status">Fullscreen could not be changed in this browser.</p>}
      <div className="office-command-bar">
        <span className="live-pill"><i className={running && attendanceReady && !editingOffice ? 'pulse-dot' : 'pause-dot'} />
          {editingOffice ? 'Editing' : running && attendanceReady ? 'Live' : 'Paused'}</span>
        {attendance && !editingOffice && !meeting && <form className="office-preview" onSubmit={event => {
          event.preventDefault()
          const [hours, minutes] = previewTime.split(':').map(Number)
          if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return
          simulation.seek(hours * 60 + minutes)
          setRunning(false)
          refresh()
        }}>
          <label>Preview time <input type="time" required value={previewTime} onChange={event => setPreviewTime(event.target.value)} /></label>
          <button type="submit" className="secondary-button">Go to time</button>
        </form>}
        <div className="office-meeting">
          <button type="button" className="secondary-button" onClick={toggleMeeting}
            disabled={editingOffice || !attendanceReady || (meeting ? meeting.phase === 'ending' : !present)}>
            <Users size={16} /> {meeting ? 'End meeting' : 'Call meeting'}
          </button>
          {meeting && <span role="status">{meeting.phase === 'ending' ? 'Returning meeting chairs…' :
            meeting.phase === 'active' ? 'Meeting in progress' : 'Setting up the meeting'}{meeting.phase !== 'ending' &&
            ` · ${seated} of ${meeting.participants.size} seated`}</span>}
        </div>
      </div>

      <div className={'dashboard ' + (sidebar ? '' : 'dashboard-wide')}>
        <section className="scene-card" aria-label="Interactive 3D office">
          <div className={'viewport' + (editor.placing ? ' viewport-placing' : '') + (editor.dragging ? ' viewport-moving' : '')}
            ref={viewportRef} tabIndex={0} role="group" aria-label="Office camera view" onKeyDown={cameraKeydown}
            onPointerDownCapture={startSceneGesture} onPointerMove={editor.onPointerMove} onPointerUp={editor.endDrag}
            onPointerCancel={event => editor.endDrag(event, true)} onLostPointerCapture={event => editor.endDrag(event, true)}
            onClickCapture={editor.onClick}>
            <OfficeScene {...{ simulation, speed, refresh, names, indicators, selection, selectPerson, follow, command,
              picker, startDrag, dropDesks }} locatedDesk={locating?.desk}
              layout={editor.layout} editing={editingOffice} activeItem={editor.activeItem} lightsOff={lightsOff} entranceLocked={entranceLocked} darkMode={darkMode} lowGraphics={lowGraphics}
              selectObject={editingOffice ? editor.pickObject : selectObject} people={staff} running={running && attendanceReady && !editingOffice} />
            <div className="scene-caption"><span><Layers3 size={15} /> {editingOffice ? 'Layout preview' : 'Floor plan'}</span><span className="caption-divider" /><span>{lightsOff ? 'Lights off' : 'Isometric'}</span></div>
            {entranceLocked && <div className="entrance-status"><Lock size={13} aria-hidden="true" /> Entrance locked</div>}
            {editor.placing && <div className="placement-hint" role="status">Click the floor to place {editor.activeItem?.name}.</div>}
            <div className="view-tools" role="group" aria-label="Camera controls">
              <div className="camera-tool-row">
                <IconButton title="Zoom in" onClick={() => jump('in')}><Plus size={19} /></IconButton>
                <IconButton title="Zoom out" onClick={() => jump('out')}><Minus size={19} /></IconButton>
                <IconButton title="Reset camera" onClick={() => jump('reset')}><Focus size={18} /></IconButton>
              </div>
              <div className="pan-pad" role="group" aria-label="Pan camera">
                <IconButton className="pan-up" title="Pan up" shortcut="ArrowUp" onClick={() => pan(0, 1)}><ArrowUp size={16} /></IconButton>
                <IconButton className="pan-left" title="Pan left" shortcut="ArrowLeft" onClick={() => pan(-1, 0)}><ArrowLeft size={16} /></IconButton>
                <IconButton className="pan-center" title="Center view" shortcut="Home" onClick={() => jump('center')}>Center</IconButton>
                <IconButton className="pan-right" title="Pan right" shortcut="ArrowRight" onClick={() => pan(1, 0)}><ArrowRight size={16} /></IconButton>
                <IconButton className="pan-down" title="Pan down" shortcut="ArrowDown" onClick={() => pan(0, -1)}><ArrowDown size={16} /></IconButton>
              </div>
            </div>
            {inspect && <div className="object-card"><span className="clock-icon"><ScanLine size={18} /></span><div><strong>{inspect.title}</strong><p>{inspect.id === 'entry' ? entranceLocked ? 'Locked while the office is empty' : 'Unlocked while employees are present' : inspect.detail}</p></div>
              <IconButton title="Close object details" onClick={closeSelection}><X size={16} /></IconButton></div>}
            {follow && !inspect && <div className="follow-state"><Focus size={15} /> Following {chosen?.name}</div>}
            {locating && !follow && !editingOffice && <div className="follow-state" role="status"><Focus size={15} />
              {locating.desk ? locating.name + ' · ' + locating.desk.name : 'Located ' + locating.name}</div>}
            {(notice || dragged) && <div className={'assignment-notice' + (notice?.error ? ' assignment-error' : '')} role="status">
              {dragged ? (dropDesks.length ? 'Drop on a highlighted workstation.' : 'All other workstations are occupied.') : notice.text}
              {!dragged && <IconButton title="Dismiss assignment message" onClick={() => setNotice('')}><X size={15} /></IconButton>}
            </div>}
            <div className="view-hint"><Mouse size={14} /> {editingOffice ? 'Drag an item to move it' : 'Drag to orbit'} <span /> Right-drag to pan <span /> Scroll to zoom</div>
          </div>
          <div className="timeline" role="progressbar" aria-label="Day progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><i style={{ width: progress + '%' }} /></div>
          <div className="sim-toolbar">
            <div className="transport">
              <button className="play-button" onClick={toggleRunning} disabled={editingOffice} title={running ? 'Pause (Space)' : 'Resume (Space)'}>
                {running ? <Pause size={17} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                {running ? 'Pause' : 'Resume'}
              </button>
              <IconButton title="Restart workday" onClick={restart} disabled={editingOffice || Boolean(meeting)}><RotateCcw size={17} /></IconButton>
              <span className="toolbar-divider" />
              <div className="speed-set" aria-label="Simulation speed">
                {[1, 2, 5].map(value => <button key={value} className={speed === value ? 'speed-active' : ''} aria-label={value + 'x speed'} aria-pressed={speed === value} onClick={() => setSpeed(value)}>{value}x</button>)}
              </div>
            </div>
            <div className="display-controls">
              <button className="display-button" aria-label="Name labels" title="Toggle name labels" aria-pressed={names} onClick={() => setNames(value => !value)}><span className="name-icon">Aa</span><span>Names</span></button>
              <button className="display-button" aria-label="Activity indicators" title="Toggle activity indicators" aria-pressed={indicators} onClick={() => setIndicators(value => !value)}><ActivityIcon size={16} /><span>Activity</span></button>
              <button ref={legendButtonRef} type="button" className="display-button" aria-label="Employee status legend" aria-haspopup="dialog"
                title="Employee status legend" onClick={() => setLegendOpen(true)}><Info size={16} aria-hidden="true" /><span>Legend</span></button>
            </div>
          </div>
        </section>

        {sidebar && <aside className="side-card" aria-label="Office directory and activity">
          {editingOffice ? <OfficeEditor {...editor} /> : newDraft ? <AddEmployee person={newDraft} desks={openDesks} close={() => setNewDraft(null)} save={async person => {
            if (!await save(person)) return false
            selectPerson(person.id)
            return true
          }} /> : chosen ? <Profile key={chosen.id + ':' + chosen.desk} person={chosen} live={live} activity={simulation.displayActivity(live)}
            desks={workstations.filter(desk => simulation.deskAvailable(desk.id, chosen.id))} save={save} canEdit={canEdit}
            setStatus={status => saveWithNotice({ ...chosen, status })}
            saveNote={note => saveWithNotice({ ...chosen, note })}
            close={closeSelection} follow={follow === chosen.id} onFollow={toggleFollow}
            employeeDetails={chosen.employeeId && employeeDetails?.(chosen.employeeId)} /> : <>
            <div className="side-heading">
              <span className="side-heading-icon"><Users size={19} /></span>
              <div><h2>Office team</h2><p>{staff.length} employees</p></div>
              <span className="present-pill"><i />{present} in office</span>
            </div>
            <div className="side-tabs" aria-label="Sidebar view">
              <button className={tab === 'team' ? 'tab-active' : ''} aria-pressed={tab === 'team'} onClick={() => setTab('team')}><Users size={15} /> Directory</button>
              <button className={tab === 'log' ? 'tab-active' : ''} aria-pressed={tab === 'log'} onClick={() => setTab('log')}><ActivityIcon size={15} /> Activity log</button>
            </div>
            {tab === 'team' ? <>
              <label className="team-search"><Search size={16} aria-hidden="true"/>
                <input type="search" aria-label="Search office team" placeholder="Search name or role"
                  value={teamSearch} onChange={event => setTeamSearch(event.target.value)} />
              </label>
              {canEdit && <div className="roster-actions">
                <p>{openDesks.length ? 'Drag a person to an open cubicle.' : 'All workstations are assigned.'}</p>
                <button className="secondary-button" disabled={!openDesks.length} onClick={beginAdd}><UserRoundPlus size={15} /> Add employee</button>
              </div>}
              <ul className="list-scroll roster">{visibleStaff.map(person => <TeamRow key={person.id} person={person}
                activity={simulation.displayActivity(simulation.people.find(entry => entry.id === person.id))} startDrag={startDrag}
                open={() => selectPerson(person.id)} locate={() => locatePerson(person)}
                toggleLeave={canEdit && !person.employeeId ? () => saveWithNotice({ ...person, onLeave: !person.onLeave }) : undefined} />)}
                {!visibleStaff.length && <li className="empty-events">{teamSearch.trim() ? 'No matching employees.' : 'No employees in the office directory.'}</li>}
              </ul>
            </>
              : <ul className="list-scroll event-list">{simulation.log.length ? simulation.log.map(event => <EventRow key={event.id} event={event} staff={staff} />) : <li className="empty-events">Activity appears as employees arrive.</li>}</ul>}
          </>}
        </aside>}
      </div>
    </div>
    {legendOpen && <StatusLegend close={() => {
      setLegendOpen(false)
      requestAnimationFrame(() => legendButtonRef.current?.focus({ preventScroll: true }))
    }} />}
    {settingsOpen && <Dialog title={settingsTitle} close={() => setSettingsOpen(false)}>
      {controls(() => setSettingsOpen(false))}
      <div className="office-graphics-setting">
        <label className="check"><input type="checkbox" checked={lowGraphics} onChange={event => changeGraphics(event.target.checked)}
          aria-describedby="office-graphics-description" /> Low graphics</label>
        <p id="office-graphics-description">Reduces rendering resolution and turns off shadows on this browser.</p>
      </div>
      <div className="office-hours"><Clock3 size={15} aria-hidden="true" />
        <span>Work hours {formatTime(day.workStart)}–{formatTime(day.workEnd)}</span>
        <span>Lunch {formatTime(day.lunchStart)}–{formatTime(day.lunchEnd)}</span>
      </div>
    </Dialog>}
    <div className="employee-ghost" ref={ghost} aria-hidden="true" hidden={!dragged}>
      {dragged && <><Portrait person={dragged} /><strong>{dragged.name}</strong></>}
    </div>
  </div>
}

export default App


