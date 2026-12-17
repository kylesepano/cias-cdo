import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query'
import { ClipboardList,Printer } from 'lucide-react'
import { useState } from 'react'
import { createPortal,flushSync } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { draftSchema,periodLabel,reportStatusNames,type ReportPeriod,type SavedAccomplishment } from '../accomplishments'
import { pages } from '../calendar-data'
import { calendarDateFilter,type CalendarDateFilter } from '../calendar-range'
import { db,pretty,rpc,unwrap,useDirectory,values,type Profile } from '../data'
import { Busy,Button,Card,Dialog,Empty,ErrorText,Field,Status } from './controls'
import { AccomplishmentHistory,accomplishmentHistoryKey } from './AccomplishmentHistory'
import { PaginatedRows } from './Pagination'

const reviewStatuses=['submitted','under_review','approved'] as const
type ReviewStatus = typeof reviewStatuses[number]
type QueueEntry = Pick<SavedAccomplishment,'period_start'|'period_end'> & {owner_id:string;status:ReviewStatus}
const reportPeriod=(entry:QueueEntry)=>({from_date:entry.period_start,to_date:entry.period_end})
const reviewOwnerPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type ReviewSummary = {
  dates:string
  status:string
  counts:Record<ReviewStatus,number>
  rows:{key:string;employee:string;period:string;status:string}[]
}

function countReviews(reports:QueueEntry[]) {
  const counts={submitted:0,under_review:0,approved:0}
  for (const entry of reports) counts[entry.status]++
  return counts
}

export function AccomplishmentReviewQueue({user}:{user:Profile}) {
  const [params,setParams]=useSearchParams()
  const linkedOwner=params.get('review')
  const linkedRange=calendarDateFilter(params.get('from'),params.get('through'))
  const [selected,setSelected]=useState<QueueEntry|null>(null)
  const [range,setRange]=useState<CalendarDateFilter|null>(null)
  const [invalidRange,setInvalidRange]=useState(false)
  const [status,setStatus]=useState<ReviewStatus|'all'>('all')
  const [printing,setPrinting]=useState(false)
  const [summary,setSummary]=useState<ReviewSummary|null>(null)
  const directory=useDirectory()
  const queue=useQuery({
    queryKey:['accomplishment-review-queue',user.id,range],
    queryFn:()=>pages<QueueEntry>((first,last)=>{
      const query=db.from('accomplishment_report_drafts')
        .select('owner_id,period_start,period_end,status').eq('reviewer_id',user.id).in('status',reviewStatuses)
      if (range) query.lte('period_start',range.last).gte('period_end',range.first)
      return query.order('submitted_at',{ascending:false}).order('owner_id').order('period_start').order('period_end').range(first,last)
    }),
  })
  const reports=queue.data ?? []
  const counts=countReviews(reports)
  const visibleReports=status==='all' ? reports : reports.filter(entry=>entry.status===status)
  const employeeName=(id:string)=>directory.data?.find(person=>person.id===id)?.full_name ?? 'Employee'
  const periodScope=range ? 'Reports overlapping '+periodLabel({from_date:range.first,to_date:range.last}) : 'All reporting periods'

  async function printSummary() {
    setPrinting(true)
    try {
      const fresh=await queue.refetch()
      if (!fresh.isSuccess) return
      const rows=status==='all' ? fresh.data : fresh.data.filter(entry=>entry.status===status)
      flushSync(()=>setSummary({
        dates:periodScope,
        status:status==='all' ? 'All statuses' : reportStatusNames[status],
        counts:countReviews(fresh.data),
        rows:rows.map(entry=>({
          key:[entry.owner_id,entry.period_start,entry.period_end].join('/'),
          employee:employeeName(entry.owner_id),period:periodLabel(reportPeriod(entry)),status:reportStatusNames[entry.status],
        })),
      }))
      window.print()
    } finally {
      setSummary(null)
      setPrinting(false)
    }
  }

  return <Card title="Reports assigned to me" icon={ClipboardList}
    action={<Button disabled={!queue.isSuccess || !directory.isSuccess || queue.isFetching || printing || !visibleReports.length}
      onClick={()=>void printSummary()}><Printer size={16}/> Print review summary</Button>}>
    <form className="report-filters" aria-label="Review reporting period"
      key={range ? range.first+'|'+range.last : 'all'} onChange={()=>setInvalidRange(false)} onSubmit={event=>{
        event.preventDefault()
        const dates=values(event.currentTarget)
        const next=calendarDateFilter(dates.from,dates.through)
        setInvalidRange(!next)
        if (next) setRange(next)
      }}>
      <Field label="Review period from"><input type="date" name="from" defaultValue={range?.first} required/></Field>
      <Field label="Review period through"><input type="date" name="through" defaultValue={range?.last} required/></Field>
      <Button type="submit">Filter reports</Button>
      {range && <Button onClick={()=>{setInvalidRange(false);setRange(null)}}>Clear review dates</Button>}
    </form>
    {invalidRange && <p className="error" role="alert">Choose a review period of up to 366 days with the end on or after the start.</p>}
    {range && <p className="muted">{periodScope}</p>}
    <ErrorText issue={queue.error || directory.error}/>
    {queue.isPending ? <Busy/> : queue.isSuccess && <>
      <div className="segmented leave-status-tabs" role="group" aria-label="Review report status">
        <button type="button" aria-pressed={status==='all'} onClick={()=>setStatus('all')}>All <span className="badge">{reports.length}</span></button>
        {reviewStatuses.map(key=><button type="button" key={key} aria-pressed={status===key} onClick={()=>setStatus(key)}>
          {reportStatusNames[key]} <span className="badge">{counts[key]}</span>
        </button>)}
      </div>
      {visibleReports.length ? <PaginatedRows key={status+'|'+periodScope} rows={visibleReports} label="Reports assigned to me">{rows=><div className="record-list">
      {rows.map(entry=><button type="button" className="record-row task-row" onClick={()=>setSelected(entry)}
        key={[entry.owner_id,entry.period_start,entry.period_end].join('/')}>
        <div><strong>{employeeName(entry.owner_id)}</strong>
          <small>{periodLabel(reportPeriod(entry))}</small></div><Status status={entry.status}/>
      </button>)}
    </div>}</PaginatedRows> : <Empty title={range || status!=='all' ? 'No reports match the selected filters' : 'No reports assigned to you'}/>}
    </>}
    {linkedOwner!==null ? <LinkedReview ownerId={linkedOwner} range={linkedRange} viewerId={user.id} close={()=>{
      const next=new URLSearchParams(params)
      for (const name of ['review','from','through']) next.delete(name)
      setParams(next,{replace:true})
    }}/> : selected && <ReviewDetails ownerId={selected.owner_id} period={reportPeriod(selected)} viewerId={user.id}
      close={()=>setSelected(null)}/>}
    {summary && createPortal(<section className="review-summary-print" aria-label="Accomplishment review summary">
      <h1>CIAS accomplishment review summary</h1>
      <p>{summary.dates}</p>
      <h2>Counts for the reporting period</h2>
      <ul>{reviewStatuses.map(key=><li key={key}>{reportStatusNames[key]} {summary.counts[key]}</li>)}</ul>
      <h2>Report list · {summary.status}</h2>
      {summary.rows.length ? <table aria-label="Filtered review reports">
        <thead><tr><th scope="col">Employee</th><th scope="col">Reporting period</th><th scope="col">Status</th></tr></thead>
        <tbody>{summary.rows.map(row=><tr key={row.key}><td>{row.employee}</td><td>{row.period}</td><td>{row.status}</td></tr>)}</tbody>
      </table> : <p>No reports match the selected filters.</p>}
    </section>,document.body)}
  </Card>
}

