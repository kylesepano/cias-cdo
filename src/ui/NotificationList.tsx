import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { pretty, type Alert } from '../data'
import { useMarkNotificationRead } from '../notification-data'
import { Busy, Empty, ErrorText } from './controls'

export function NotificationList({items,loading,onOpen}:{
  items:Alert[] | undefined
  loading:boolean
  onOpen?:()=>void
}) {
  const markRead = useMarkNotificationRead()
  if (loading) return <Busy/>
  if (!items) return null
  if (!items.length) return <Empty title="No notifications"/>

  return <><ErrorText issue={markRead.error}/><ul className="notification-list">{items.map(item=><li key={item.id}>
    <Link to={item.href} className="notification-row" data-unread={!item.read_at} onClick={()=>{
      if (!item.read_at) markRead.mutate(item.id)
      onOpen?.()
    }}>
      <span className="notification-icon" aria-hidden="true"><Bell size={16}/></span>
      <span className="notification-copy">
        <strong>{item.title}</strong>
        <time dateTime={item.created_at}>{pretty(item.created_at)}</time>
      </span>
      {!item.read_at && <span className="notification-unread" role="img" aria-label="Unread"/>}
    </Link>
  </li>)}</ul></>
}
