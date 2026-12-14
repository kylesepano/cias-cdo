import { useQuery } from '@tanstack/react-query'
import { day, db, unwrap, type Profile } from './data'

export interface LeaveType {
  id:string; name:string; active:boolean; daily_charge_minutes:number; allow_hourly:boolean
  eligible_classifications:string[]; policy_version:number
}
export interface LeaveBalance { employee_id: string; type_id: string; available_minutes: number }
export interface LeaveRequest {
  id: string; requester_id: string; starts_on: string; ends_on: string; reason: string
  status: string; type_id: string | null; credit_minutes: number | null; start_minute: number | null
  cancellation_requested_at: string | null
}
export const canReviewLeaveCancellation = (user: Profile) => user.system_role === 'admin' && user.admin_slot === 1
export const leaveKeys = ['leave_requests', 'leave_balances', 'leave_credit_ledger', 'leave_types', 'calendar_events', 'notifications', 'office-simulator-leave']
export const usePendingLeave = (userId: string, canReview: boolean) => useQuery({
  queryKey: ['leave_requests', 'pending-count', userId], enabled: canReview, refetchInterval: 30_000,
  queryFn: async () => {
    const { count, error } = await db.from('leave_requests').select('id', { count: 'exact', head: true })
      .eq('status', 'pending').neq('requester_id', userId)
    if (error) throw new Error(error.message)
    return count ?? 0
  },
})
export const usePendingLeaveCancellations = (user: Profile) => useQuery({
  queryKey: ['leave_requests', 'cancellation-count', user.id], enabled: canReviewLeaveCancellation(user), refetchInterval: 30_000,
  queryFn: async () => {
    const { count, error } = await db.from('leave_requests').select('id', { count: 'exact', head: true })
      .not('cancellation_requested_at', 'is', null)
    if (error) throw new Error(error.message)
    return count ?? 0
  },
})
export const useLeaveTypes = (enabled = true) => useQuery({
  queryKey: ['leave_types'], enabled,
  queryFn: () => unwrap<LeaveType[]>(db.from('leave_types').select('*').order('name')),
})
export const useLeaveBalances = (employeeId: string) => useQuery({
  queryKey: ['leave_balances', employeeId], enabled: !!employeeId,
  queryFn: () => unwrap<LeaveBalance[]>(db.from('leave_balances').select('*').eq('employee_id', employeeId)),
})
export const leaveDayMinutes = 480
const quantity = (number: number) => new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 }).format(number)
export const hoursLabel = (minutes: number) => quantity(minutes / 60) + (minutes === 60 ? ' hour' : ' hours')
export const daysLabel = (minutes: number) => quantity(minutes / leaveDayMinutes) + (minutes === leaveDayMinutes ? ' day' : ' days')
export const timeInput = (minutes: number) => [
  Math.floor(minutes / 60), minutes % 60,
].map(value => String(value).padStart(2, '0')).join(':')
export const timeLabel = (minutes: number) => {
  const hour = Math.floor(minutes / 60) % 24
  return (hour % 12 || 12) + ':' + String(minutes % 60).padStart(2, '0') + (hour < 12 ? ' AM' : ' PM')
}
export function weekdayMinutes(first: string, last: string, dailyMinutes = leaveDayMinutes) {
  const start = day(first), end = day(last)
  if (!start.isValid || !end.isValid || end < start || end.diff(start, 'days').days > 365) return 0
  let minutes = 0
  for (let date = start; date <= end; date = date.plus({ days: 1 })) {
    if (date.weekday <= 5) minutes += dailyMinutes
  }
  return minutes
}
