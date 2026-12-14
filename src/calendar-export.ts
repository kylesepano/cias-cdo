import { DateTime } from 'luxon'
import type { Occurrence } from './recurrence'

const escapeText = (text: string) => text.replace(/[\\;,]/g, character => '\\' + character).replace(/\r\n|[\r\n]/g, '\\n')
const utc = (value: string) => DateTime.fromISO(value, { zone: 'utc' }).toFormat("yyyyMMdd'T'HHmmss'Z'")
const officeDate = (value: string) => DateTime.fromISO(value, { zone: 'Asia/Manila' }).toFormat('yyyyMMdd')
const encoder = new TextEncoder()

function fold(line: string) {
  let result = '', bytes = 0
  for (const character of line) {
    const width = encoder.encode(character).length
    if (bytes + width > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += character
    bytes += width
  }
  return result
}

export function calendarIcs(items: Occurrence[], timestamp = new Date().toISOString()) {
  const stamp = utc(timestamp)
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CIAS Office Workspace//Calendar//EN']
  for (const item of items) {
    const date = item.allDay ? officeDate : utc
    const property = item.allDay ? ';VALUE=DATE:' : ':'
    lines.push('BEGIN:VEVENT', 'UID:' + escapeText(item.id) + '@cias-workspace',
      'DTSTAMP:' + stamp, 'DTSTART' + property + date(item.start))
    if (item.end) lines.push('DTEND' + property + date(item.end))
    lines.push('SUMMARY:' + escapeText(item.title))
    if (item.event.location) lines.push('LOCATION:' + escapeText(item.event.location))
    lines.push('END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

export function downloadCalendar(items: Occurrence[]) {
  const url = URL.createObjectURL(new Blob([calendarIcs(items)], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'cias-calendar.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
