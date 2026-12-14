import { useState, type FormEvent } from 'react'
import { calendarDateFilter, type CalendarDateFilter } from '../calendar-range'
import { Button } from './controls'

export function CalendarDateRangeFilter({range,apply,clear}:{
  range:CalendarDateFilter|null; apply:(range:CalendarDateFilter)=>void; clear:()=>void
}) {
  const [first,setFirst] = useState(range?.first ?? '')
  const [last,setLast] = useState(range?.last ?? '')
  const [invalid,setInvalid] = useState(false)
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const dates = calendarDateFilter(first,last)
    if (!dates) {setInvalid(true);return}
    apply(dates)
  }
  return <form className="calendar-range-filter" aria-label="Calendar date range" onSubmit={submit}>
    <label>From <input type="date" required value={first} onChange={event=>{setFirst(event.target.value);setInvalid(false)}}/></label>
    <label>Through <input type="date" required value={last} onChange={event=>{setLast(event.target.value);setInvalid(false)}}/></label>
    <Button type="submit" size="small">Apply date range</Button>
    {range && <Button size="small" onClick={clear}>Clear date range</Button>}
    {invalid && <p role="alert" className="error">Choose an end date on or after the start, within 366 days.</p>}
  </form>
}
