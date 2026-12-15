import { useQuery } from '@tanstack/react-query'
import { can,db,rpc,unwrap,useAction,type Engagement,type Profile } from './data'
import type { Category, EventRow, ExceptionRow } from './recurrence'

export const useCategories = () => useQuery({
  queryKey:['event_categories'],
  queryFn:() => unwrap<Category[]>(db.from('event_categories').select('*').order('sort_order')),
})

export const calendarMutationKeys = ['calendar_events','public_calendar_events','event_exceptions','event_attendees','event_rsvps','event_history','event_announcements','notifications','reports']

export const canEditCalendarEvent = (user:Profile,event:EventRow) => !event.managed_leave &&
  (event.owner_id===user.id || event.visibility==='office' && can(user,'calendar:manage'))

export const useCalendarWorkspaces = () => useQuery({
  queryKey:['audit_engagements'],
  queryFn:() => unwrap<Engagement[]>(db.from('audit_engagements').select('*').order('title')),
})

export const useRemoveCalendarEvent = (done:()=>void) =>
  useAction((id:string)=>rpc('remove_event',{target:id}),calendarMutationKeys,done)

export async function pages<T>(fetchPage:(start:number,end:number) => PromiseLike<{data:unknown;error:{message:string}|null}>) {
  const result:T[] = []
  for (let start=0; ; start+=500) {
    const rows = await unwrap(fetchPage(start,start+499)) as T[]
    result.push(...rows)
    if (rows.length<500) return result
  }
}

export const useCalendarEventList = () => useQuery({
  queryKey:['calendar_events','list'],
  queryFn:() => pages<EventRow>((a,b) => db.from('calendar_events').select('*')
    .order('updated_at',{ascending:false}).order('id').range(a,b)),
})

export const readEvents = (start:string,end:string,officeHolidays: boolean | 'availability' = false,engagementId?:string) =>
  pages<EventRow>((a,b) => {
    const query = db.from('calendar_events').select('*')
      .or('rrule.not.is.null,and(starts_at.lt.'+end+',or(starts_at.gte.'+start+',ends_at.gt.'+start+'))')
    if (officeHolidays==='availability') query.eq('visibility','office').or('managed_leave.eq.true,category_id.eq.holiday')
    else if (officeHolidays) query.eq('category_id','holiday').eq('visibility','office')
    if (engagementId) query.eq('engagement_id',engagementId)
    return query.order('id').range(a,b)
  })

export const useEvents = (start:string,end:string,officeHolidays: boolean | 'availability' = false) => useQuery({
  queryKey:['calendar_events',start,end,officeHolidays],
  queryFn:() => readEvents(start,end,officeHolidays),
  refetchInterval:officeHolidays ? 60_000 : false,
})

export const readExceptions = (engagementId?:string) => pages<ExceptionRow>((a,b) => {
  const query=db.from('event_exceptions').select(engagementId ? '*,calendar_events!inner(engagement_id)' : '*')
  if (engagementId) query.eq('calendar_events.engagement_id',engagementId)
  return query.order('event_id').order('occurrence_at').range(a,b)
})

export const useExceptions = (refreshInterval: number | false = false) => useQuery({
  queryKey:['event_exceptions'],
  refetchInterval:refreshInterval,
  queryFn:()=>readExceptions(),
})

