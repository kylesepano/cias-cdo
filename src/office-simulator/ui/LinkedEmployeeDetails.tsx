import { Link } from 'react-router-dom'
import { availabilityLabels,useEmployeeAvailability } from '../../employee-availability'
import { day,pretty,type Person } from '../../data'
import { scheduleHref,useEmployeeSchedule } from '../../workspace-schedule'

export default function LinkedEmployeeDetails({employeeId,viewerId,date,person,loading}:{
  employeeId:string;viewerId:string;date:string;person?:Person;loading:boolean
}) {
  if (loading) return <p className="linked-employee-details" role="status">Loading employee information…</p>
  if (!person) return <p className="linked-employee-details">Linked employee unavailable.</p>
  return <EmployeeDetails person={person} viewerId={viewerId} date={date} key={employeeId}/>
}

function EmployeeDetails({person,viewerId,date}:{person:Person;viewerId:string;date:string}) {
  const availability=useEmployeeAvailability(date)
  const through=day(date).plus({days:6}).toISODate()!
  const schedule=useEmployeeSchedule(person.id,viewerId,{first:date,last:through},true)
  const profile='/employees?'+new URLSearchParams({employee:person.id,date})
  return <section className="linked-employee-details" aria-label="CIAS employee information">
    <div><h4>{person.full_name}</h4>{person.designation && <p>{person.designation}</p>}</div>
    <div>
      <p>Scheduled availability · {pretty(date)} PHT</p>
      <strong>{availability.ready ? availabilityLabels[availability.forEmployee(person.id).status] :
        availability.error ? 'Availability unavailable' : 'Loading availability…'}</strong>
    </div>
    <div className="linked-employee-actions">
      <Link className="secondary-button" to={profile}>View employee profile</Link>
      <Link className="secondary-button" to={profile+'&tab=schedule'}>View employee schedule</Link>
      {person.id!==viewerId && <Link className="secondary-button" to={'/messages?person='+person.id}>Message</Link>}
    </div>
    <section aria-label="Upcoming work" className="linked-employee-upcoming">
      <h4>Upcoming work</h4>
      <p>{pretty(date)} to {pretty(through)} · PHT</p>
      {schedule.pending ? <p role="status">Loading schedule…</p> : schedule.error ? <p role="status">Schedule unavailable.</p> :
        schedule.items.length ? <ul>{schedule.items.slice(0,4).map(item=>{
          const href=scheduleHref(item)
          const local=day(item.start)
          const occurrenceDate=local.toISODate()
          return <li key={item.id}>
            <Link to={href.startsWith('/?event=') ? href+'&from='+occurrenceDate+'&through='+occurrenceDate : href}>{item.title}</Link>
            <p>{pretty(item.start)} · {item.event.category_id==='task-deadline' ? 'Task deadline' : item.allDay ? 'All day' : local.toFormat('h:mm a')}</p>
          </li>
        })}</ul> : <p>No visible events or open task deadlines.</p>}
    </section>
  </section>
}
