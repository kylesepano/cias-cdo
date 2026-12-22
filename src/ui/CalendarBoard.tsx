import FullCalendar from '@fullcalendar/react'
import interaction from '@fullcalendar/interaction'
import dayGrid from '@fullcalendar/daygrid'
import timeGrid from '@fullcalendar/timegrid'
import list from '@fullcalendar/list'
import luxon from '@fullcalendar/luxon3'
import { ChevronLeft, ChevronRight, Clock3, Download } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { day, now, useMedia, ZONE } from '../data'
import { calendarDateWindow, type CalendarDateFilter } from '../calendar-range'
import type { Occurrence } from '../recurrence'
import { Button, Card } from './controls'

const views = [['dayGridMonth','Month'],['timeGridWeek','Week'],['timeGridDay','Day'],['listMonth','List']]
const plugins = [dayGrid,timeGrid,list,luxon,interaction]
export type CalendarRange = [string,string]

export function initialCalendarRange(): CalendarRange {
  const today = now()
  return [today.startOf('month').minus({days:7}).toUTC().toISO()!,today.endOf('month').plus({days:7}).toUTC().toISO()!]
}

function eventsOnDate(items:Occurrence[],date:string) {
  const start=day(date).startOf('day')
  const from=start.toMillis(),to=start.plus({days:1}).toMillis()
  return items.filter(item=>{
    const time=Date.parse(item.start)
    return time<to && (item.end ? Date.parse(item.end)>from : time>=from)
  })
}

function eventTime(item:Occurrence,date:string) {
  if (item.allDay) return 'All day'
  const start=day(item.start),end=item.end ? day(item.end) : null
  if (start.toISODate()!==date) {
    return end?.toISODate()===date ? 'Until '+end.toFormat('h:mm a') : 'Continues'
  }
  const time=start.toFormat('h:mm a')
  return end?.toISODate()===date ? time+' – '+end.toFormat('h:mm a') : time
}

