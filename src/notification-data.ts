import { rpc, useAction } from './data'

export function useMarkNotificationRead() {
  return useAction((id: string) => rpc('mark_notification_read', { target: id }), ['notifications'])
}
