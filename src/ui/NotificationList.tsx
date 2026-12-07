import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { pretty, type Alert } from '../data'
import { Busy, Empty } from './controls'

export function NotificationList({items,loading,onOpen}:{
  items:Alert[] | undefined
  loading:boolean
  onOpen?:()=>void
}) {
  if (loading) return <Busy/>
  if (!items) return null
  if (!items.length) return <Empty title="No notifications"/>

  return <ul className="notification-list">{items.map(item=><li key={item.id}>
    <Link to={item.href} className="notification-row" data-unread={!item.read_at} onClick={onOpen}>
      <span className="notification-icon" aria-hidden="true"><Bell size={16}/></span>
      <span className="notification-copy">
        <strong>{item.title}</strong>
        <time dateTime={item.created_at}>{pretty(item.created_at)}</time>
      </span>
      {!item.read_at && <span className="notification-unread" role="img" aria-label="Unread"/>}
    </Link>
  </li>)}</ul>
}
