import { useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { day, rpc } from '../data'
import { Busy, Card, Empty, ErrorText } from './controls'

type AccountActivity = { activity_id: number; description: string; occurred_at: string }
export const personalAccountActivityKey = 'personal-account-activity'

export function PersonalAccountActivity({userId}:{userId:string}) {
  const activity=useQuery({
    queryKey:[personalAccountActivityKey,userId],
    queryFn:()=>rpc<AccountActivity[]>('list_personal_account_activity'),
  })

  return <Card title="Recent account activity" icon={History} description="Up to 20 recorded changes to your account. Times are shown in Philippine time.">
    <ErrorText issue={activity.error}/>
    {activity.isPending && <Busy/>}
    {activity.isSuccess && (activity.data.length ? <ul className="simple-list">
      {activity.data.map(entry=><li key={entry.activity_id}>
        <div><strong>{entry.description}</strong>
          <small><time dateTime={entry.occurred_at}>{day(entry.occurred_at).toFormat('MMM d, yyyy, h:mm a')} PHT</time></small>
        </div>
      </li>)}
    </ul> : <Empty title="No recent account activity"/>)}
  </Card>
}
