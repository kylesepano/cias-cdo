import { useQuery } from '@tanstack/react-query'
import { db, rpc, useAction } from './data'

export function useMarkNotificationRead() {
  return useAction((id: string) => rpc('mark_notification_read', { target: id }), ['notifications'])
}

export function useUnreadNotificationCount() {
  return useQuery({queryKey:['notifications','unread-count'],queryFn:async()=>{
    const {count,error}=await db.from('notifications').select('id',{count:'exact',head:true}).is('read_at',null)
    if (error) throw new Error(error.message)
    return count ?? 0
  }})
}
