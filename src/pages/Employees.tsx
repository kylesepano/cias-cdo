import { useQuery } from '@tanstack/react-query'
import { Box, MessageSquare, Pencil, Search, UserRound, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { pages } from '../calendar-data'
import { calendarDateFilter } from '../calendar-range'
import { account, can, day, db, now, rpc, useAction, values, type Person, type Profile } from '../data'
import { availabilityEventHref, availabilityLabels, availabilityTime, useEmployeeAvailability, type EmployeeAvailability } from '../employee-availability'
import { EmployeeAccomplishments, EmployeeSchedule } from '../ui/EmployeeActivity'
import { EmployeeLeaveHistory } from '../ui/EmployeeLeaveHistory'
import { EmployeeTraining } from '../ui/EmployeeTraining'
import { EmployeeActivityHistory } from '../ui/EmployeeActivityHistory'
import { EmployeeWork, profileWorkTabs, type ProfileWorkTab } from '../ui/EmployeeWork'
import { Avatar, Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle } from '../ui/controls'

type Employee = Person & {
  supervisor_id:string|null; division:string; position_title:string; employment_classification:string
  office_contact:string; updated_at:string|null
}
const directoryKey='employee-directory'
const readDirectory=()=>pages<Employee>((start,end)=>db.rpc('employee_directory').range(start,end))
const employeeFields = [
  ['position_title','Position',120],['division','Division or unit',120],
  ['employment_classification','Employment classification',120],['office_contact','Office contact',160],
] as const

export function Employees({user}:{user:Profile}) {
  const [params,setParams]=useSearchParams()
  const linkedEmployee=params.get('employee')
  const linkedDate=params.get('date')
  const profileTab=params.get('tab')==='schedule' ? 'schedule' : 'overview'
  const staff=useQuery({queryKey:[directoryKey],queryFn:readDirectory})
  const [search,setSearch]=useState('')
  const [date,setDate]=useState(()=>calendarDateFilter(linkedDate,linkedDate)?.first ?? now().toISODate()!)
  const [availabilityFilter,setAvailabilityFilter]=useState('')
  const availability=useEmployeeAvailability(date)
  const [view,setView]=useState('grid')
  const [filters,setFilters]=useState({division:'',position_title:'',employment_classification:''})
  const [selection,setSelection]=useState<string|null>(null)
  const all=staff.data ?? []
  const selected=all.find(person=>person.id===(selection ?? linkedEmployee))
  const closeProfile=()=>{
    setSelection(null)
    if (!linkedEmployee) return
    const next=new URLSearchParams(params)
    for (const key of ['employee','tab','date']) next.delete(key)
    setParams(next,{replace:true})
  }
  const people=all.filter(person=>[person.full_name,person.designation,person.position_title,person.division]
    .some(value=>value.toLowerCase().includes(search.trim().toLowerCase())) &&
    (!filters.division || person.division===filters.division) &&
    (!filters.position_title || person.position_title===filters.position_title) &&
    (!filters.employment_classification || person.employment_classification===filters.employment_classification) &&
    (!availabilityFilter || availability.ready && availability.forEmployee(person.id).status===availabilityFilter))
  return <><PageTitle title="Employees" icon={UsersRound} description="Find colleagues and see who they report to."/>
    <div className="work-filters employee-calendar-controls">
      <Field label="Availability date"><input type="date" aria-label="Availability date" value={date}
        onChange={event=>{if (day(event.target.value).isValid) setDate(event.target.value)}}/></Field>
      <Button asChild size="small"><Link to={'/?from='+date+'&through='+date}>Open calendar for this date</Link></Button>
    </div>
    <p className="muted">Availability reflects scheduled leave, holidays, and overtime in Philippine time.</p>
    <div className="work-filters">
      {view!=='organization' && <>
        <select aria-label="Availability" value={availabilityFilter} disabled={!availability.ready}
          onChange={event=>setAvailabilityFilter(event.target.value)}>
          <option value="">All availability</option>
          {Object.entries(availabilityLabels).map(([status,label])=><option key={status} value={status}>{label}</option>)}
        </select>
        <label className="search"><Search size={16}/><input aria-label="Search employees" placeholder="Search employees" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        {(['division','position_title','employment_classification'] as const).map(key=>{
          const options=[...new Set(all.map(person=>person[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b))
          const label=key==='division' ? 'Division or unit' : key==='position_title' ? 'Position' : 'Employment classification'
          return options.length>0 && <select key={key} aria-label={label} value={filters[key]}
            onChange={event=>setFilters({...filters,[key]:event.target.value})}>
            <option value="">{label}: All</option>{options.map(option=><option key={option}>{option}</option>)}
          </select>
        })}
      </>}
      <div className="segmented" role="group" aria-label="Employee view">
        {[['grid','Grid'],['list','List'],['organization','Organization']].map(([key,label])=>
          <button type="button" key={key} aria-pressed={view===key} onClick={()=>setView(key)}>{label}</button>)}
      </div>
    </div>
    <ErrorText issue={staff.error || availability.error}/>
    {availability.pending && <Busy/>}
    {staff.isPending ? <Busy/> : view==='organization' ? <Organization people={all} open={setSelection} availability={availability.ready ? availability.forEmployee : undefined}/> :
      people.length ? <div className={view==='grid' ? 'people-grid' : 'stack'}>{people.map(person=><Card key={person.id} className="person">
        <div className="person-identity"><Avatar name={person.full_name} large/><div>
          <h2><button type="button" className="text-link" onClick={()=>setSelection(person.id)}>{person.full_name}</button></h2>
          <p>{[person.designation,person.division].filter(Boolean).join(' · ')}</p>
          {availability.ready && <AvailabilityBadge value={availability.forEmployee(person.id)}/>}
        </div></div>
        <div className="actions person-actions">
          <Button size="small" aria-label={'View employee: '+person.full_name} onClick={()=>setSelection(person.id)}>View employee</Button>
          {person.id!==user.id && <Link className="text-link" to={'/messages?person='+person.id}><MessageSquare size={15}/> Message</Link>}
          <Link className="text-link" to={'/office-simulator?employee='+person.id}
            aria-label={'View '+person.full_name+' in Office Simulator'}><Box size={15}/> View avatar</Link>
        </div>
      </Card>)}</div> : <Card><Empty title="No employees found"/></Card>}
    {linkedEmployee && staff.isSuccess && !selected && <Dialog title="Employee profile" close={closeProfile}>
      <Empty title="Employee unavailable"/>
    </Dialog>}
    {selected && <EmployeeProfile key={selected.id+'|'+(selection ? '' : profileTab)} person={selected} people={all} user={user}
      close={closeProfile} open={setSelection} date={date} initialTab={selection ? 'overview' : profileTab}
      availability={availability.ready ? availability.forEmployee(selected.id) : undefined}/>}
  </>
}

export function MyProfile({user}:{user:Profile}) {
  const [params,setParams]=useSearchParams()
  const tab=profileWorkTabs.find(([id])=>id===params.get('tab'))?.[0] ?? 'overview'
  const staff=useQuery({queryKey:[directoryKey],queryFn:readDirectory})
  const people=staff.data ?? []
  const person=people.find(employee=>employee.id===user.id)
  const date=now().toISODate()!
  const availability=useEmployeeAvailability(date)
  const navigate=useNavigate()
  return <>
    <PageTitle title="My profile" icon={UserRound} description={user.full_name}/>
    <ErrorText issue={staff.error || availability.error}/>
    {staff.isPending ? <Busy/> : person ? <EmployeeProfile person={person} people={people} user={user} date={date}
      pageTab={tab} changePageTab={next=>setParams(next==='overview' ? {} : {tab:next},{replace:true})}
      open={id=>navigate('/employees?employee='+id)} availability={availability.ready ? availability.forEmployee(user.id) : undefined}/> :
      !staff.error && <Card><Empty title="Employee profile unavailable"/></Card>}
  </>
}

function AvailabilityBadge({value}:{value:EmployeeAvailability}) {
  return <span className={'badge '+(value.status==='leave' || value.status==='partial_leave' ? 'needs_revision' : '')}>
    {availabilityLabels[value.status]}</span>
}

function Organization({people,open,availability}:{people:Employee[];open:(id:string)=>void;availability?:(id:string)=>EmployeeAvailability}) {
  const branches=new Map<string|null,Employee[]>()
  const activeIds=new Set(people.map(person=>person.id))
  for (const person of people) {
    const parent=person.supervisor_id && activeIds.has(person.supervisor_id) ? person.supervisor_id : null
    const group=branches.get(parent) ?? []
    group.push(person)
    branches.set(parent,group)
  }
  function branch(members:Employee[],className:string) {
    return <ul className={className}>{members.map(person=><li key={person.id}>
      <div className="employee-chart-person">
        <Avatar name={person.full_name}/>
        <div className="employee-chart-identity">
          <button type="button" className="text-link" onClick={()=>open(person.id)}>{person.full_name}</button>
          <small>{person.position_title || person.designation}</small>
          {person.division && <small>{person.division}</small>}
        </div>
        {availability && <AvailabilityBadge value={availability(person.id)}/>}
        <Button size="small" className="employee-chart-view" aria-label={'View employee: '+person.full_name}
          onClick={()=>open(person.id)}>View employee</Button>
      </div>
      {branches.has(person.id) && branch(branches.get(person.id)!,'employee-chart-reports')}
    </li>)}</ul>
  }
  const roots=branches.get(null) ?? []
  const leaders=roots.filter(person=>branches.has(person.id))
  const unassigned=roots.filter(person=>!branches.has(person.id))
  return <Card title="Reporting hierarchy" description="Reporting lines follow the immediate supervisor saved in each employee profile.">
    {!roots.length && <Empty title="No employees in the reporting hierarchy"/>}
    {!!leaders.length && <div className="employee-chart" role="region" aria-label="Organization chart" tabIndex={0}>
      {branch(leaders,'employee-chart-roots')}
    </div>}
    {!!unassigned.length && <section className="employee-chart-unassigned" aria-label="Employees without a reporting line">
      <h3>Employees without a reporting line</h3>
      {branch(unassigned,'employee-chart-grid')}
    </section>}
  </Card>
}

function EmployeeProfile({person,people,user,close,open,date,availability,initialTab='overview',pageTab,changePageTab}:{
  person:Employee;people:Employee[];user:Profile;close?:()=>void;open:(id:string)=>void;date:string;availability?:EmployeeAvailability
  initialTab?:ProfileWorkTab;pageTab?:ProfileWorkTab;changePageTab?:(tab:ProfileWorkTab)=>void
}) {
  const [dialogTab,setDialogTab]=useState<ProfileWorkTab>(initialTab)
  const tab=pageTab ?? dialogTab
  const [mode,setMode]=useState<'profile'|'details'|'name'>('profile')
  const supervisor=people.find(row=>row.id===person.supervisor_id)
  const reports=people.filter(row=>row.supervisor_id===person.id)
  const rename=useAction((name:string)=>account({action:'rename',id:person.id,full_name:name}),[directoryKey,'directory','profile'],()=>setMode('profile'))
  const save=useAction((data:Record<string,string>)=>rpc('save_employee_directory_details',{
    target:person.id,supervisor:data.supervisor || null,unit:data.division,position_name:data.position_title,
    classification:data.employment_classification,contact:data.office_contact,expected_updated_at:person.updated_at,
  }),[directoryKey],()=>setMode('profile'))
  const editable=can(user,'directory:edit')
  const content=mode==='name' && editable ? <form className="form-grid" onSubmit={event=>{event.preventDefault();rename.mutate(values(event.currentTarget).name)}}>
      <Field label="Full name" wide><input name="name" required maxLength={120} defaultValue={person.full_name}/></Field>
      <ErrorText issue={rename.error}/>
      <div className="dialog-actions wide"><Button onClick={()=>setMode('profile')}>Back</Button>
        <Button type="submit" variant="primary" disabled={rename.isPending}>Save name</Button></div>
    </form> : mode==='details' && editable ? <form className="form-grid" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
      {employeeFields.map(([key,label,max])=><Field key={key} label={label}><input name={key} defaultValue={person[key]} maxLength={max}/></Field>)}
      <Field label="Immediate supervisor" wide><select name="supervisor" aria-label="Immediate supervisor" defaultValue={person.supervisor_id ?? ''}>
        <option value="">No supervisor assigned</option>
        {people.filter(row=>row.id!==person.id).map(row=><option key={row.id} value={row.id}>{row.full_name}</option>)}
      </select></Field>
      <ErrorText issue={save.error}/>
      <div className="dialog-actions wide"><Button onClick={()=>setMode('profile')}>Back</Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>Save employee details</Button></div>
    </form> : <div className="stack">
      <div className="segmented employee-profile-tabs" role="group" aria-label="Employee profile views">
        {profileWorkTabs.map(([id,label])=><button key={id} type="button" aria-pressed={tab===id}
          onClick={()=> (changePageTab ?? setDialogTab)(id)}>{label}</button>)}
      </div>
      {tab==='overview' ? <>
      <div className="record-row"><Avatar name={person.full_name} large/><div><strong>{person.designation}</strong>{person.division && <small>{person.division}</small>}</div></div>
      {availability && <section className="stack" aria-label="Scheduled availability">
        <div className="actions"><h3>Availability for {day(date).toFormat('MMM d, yyyy')}</h3><AvailabilityBadge value={availability}/></div>
        {[...availability.leave,...availability.holidays].map(item=><Link key={item.id} className="text-link" to={availabilityEventHref(item,date)}>
          {item.event.managed_leave ? item.allDay ? 'Approved all-day leave' :
            'Approved leave: '+day(item.start).toFormat('h:mm a')+' to '+day(item.end ?? item.start).toFormat('h:mm a') : item.title}
        </Link>)}
        {availability.overtime && <p>Scheduled overtime {availabilityTime(availability.overtime.start_minute,date)} to {availabilityTime(availability.overtime.end_minute,date)}</p>}
      </section>}
      <dl className="employee-profile-fields">
        {employeeFields.filter(([key])=>person[key]).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{person[key]}</dd></div>)}
        <div><dt>Immediate supervisor</dt><dd>{supervisor ?
          <button type="button" className="text-link" onClick={()=>open(supervisor.id)}>{supervisor.full_name}</button> : 'Unassigned'}</dd></div>
      </dl>
      {reports.length>0 && <section aria-label="Direct reports"><h3>Direct reports</h3><ul className="simple-list">
        {reports.map(row=><li key={row.id}><button type="button" className="text-link" onClick={()=>open(row.id)}>{row.full_name}</button></li>)}
      </ul></section>}
      <div className="actions">
        {person.id!==user.id && <Button asChild><Link to={'/messages?person='+person.id}><MessageSquare size={15}/> Message</Link></Button>}
        <Button asChild><Link to={'/office-simulator?employee='+person.id}><Box size={15}/> View avatar</Link></Button>
        {editable && <><Button onClick={()=>setMode('details')}><Pencil size={15}/> Edit employee details</Button>
          <Button onClick={()=>setMode('name')}>Edit directory name</Button></>}
      </div>
      </> : tab==='schedule' ? <EmployeeSchedule employeeId={person.id} viewerId={user.id} date={date}/> :
        tab==='accomplishments' ? <EmployeeAccomplishments employeeId={person.id} viewer={user}/> :
        tab==='leave' ? <EmployeeLeaveHistory employeeId={person.id} viewer={user}/> :
        tab==='training' ? <EmployeeTraining employeeId={person.id} viewer={user}/> :
        tab==='history' ? <EmployeeActivityHistory employeeId={person.id} viewer={user}/> :
        <EmployeeWork employeeId={person.id} viewerId={user.id} tab={tab}/>}
    </div>
  return close ? <Dialog title={person.full_name} close={close}>{content}</Dialog> : <Card>{content}</Card>
}
