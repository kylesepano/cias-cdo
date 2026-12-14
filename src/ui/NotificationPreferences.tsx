import { useQuery } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { db, rpc, unwrap, useAction } from '../data'
import { Busy, Card, ErrorText } from './controls'

const preferences = [
  { key: 'messages', label: 'Messages and mentions', detail: 'New messages and direct mentions in conversations you follow.' },
  { key: 'task_updates', label: 'Task updates', detail: 'New assignments and review results for your work.' },
  { key: 'task_reminders', label: 'Task deadline reminders', detail: 'A reminder before or on a task deadline, and another when it becomes overdue.' },
  { key: 'calendar', label: 'Optional calendar events', detail: 'Invitations, reminders, and organizer updates for optional events.' },
  { key: 'announcements', label: 'General announcements', detail: 'Office notices that are neither urgent nor require acknowledgment.' },
  { key: 'leave_updates', label: 'My leave decisions', detail: 'Decisions on your leave and cancellation requests.' },
] as const

type Preference = typeof preferences[number]['key']

export function NotificationPreferences({ userId }: { userId: string }) {
  const settings = useQuery({
    queryKey: ['notification-opt-outs', userId],
    queryFn: () => unwrap<{ category: Preference }[]>(db.from('notification_opt_outs').select('category').eq('user_id', userId)),
  })
  const save = useAction((preference: { category: Preference; enabled: boolean }) =>
    rpc('set_notification_preference', preference), ['notification-opt-outs'])

  return <Card title="Notification preferences" icon={Bell}
    description="Choose which optional alerts appear in your inbox. These preferences apply to new alerts on all your devices.">
    {settings.isPending && <Busy/>}
    {settings.data && <ul className="notification-preferences" aria-label="Optional alerts">
      {preferences.map(({key, label, detail}) => <li key={key}>
        <label className="check">
          <input type="checkbox" checked={save.isPending && save.variables.category === key
              ? save.variables.enabled
              : !settings.data.some(row => row.category === key)}
            aria-describedby={'notification-preference-' + key} disabled={save.isPending || settings.isError}
            onChange={event => save.mutate({category: key, enabled: event.currentTarget.checked})}/>
          <strong>{label}</strong>
        </label>
        <p className="muted" id={'notification-preference-' + key}>{detail}</p>
      </li>)}
    </ul>}
    <p className="muted">Required event alerts, urgent or acknowledgment-required notices, approval requests, and security notices stay on. Conversation mute still applies.</p>
    <ErrorText issue={settings.error || save.error}/>
    {save.isSuccess && <p className="muted" role="status">Notification preference saved.</p>}
  </Card>
}