function LinkedReview({ownerId,range,viewerId,close}:{
  ownerId:string;range:CalendarDateFilter|null;viewerId:string;close:()=>void
}) {
  if (!range || !reviewOwnerPattern.test(ownerId)) return <Dialog title="Accomplishment report review" close={close}>
    <Empty title="Report unavailable"/>
  </Dialog>
  return <ReviewDetails key={[ownerId,range.first,range.last].join('/')} ownerId={ownerId}
    period={{from_date:range.first,to_date:range.last}} viewerId={viewerId} close={close}/>
}

function ReviewDetails({ownerId,period,viewerId,close}:{ownerId:string;period:ReportPeriod;viewerId:string;close:()=>void}) {
  const [feedback,setFeedback]=useState<{text:string;revision:number}|null>(null)
  const [approvalRevision,setApprovalRevision]=useState<number|null>(null)
  const cache=useQueryClient()
  const key=['accomplishment-review-details',viewerId,ownerId,period]
  const record=useQuery({
    queryKey:key,gcTime:0,
    queryFn:()=>unwrap<Pick<SavedAccomplishment,'content'|'status'|'revision'|'approved_at'>|null>(db.from('accomplishment_report_drafts')
      .select('content,status,revision,approved_at').eq('reviewer_id',viewerId).eq('owner_id',ownerId)
      .eq('period_start',period.from_date).eq('period_end',period.to_date).maybeSingle()),
  })
  const refreshReview=()=>Promise.all([
    cache.invalidateQueries({queryKey:key}),cache.invalidateQueries({queryKey:['accomplishment-review-queue',viewerId]}),
    cache.invalidateQueries({queryKey:accomplishmentHistoryKey(ownerId,period)}),
  ])
  const start=useMutation({
    mutationFn:(revision:number)=>rpc('start_accomplishment_review',{report_owner:ownerId,...period,expected_revision:revision}),
    onSuccess:refreshReview,
  })
  const approve=useMutation({
    mutationFn:(revision:number)=>rpc('approve_accomplishment_report',{report_owner:ownerId,...period,expected_revision:revision}),
    onSuccess:async()=>{setApprovalRevision(null);await refreshReview()},
  })
  const sendBack=useMutation({
    mutationFn:(note:{text:string;revision:number})=>rpc('return_accomplishment_report',{
      report_owner:ownerId,...period,expected_revision:note.revision,feedback:note.text.trim(),
    }),
    onSuccess:async()=>{
      close()
      await cache.invalidateQueries({queryKey:['accomplishment-review-queue',viewerId]})
    },
  })
  const draft=draftSchema.safeParse(record.data?.content)
  const note=feedback?.revision===record.data?.revision ? feedback : null
  const reviewBusy=record.isFetching || sendBack.isPending || approve.isPending
  return <Dialog title="Accomplishment report review" close={close}>
    <div className="stack">
      <ErrorText issue={record.error || start.error || sendBack.error || approve.error}/>
      {record.isPending && <Busy/>}
      {record.isSuccess && (!record.data ? <Empty title="Report unavailable"/> : !draft.success ?
        <Empty title="This saved report could not be opened"/> : <>
          <div className="actions"><strong>{periodLabel(period)}</strong><span role="status"><Status status={record.data.status}/></span></div>
          {record.data.approved_at && <p className="muted">Approved on {pretty(record.data.approved_at)}</p>}
          <p>{draft.data.employee}{draft.data.position && ' · '+draft.data.position}</p>
          <dl className="stack">
            {([['Division',draft.data.division],['Prepared on',draft.data.preparedOn],
              ['Reviewer on Word report',draft.data.reviewer],['Reviewer position',draft.data.reviewerPosition],
              ['Task groups accomplished',draft.data.completed],['Tasks ongoing',draft.data.ongoing],
              ['Summary',draft.data.summary],['Issues and challenges',draft.data.issues],['Action plans',draft.data.plans]] as const)
              .filter(([,value])=>value).map(([label,value])=><div key={label}><dt><strong>{label}</strong></dt><dd className="preserve">{value}</dd></div>)}
          </dl>
          <h3>Tasks and responsibilities</h3>
          {draft.data.tasks.map((task,index)=><div key={index} className="stack">
            <strong className="preserve">{task.task}</strong>
            <span>Target: {task.target} · Actual: {task.actual}</span><p className="preserve">{task.remarks}</p>
          </div>)}
          <AccomplishmentHistory ownerId={ownerId} viewerId={viewerId} period={period}/>
          <h3>Detailed activity entries</h3>
          {draft.data.activities.map((activity,index)=><div key={index} className="preserve">{activity.date} {activity.activity}</div>)}
          <div className="dialog-actions">
            {record.data.status==='submitted' && <Button variant="primary" disabled={start.isPending || record.isFetching}
              onClick={()=>start.mutate(record.data!.revision)}>Start review</Button>}
          </div>
          {record.data.status==='under_review' && (approvalRevision===null ? <form className="stack"
            onSubmit={event=>{event.preventDefault();if (!reviewBusy && note?.text.trim()) sendBack.mutate(note)}}>
            <Field label="Revision note"><textarea value={note?.text ?? ''} required maxLength={4000} rows={4}
              onChange={event=>setFeedback({text:event.target.value,revision:record.data!.revision})} disabled={sendBack.isPending}/></Field>
            <div className="dialog-actions"><Button type="submit" disabled={!note?.text.trim() || reviewBusy}>
              Return for revision
            </Button><Button variant="primary" disabled={reviewBusy} onClick={()=>{approve.reset();setApprovalRevision(record.data!.revision)}}>
              Approve report
            </Button></div>
          </form> : <div className="stack">
            <p>{approvalRevision===record.data.revision ? 'Approve this saved report and keep it read-only?' : 'This report changed. Reopen it before approving.'}</p>
            <div className="dialog-actions"><Button disabled={approve.isPending} onClick={()=>{approve.reset();setApprovalRevision(null)}}>Cancel approval</Button>
              <Button variant="primary" disabled={reviewBusy || approvalRevision!==record.data.revision}
                onClick={()=>approve.mutate(approvalRevision)}>Confirm approval</Button></div>
          </div>)}
        </>)}
    </div>
  </Dialog>
}
