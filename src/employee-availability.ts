import { useQuery } from '@tanstack/react-query'
import { pages, useEvents, useExceptions } from './calendar-data'
import { day, db } from './data'
import { expandEvents, type Occurrence } from './recurrence'
import { scheduleHref } from './workspace-schedule'

type Overtime = {employee_id:string;start_minute:number;end_minute:number}

export const availabilityLabels = {
  leave:'On approved leave',
  partial_leave:'Partial-day leave',
  overtime:'Overtime scheduled',
  holiday:'Office holiday',
  weekend:'Weekend',
  available:'No leave scheduled',
} as const
export type AvailabilityStatus = keyof typeof availabilityLabels

export function useEmployeeAvailability(date:string) {
  const start=day(date).startOf('day')
  const from=start.toUTC().toISO()!, to=start.plus({days:1}).toUTC().toISO()!
  const events=useEvents(from,to,'availability')
  const exceptions=useExceptions(60_000)
  const overtime=useQuery({
    queryKey:['office_overtime',date],
    queryFn:()=>pages<Overtime>((first,last)=>db.from('office_overtime').select('employee_id,start_minute,end_minute')
      .eq('work_date',date).order('employee_id').range(first,last)),
    refetchInterval:60_000,
  })
  const items=expandEvents(events.data ?? [],exceptions.data ?? [],from,to)
  const holidays=items.filter(item=>item.event.category_id==='holiday')
  const leave=new Map<string,Occurrence[]>()
  for (const item of items) {
    if (!item.event.managed_leave || !item.event.owner_id) continue
    const group=leave.get(item.event.owner_id) ?? []
    group.push(item)
    leave.set(item.event.owner_id,group)
  }
  const shifts=new Map(overtime.data?.map(row=>[row.employee_id,row]))
  return {
    ready:events.isSuccess && exceptions.isSuccess && overtime.isSuccess,
    pending:events.isPending || exceptions.isPending || overtime.isPending,
    error:events.error || exceptions.error || overtime.error,
    forEmployee(id:string) {
      return employeeAvailability(leave.get(id) ?? [],holidays,shifts.get(id),start.weekday>=6)
    },
  }
}

export function employeeAvailability(leave:Occurrence[],holidays:Occurrence[],overtime:Overtime|undefined,weekend:boolean) {
  const status:AvailabilityStatus=leave.some(item=>item.allDay) ? 'leave' : leave.length ? 'partial_leave' :
    overtime ? 'overtime' : holidays.length ? 'holiday' : weekend ? 'weekend' : 'available'
  return {status,leave,holidays,overtime}
}

export type EmployeeAvailability = ReturnType<typeof employeeAvailability>

export function availabilityEventHref(item:Occurrence,date:string) {
  return scheduleHref(item)+'&from='+date+'&through='+date
}

export function availabilityTime(minute:number,date:string) {
  return day(date).plus({minutes:minute}).toFormat('h:mm a')
}
