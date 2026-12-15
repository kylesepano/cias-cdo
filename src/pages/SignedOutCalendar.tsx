import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { configured, db, ZONE } from '../data'
import { expandEvents, type EventRow, type ExceptionRow } from '../recurrence'
import { CalendarBoard, initialCalendarRange } from '../ui/CalendarBoard'
import { ErrorText } from '../ui/controls'

type PublicEvent = Pick<EventRow,'id'|'title'|'category_id'|'starts_at'|'ends_at'|'all_day'|'rrule'> & {
  color:string; exceptions:ExceptionRow[]
}

export default function SignedOutCalendar() {
  const [[start,end],setRange]=useState(initialCalendarRange)
  const {data,error}=useQuery({queryKey:['public_calendar_events',start,end],enabled:configured,
    queryFn:()=>pages<PublicEvent>((first,last)=>db.rpc('public_calendar_events',{
      period_start:start,period_end:end,
    }).order('id').range(first,last))})
  const events=data ?? []
  const items=expandEvents(events.map(({color,exceptions,...event})=>({
    ...event,description:'',location:'',meeting_url:null,timezone:ZONE,visibility:'office',
    engagement_id:null,owner_id:null,managed_leave:false,
  })),events.flatMap(event=>event.exceptions),start,end)
  const colors=new Map(events.map(event=>[event.id,event.color]))
  return <CalendarBoard initialView="dayGridMonth" items={items} onRangeChange={setRange}
    colorFor={item=>colors.get(item.event.id)}>
    <ErrorText issue={error && new Error('The public calendar is temporarily unavailable.')}/>
  </CalendarBoard>
}
