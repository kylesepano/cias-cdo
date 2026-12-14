import { availabilityLabels } from '../../employee-availability'
import { Dialog } from '../../ui/controls'
import { activities } from '../sim/engine.js'
import { Activity } from './People.jsx'

export function StatusLegend({ close }) {
  return <Dialog title="Employee status legend" close={close}>
    <div className="office-status-legend">
      <section aria-label="Simulated activity">
        <h3>Simulated activity</h3>
        <p>These badges describe what avatars are doing in the simulation. They do not verify physical attendance.</p>
        <ul>{Object.keys(activities).map(activity => <li key={activity}><Activity activity={activity} /></li>)}</ul>
      </section>
      <section aria-label="Scheduled availability">
        <h3>Scheduled availability</h3>
        <p>Linked employee profiles use approved leave, office holidays, overtime and weekends for the selected date in Philippine time.</p>
        <ul>{Object.values(availabilityLabels).map(label => <li key={label}>{label}</li>)}</ul>
      </section>
    </div>
  </Dialog>
}
