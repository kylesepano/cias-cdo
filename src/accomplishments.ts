import { z } from 'zod'
import { day,now,statusNames,type Profile } from './data'
import { expandEvents,type EventRow,type ExceptionRow } from './recurrence'

export type ReportPeriod = {from_date:string;to_date:string}
export type ApprovedTask = {task_title:string;engagement_code:string|null;approved_on:string;approval_note:string|null;completed_on:string}
export type ReportRow = {kind:string;reference:string;record_date:string;status:string}
export type Annex = 'A'|'B'

const short=z.string().max(160)
const narrative=z.string().max(6000)
const dateInput=z.union([z.literal(''),z.iso.date()])
const task=z.object({task:narrative,target:short,actual:short,remarks:narrative})
const activity=z.object({date:dateInput,activity:narrative})
export const draftSchema=z.object({
  employee:short,position:short,division:short,preparedOn:dateInput,reviewer:short,reviewerPosition:short,
  completed:short,ongoing:short,summary:narrative,issues:narrative,plans:narrative,
  tasks:z.array(task).max(150),activities:z.array(activity).max(365),
})
export type AccomplishmentDraft = z.infer<typeof draftSchema>
export type SavedAccomplishment = {period_start:string;period_end:string;revision:number;updated_at:string;content:unknown;
  status:'draft'|'submitted'|'under_review'|'returned'|'approved';submitted_at:string|null;reviewer_id:string|null;review_started_at:string|null;
  revision_note:string|null;returned_at:string|null;approved_at:string|null}
export const reportStatusNames:Record<SavedAccomplishment['status'],string>={
  draft:'Draft',submitted:'Submitted',under_review:'Under review',returned:'Returned for revision',approved:'Approved',
}
export const emptyTask=():AccomplishmentDraft['tasks'][number]=>({task:'',target:'',actual:'',remarks:''})
export const emptyActivity=():AccomplishmentDraft['activities'][number]=>({date:'',activity:''})

export function detailedActivityRows(period:ReportPeriod, draft:AccomplishmentDraft['activities'],
  records:ReportRow[], holidays:EventRow[], exceptions:ExceptionRow[]) {
  const from=day(period.from_date)
  const through=day(period.to_date)
  const end=through.plus({days:1})
  const closed=new Set<string>()
  // Calendar recurrence expansion accepts windows of at most 95 days.
  for (let start=from; start<end;) {
    const next=start.plus({days:90})
    const stop=next<end ? next : end
    for (const holiday of expandEvents(holidays,exceptions,start.toUTC().toISO()!,stop.toUTC().toISO()!)) {
      const first=day(holiday.start).startOf('day')
      const last=holiday.end ? day(holiday.end).minus({milliseconds:1}).startOf('day') : first
      for (let date=first<start ? start : first; date<=last && date<stop; date=date.plus({days:1})) {
        closed.add(date.toISODate()!)
      }
    }
    start=stop
  }

  const byDate=new Map<string,string[]>()
  for (let date=from; date<=through; date=date.plus({days:1})) {
    const iso=date.toISODate()!
    if (date.weekday<=5 && !closed.has(iso)) byDate.set(iso,[])
  }
  const add=(date:string, activity:string)=>{
    const lines=byDate.get(date) ?? []
    if (activity.trim()) lines.push(activity)
    byDate.set(date,lines)
  }
  const assignments=new Set<string>()
  for (const row of records) {
    const status=statusNames[row.status] || row.status
    add(row.record_date,`${row.kind}: ${row.reference} (${status})`)
    if (row.kind==='Assignment') assignments.add(row.record_date+'\0'+row.reference)
  }
  for (const {date,activity} of draft) {
    if ((date || activity.trim()) && !assignments.has(date+'\0'+activity)) add(date,activity)
  }
  return [...byDate].sort(([a],[b])=>a && b ? a.localeCompare(b) : Number(!a)-Number(!b))
    .map(([date,lines])=>({date,activity:lines.join('\n')}))
}

export function startingDraft(user: Profile, approved: ApprovedTask[]): AccomplishmentDraft {
  const tasks=approved.slice(0,150).map(row=>({...emptyTask(),task:row.task_title,actual:'1',remarks:'Completed'}))
  const activities=approved.slice().reverse().slice(0,365).map(row=>({date:row.completed_on,activity:row.task_title}))
  return {
    employee:user.full_name,position:user.designation,division:'',preparedOn:now().toISODate()!,
    reviewer:'',reviewerPosition:'',completed:String(tasks.length),ongoing:'',summary:'',issues:'',plans:'',
    tasks,activities,
  }
}

export function periodLabel(period:ReportPeriod) {
  const start=day(period.from_date), end=day(period.to_date)
  if (start.hasSame(end,'day')) return start.toFormat('MMMM d, yyyy')
  if (start.hasSame(end,'month')) return start.toFormat('MMMM d')+'–'+end.toFormat('d, yyyy')
  return start.toFormat('MMMM d, yyyy')+' – '+end.toFormat('MMMM d, yyyy')
}