export function CalendarBoard({items,onRangeChange,onSelect,colorFor,initialView,filters,children,legend,onExport,canMove,onMove,dateFilter}:{
  items:Occurrence[]
  onRangeChange?:(range:CalendarRange)=>void
  onSelect?:(item:Occurrence)=>void
  colorFor?:(item:Occurrence)=>string|undefined
  initialView?:string
  filters?:ReactNode
  children?:ReactNode
  legend?:ReactNode
  canMove?:(item:Occurrence)=>boolean
  onMove?:(item:Occurrence,start:string,end:string|null)=>void
  onExport?:(items:Occurrence[])=>void
  dateFilter?:CalendarDateFilter|null
}) {
  const calendar = useRef<FullCalendar>(null)
  const calendarGrid = useRef<HTMLDivElement>(null)
  const mobile = useMedia('(max-width: 650px)')
  const wide = useMedia('(min-width: 900px)')
  const desktopFit = useMedia('(min-width: 900px) and (min-height: 600px)') && !!legend
  const [heading,setHeading] = useState(now().toFormat('MMMM yyyy'))
  const [view,setView] = useState(initialView ?? 'dayGridMonth')
  const [showRecurring,setShowRecurring] = useState(true)
  const [jumpDate,setJumpDate] = useState(now().toISODate()!)
  const [month,setMonth] = useState({start:now().startOf('month').toISODate()!,picked:null as string|null})
  const visibleItems = showRecurring ? items : items.filter(item => !item.event.rrule)
  const compactMonth=mobile && view==='dayGridMonth'
  const week=view==='timeGridWeek' || view==='listWeek'
  const today=now().toISODate()!
  const selectedDate=month.picked ?? (today.startsWith(month.start.slice(0,7)) ? today : month.start)
  const agendaItems=compactMonth && (!dateFilter || selectedDate>=dateFilter.first && selectedDate<=dateFilter.last) ? eventsOnDate(visibleItems,selectedDate) : []
  const filterStart=dateFilter?.first
  const filterEnd=dateFilter?.last
  const bounds=dateFilter ? calendarDateWindow(dateFilter) : null
  const color=(item:Occurrence)=>colorFor?.(item) || '#087d74'

  useEffect(()=>{
    const grid=calendarGrid.current
    if (!desktopFit || !grid) return
    let frame=0
    const observer=new ResizeObserver(()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>calendar.current?.getApi().updateSize())
    })
    observer.observe(grid)
    return ()=>{observer.disconnect();cancelAnimationFrame(frame)}
  },[desktopFit])

  useEffect(()=>{
    if (!week) return
    const next=mobile ? 'listWeek' : 'timeGridWeek'
    if (view!==next) calendar.current?.getApi().changeView(next)
  },[mobile,view,week])

  useEffect(()=>{
    if (!filterStart || !filterEnd) return
    calendar.current?.getApi().gotoDate(filterStart)
    setJumpDate(filterStart)
    setMonth({start:day(filterStart).startOf('month').toISODate()!,picked:filterStart})
  },[filterStart,filterEnd])

  return <Card className={'calendar-card'+(compactMonth ? ' calendar-compact' : '')}>
    <div className="calendar-toolbar">
      <h2 aria-live="polite">{heading}</h2>
      <div className="actions calendar-navigation">
        <Button size="icon" aria-label="Previous period" onClick={() => calendar.current?.getApi().prev()}><ChevronLeft size={18}/></Button>
        <Button size="icon" aria-label="Next period" onClick={() => calendar.current?.getApi().next()}><ChevronRight size={18}/></Button>
        <Button size="small" onClick={() => {
          setMonth(current=>({...current,picked:null}))
          calendar.current?.getApi().today()
        }}>Today</Button>
      </div>
      <div className="segmented" role="group" aria-label="Calendar view">{views.map(([id,label]) => <button key={id} type="button"
        aria-pressed={view===id || id==='timeGridWeek' && week}
        onClick={() => calendar.current?.getApi().changeView(mobile && id==='timeGridWeek' ? 'listWeek' : id)}>{label}</button>)}</div>
    </div>
    <div className="calendar-filters">
      {filters}
      <form className="calendar-date-jump" onSubmit={event=>{
        event.preventDefault()
        const target=day(jumpDate)
        if (!target.isValid) return
        setMonth({start:target.startOf('month').toISODate()!,picked:jumpDate})
        calendar.current?.getApi().gotoDate(jumpDate)
      }}>
        <input type="date" required aria-label="Jump to calendar date" value={jumpDate} onChange={event=>setJumpDate(event.target.value)}/>
        <Button size="small" type="submit">Go to date</Button>
      </form>
      <span className="muted"><Clock3 size={14}/> Philippine time</span>
      <label className="check calendar-recurring">
        <input type="checkbox" checked={showRecurring} onChange={event => setShowRecurring(event.target.checked)}/>
        Show recurring events
      </label>
      {onExport && <Button size="small" disabled={!visibleItems.length} onClick={()=>onExport(visibleItems)}>
        <Download size={15}/> Export ICS
      </Button>}
    </div>
    {children}
    {legend && !wide && <details className="calendar-legend-disclosure"><summary>Legend</summary>{legend}</details>}
    <div className={'calendar-board-body'+(legend && wide ? ' calendar-board-with-legend' : '')}>
    <div className="calendar-grid" ref={calendarGrid}>
    <FullCalendar ref={calendar} plugins={plugins} initialDate={filterStart} initialView={view} timeZone={ZONE}
      headerToolbar={false} height={desktopFit ? '100%' : 'auto'} expandRows={desktopFit}
      fixedWeekCount={!legend} dayMaxEvents={desktopFit} firstDay={1} scrollTime="07:00:00"
      noEventsContent="No events in this period." eventTimeFormat={{hour:'numeric',minute:'2-digit',meridiem:'short'}}
      navLinks={compactMonth}
      navLinkDayClick={date=>{
        const picked=day(date.toISOString()).toISODate()!
        setMonth(current=>({...current,picked}))
      }}
      dayHeaderFormat={compactMonth ? {weekday:'narrow'} : undefined}
      // Both layouts must remain React content. Falling back to undefined/plain
      // text leaves the previous React portal beside FullCalendar's native text.
      dayCellContent={({date,dayNumberText})=>{
        if (!compactMonth) return <span>{dayNumberText}</span>
        const dateTime=day(date.toISOString())
        const iso=dateTime.toISODate()!
        const entries=!dateFilter || iso>=dateFilter.first && iso<=dateFilter.last ? eventsOnDate(visibleItems,iso) : []
        const indicatorCount=entries.length>3 ? 2 : entries.length
        return <span className="calendar-date-content">
          <span className="sr-only">{dateTime.toFormat('MMMM d, yyyy')}, {entries.length} {entries.length===1 ? 'event' : 'events'}</span>
          <span aria-hidden="true" className={'calendar-date-number'+(iso===selectedDate ? ' selected' : '')}>{dateTime.day}</span>
          <span aria-hidden="true" className="calendar-date-indicators">
            {entries.slice(0,indicatorCount).map(item=><i key={item.id} style={{backgroundColor:color(item)}}/>)}
            {entries.length>indicatorCount && <span>+{entries.length-indicatorCount}</span>}
          </span>
        </span>
      }}
      datesSet={range => {
        onRangeChange?.([range.start.toISOString(),range.end.toISOString()])
        setHeading(range.view.title)
        setView(range.view.type)
        if (range.view.type==='dayGridMonth') {
          const start=day(range.view.currentStart.toISOString()).toISODate()!
          setMonth(current=>current.start===start ? current : {start,picked:null})
        }
      }}
      events={compactMonth ? [] : visibleItems.map(item => {
        const start=bounds && Date.parse(item.start)<Date.parse(bounds[0]) ? bounds[0] : item.start
        const end=bounds && item.end && Date.parse(item.end)>Date.parse(bounds[1]) ? bounds[1] : item.end
        return {id:item.id,title:item.title,start:item.allDay ? day(start).toISODate()! : start,
          end:item.allDay && end ? day(end).toISODate()! : end || undefined,allDay:item.allDay,interactive:!!onSelect,
          color:color(item),startEditable:start===item.start && end===item.end && (canMove?.(item) ?? false),durationEditable:false}
      })}
      eventDidMount={({el,view:calendarView})=>{
        if (!onSelect) return
        const control=calendarView.type.startsWith('list') ? el.querySelector('.fc-list-event-title a') : el
        control?.setAttribute('role','button')
      }}
      eventDrop={info => {
        const item=visibleItems.find(occurrence=>occurrence.id===info.event.id)
        const start=info.event.start?.toISOString()
        const end=info.event.end?.toISOString() ?? null
        const allDay=info.event.allDay
        info.revert()
        if (item && start && allDay===item.allDay && canMove?.(item)) onMove?.(item,start,end)
      }}
      eventClick={info => {
        const item = visibleItems.find(occurrence => occurrence.id===info.event.id)
        if (item) onSelect?.(item)
      }}
    />
    </div>
    {legend && wide && <aside className="calendar-legend-panel" aria-label="Calendar legend" tabIndex={0}>
      <h3>Legend</h3>{legend}
    </aside>}
    </div>
    {compactMonth && <section className="calendar-day-agenda" aria-label="Selected day agenda">
      <h3 aria-live="polite">{day(selectedDate).toFormat('EEEE, MMMM d')}</h3>
      {agendaItems.length ? <ul>
        {agendaItems.map(item=>{
          const content=<><span aria-hidden="true" style={{backgroundColor:color(item)}}/>
            <span><strong>{item.title}</strong><small>{eventTime(item,selectedDate)}</small></span></>
          return <li key={item.id}>{onSelect ?
            <button type="button" className="calendar-agenda-event" onClick={()=>onSelect(item)}>{content}</button> :
            <div className="calendar-agenda-event">{content}</div>}</li>
        })}
      </ul> : <p className="muted">No events on this date.</p>}
    </section>}
  </Card>
}
