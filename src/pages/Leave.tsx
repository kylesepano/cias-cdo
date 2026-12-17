import { useQuery } from '@tanstack/react-query'
import { CalendarDays, CalendarRange, Clock3, HeartPulse, Leaf, Palmtree, Plus, Umbrella, Wallet, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { pages } from '../calendar-data'
import { can, db, now, pretty, rpc, useAction, useDirectory, values, type Person, type Profile } from '../data'
import { canReviewLeaveCancellation, daysLabel, hoursLabel, leaveDayMinutes, leaveKeys, timeInput, timeLabel, useLeaveBalances, useLeaveTypes,
  usePendingLeave, usePendingLeaveCancellations, weekdayMinutes, type LeaveRequest, type LeaveType } from '../leave-data'
import { LeaveSummary } from '../ui/LeaveSummary'
import { LeaveCreditLedger } from '../ui/LeaveCreditLedger'
import { PaginatedRows } from '../ui/Pagination'
import { findLeaveOverlaps, LeaveOverlapWarning, type LeaveOverlap } from '../ui/LeaveOverlapWarning'
import { Avatar, Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle, Status } from '../ui/controls'

type RequestEditor = { request?: LeaveRequest; forEmployee?: boolean }
type LeaveTypeEditor = { type?: LeaveType }
type BalanceEditor = { employee: string; type: LeaveType; minutes: number; remove?: boolean }
const views = [['mine', 'My leave'], ['review', 'Review requests'], ['credits', 'Manage credits'], ['types', 'Leave types'], ['summary', 'Leave summary']] as const
const requestStatuses = [
  ['all', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['declined', 'Denied'], ['cancelled', 'Cancelled'],
  ['cancellation', 'Awaiting cancellation'],
] as const
const creditStyles: Record<string, { icon: LucideIcon; color: string }> = {
  'compensatory time off': { icon: Clock3, color: 'violet' },
  'forced leave': { icon: CalendarRange, color: 'sand' },
  'sick leave': { icon: HeartPulse, color: 'rose' },
  'vacation leave': { icon: Palmtree, color: 'blue' },
  'wellness leave': { icon: Leaf, color: 'mint' },
}
const creditStyle = (name: string) => creditStyles[name.toLowerCase()] ?? { icon: Umbrella, color: 'mint' }

function RequestForm({ user, editor, people, types, close }: {
  user: Profile; editor: RequestEditor; people: Person[]; types: LeaveType[]; close: () => void
}) {
  const request = editor.request
  const [employee, setEmployee] = useState(request?.requester_id ?? (editor.forEmployee ? '' : user.id))
  const [typeId, setTypeId] = useState(request?.type_id ?? '')
  const [hourly, setHourly] = useState(request?.start_minute != null)
  const [first, setFirst] = useState(request?.starts_on ?? now().toISODate()!)
  const [last, setLast] = useState(request?.ends_on ?? first)
  const [hours, setHours] = useState(request?.start_minute != null ? String(request.credit_minutes! / 60) : '1')
  const [time, setTime] = useState(timeInput(request?.start_minute ?? 8 * 60))
  const balances = useLeaveBalances(employee)
  const policy=types.find(type=>type.id===typeId)
  const dailyCharge=policy?.daily_charge_minutes ?? leaveDayMinutes
  const [h, m] = time.split(':').map(Number)
  const start = h * 60 + m
  const hourlyMinutes=Math.round(Number(hours)*60)
  const sameWindow=request?.type_id===typeId && request?.starts_on===first &&
    request?.ends_on===(hourly ? first : last) && request?.start_minute===(hourly ? start : null) &&
    (!hourly || request?.credit_minutes===hourlyMinutes)
  const preview = sameWindow && request?.credit_minutes!=null ? request.credit_minutes :
    hourly ? hourlyMinutes : weekdayMinutes(first,last,dailyCharge)
  const hourlyAllowed=policy?.allow_hourly!==false || sameWindow && hourly
  const credit = (balances.data?.find(item => item.type_id === typeId)?.available_minutes ?? 0) +
    (request?.type_id === typeId ? request.credit_minutes ?? 0 : 0)
  const hasCredit = balances.isSuccess && preview > 0 && preview <= credit
  const validWindow = !hourly || (hourlyAllowed && Number.isInteger(start) && start + preview <= 1440)
  const [warning,setWarning]=useState<{key:string;rows:LeaveOverlap[]}|null>(null)
  const window={employee,exclude_request:request?.id ?? null,first_day:first,last_day:hourly ? first : last,
    start_at_minute:hourly ? start : null,duration_minutes:hourly ? preview : null}
  const windowKey=JSON.stringify(window)
  const visibleWarning=warning?.key===windowKey ? warning.rows : null
  const check=useAction(async (reason:string)=>{
    const rows=await findLeaveOverlaps(window)
    if (rows.length && JSON.stringify(rows)!==JSON.stringify(visibleWarning)) {
      setWarning({key:windowKey,rows})
      return false
    }
    await rpc('save_leave_request',{
      target:window.exclude_request,employee:window.employee,leave_type:typeId,first_day:window.first_day,last_day:window.last_day,
      start_at_minute:window.start_at_minute,duration_minutes:window.duration_minutes,reason_text:reason,
    })
    return true
  },leaveKeys)
  return <Dialog title={request ? 'Edit leave request' : editor.forEmployee ? 'Add leave request' : 'Request leave'} close={()=>{if (!check.isPending) close()}}>
    <form className="form-grid" onChange={()=>setWarning(null)} onSubmit={event => {
      event.preventDefault()
      if (employee && typeId && hasCredit && validWindow) check.mutate(values(event.currentTarget).reason,{onSuccess:saved=>{if (saved) close()}})
    }}>
      {editor.forEmployee && !request && <Field label="Employee" wide><select required value={employee} onChange={event => setEmployee(event.target.value)}>
        <option value="" disabled>Select an employee</option>
        {people.map(person => <option value={person.id} key={person.id}>{person.full_name}</option>)}
      </select></Field>}
      <Field label="Leave type"><select required value={typeId} onChange={event => {const id=event.target.value;setTypeId(id);if (types.find(type=>type.id===id)?.allow_hourly===false) setHourly(false)}}>
        <option value="" disabled>Select a leave type</option>
        {types.filter(type => type.active || type.id === request?.type_id).map(type =>
          <option value={type.id} key={type.id}>{type.name}</option>)}
      </select></Field>
      <Field label="Request in"><select value={hourly ? 'hours' : 'days'} onChange={event => setHourly(event.target.value === 'hours')}>
        <option value="days">Days</option><option value="hours" disabled={!hourlyAllowed}>Hours</option>
      </select></Field>
      <Field label={hourly ? 'Date' : 'First day'}><input type="date" value={first} required onChange={event => {
        setFirst(event.target.value)
        if (event.target.value > last) setLast(event.target.value)
      }}/></Field>
      {!hourly && <Field label="Last day"><input type="date" min={first} value={last} required onChange={event => setLast(event.target.value)}/></Field>}
      {hourly && <><Field label="Start time"><input type="time" value={time} required onChange={event => setTime(event.target.value)}/></Field>
        <Field label="Number of hours"><input type="number" min="0.01" max="24" step="any" value={hours} required onChange={event => setHours(event.target.value)}/></Field></>}
      <Field label="Reason (visible to leave reviewers)" wide><textarea name="reason" rows={3} maxLength={4000} required defaultValue={request?.reason}/></Field>
      <div className="leave-credit-preview wide" aria-live="polite">
        <strong>{preview > 0 ? hoursLabel(preview) + ' to deduct' : 'Choose a valid duration'}</strong>
        <span>{hourly ? 'Hourly requests must end on the same date.' : 'Each weekday uses '+hoursLabel(dailyCharge)+' of credit.'}</span>
        {policy && !policy.allow_hourly && <span>This leave type accepts day-based requests only.</span>}
        {!!policy?.eligible_classifications.length && <span>Eligible classifications: {policy.eligible_classifications.join(', ')}.</span>}
        {sameWindow && <span>The original charge applies while the existing leave window stays the same.</span>}
        {typeId && employee && balances.isSuccess && <span>{hoursLabel(credit)} available for this request.
          {preview > credit && ' Insufficient credits.'}</span>}
      </div>
      {visibleWarning && <LeaveOverlapWarning rows={visibleWarning}/>}
      <ErrorText issue={check.error || balances.error}/>
      <div className="dialog-actions wide"><Button type="submit" variant="primary" disabled={check.isPending || !hasCredit || !validWindow}>
        {check.isPending ? 'Checking dates...' : visibleWarning ? 'Continue despite overlap' : request ? 'Save changes' : 'Submit request'}
      </Button></div>
    </form>
  </Dialog>
}

function BalanceForm({ editor, close }: { editor: BalanceEditor; close: () => void }) {
  const [unit, setUnit] = useState<'days' | 'hours'>('hours')
  const [minutes, setMinutes] = useState(editor.minutes)
  const scale = unit === 'days' ? leaveDayMinutes : 60
  const [amount, setAmount] = useState(String(editor.minutes / 60))
  const save = useAction(() => rpc('set_leave_balance', {
    employee: editor.employee, leave_type: editor.type.id, balance_minutes: editor.remove ? 0 : minutes,
  }), leaveKeys, close)
  return <Dialog title={editor.remove ? 'Remove leave credit' : 'Set leave credit'} close={close}>
    <form className="form-grid" onSubmit={event => { event.preventDefault(); save.mutate() }}>
      <p className="wide">{editor.type.name}{editor.remove && ' will have zero available credits for this employee.'}</p>
      {!editor.remove && <>
        <Field label="Available credit"><input type="number" required min="0" step="any" value={amount} onChange={event => {
          setAmount(event.target.value)
          setMinutes(Math.round(Number(event.target.value) * scale))
        }}/></Field>
        <Field label="Unit"><select value={unit} onChange={event => {
          const next = event.target.value as 'days' | 'hours'
          setUnit(next)
          setAmount(String(minutes / (next === 'days' ? leaveDayMinutes : 60)))
        }}><option value="hours">Hours</option><option value="days">Days</option></select></Field>
      </>}
      <ErrorText issue={save.error}/>
      <div className="dialog-actions wide"><Button type="submit" variant={editor.remove ? 'danger' : 'primary'}
        disabled={save.isPending || (!editor.remove && (amount === '' || !Number.isSafeInteger(minutes) || minutes < 0))}>
        {editor.remove ? 'Remove credit' : 'Save credit'}
      </Button></div>
    </form>
  </Dialog>
}

function TypeForm({ editor, close }: { editor: LeaveTypeEditor; close: () => void }) {
  const type = editor.type
  const save = useAction((data: Record<string, string>) => rpc('save_leave_type_policy', {
    target:type?.id ?? null,label:data.name,daily_minutes:Number(data.daily_minutes),hourly_allowed:data.hourly==='on',
    classifications:data.classifications.split(',').map(value=>value.trim()).filter(Boolean),
    expected_policy_version:type?.policy_version ?? null,
  }), leaveKeys, close)
  return <Dialog title={type ? 'Edit leave type' : 'Add leave type'} close={close}><form className="stack" onSubmit={event => {
    event.preventDefault(); save.mutate(values(event.currentTarget))
  }}>
    <Field label="Leave type name"><input name="name" required maxLength={80} defaultValue={type?.name}/></Field>
    <Field label="Minutes charged per weekday"><input name="daily_minutes" type="number" min={1} max={1440}
      step={1} required defaultValue={type?.daily_charge_minutes ?? leaveDayMinutes}/></Field>
    <label className="check"><input type="checkbox" name="hourly" defaultChecked={type?.allow_hourly ?? true}/> Allow hourly requests</label>
    <Field label="Eligible employment classifications"><input name="classifications" maxLength={6050}
      defaultValue={type?.eligible_classifications.join(', ')}
      placeholder="Leave blank for all classifications"/></Field>
    <p className="muted">Separate classifications with commas and use the names from employee profiles. Changes apply when a request is created or its dates, hours, or leave type change.</p>
    <ErrorText issue={save.error}/><div className="dialog-actions">
      <Button type="submit" variant="primary" disabled={save.isPending}>Save leave type</Button>
    </div>
  </form></Dialog>
}

export default function Leave({ user }: { user: Profile }) {
  const canReview = can(user, 'leave:approve')
  const canConfirm = canReviewLeaveCancellation(user)
  const availableViews = views.filter(([id]) => id === 'mine' || canReview || (id === 'review' && canConfirm))
  const [params, setParams] = useSearchParams()
  const requestedView = params.get('view')
  const view = availableViews.find(([id]) => id === requestedView)?.[0] ?? 'mine'
  const requestId = params.get('request')
  const statusOptions = requestStatuses.filter(([id]) => id === 'cancellation'
    ? view === 'mine' || canConfirm : view === 'mine' || canReview)
  const selectedStatus = statusOptions.find(([id]) => id === params.get('status')) ??
    (view === 'review' && canReview ? requestStatuses[1] : statusOptions[0])
  const [filter, filterLabel] = selectedStatus
  const [employee, setEmployee] = useState(user.id)
  const [editing, setEditing] = useState<RequestEditor | null>(null)
  const [balanceEditor, setBalanceEditor] = useState<BalanceEditor | null>(null)
  const [typeEditor, setTypeEditor] = useState<LeaveTypeEditor | null>(null)
  const [cancel, setCancel] = useState<LeaveRequest | null>(null)
  const [approvalCandidate,setApprovalCandidate]=useState<{request:LeaveRequest;rows:LeaveOverlap[]}|null>(null)
  const [confirmCancellation, setConfirmCancellation] = useState<LeaveRequest | null>(null)
  const types = useLeaveTypes(), people = useDirectory(), pending = usePendingLeave(user.id, canReview)
  const pendingCancellations = usePendingLeaveCancellations(user)
  const pendingReviews = (pending.data ?? 0) + (pendingCancellations.data ?? 0)
  const own = useLeaveBalances(user.id), credits = useLeaveBalances(canReview && view === 'credits' ? employee : '')
  const requests = useQuery({
    queryKey: ['leave_requests', view, filter, user.id, requestId], enabled: view === 'mine' || view === 'review',
    queryFn: () => pages<LeaveRequest>((start, end) => {
      const query = db.from('leave_requests').select('*').order('created_at', { ascending: false }).order('id')
      if (view === 'mine') query.eq('requester_id', user.id)
      if (requestId) query.eq('id', requestId)
      else if (filter === 'cancellation') query.not('cancellation_requested_at', 'is', null)
      else if (filter !== 'all') query.eq('status', filter)
      return query.range(start, end)
    }),
    refetchInterval: 30_000,
  })
  const decide = useAction((input: { target: string; approve: boolean }) => rpc('review_leave', input), leaveKeys,()=>setApprovalCandidate(null))
  const checkApproval=useAction(async (request:LeaveRequest)=>{
    const rows=await findLeaveOverlaps({employee:request.requester_id,exclude_request:request.id,
      first_day:request.starts_on,last_day:request.ends_on,start_at_minute:request.start_minute,
      duration_minutes:request.start_minute==null ? null : request.credit_minutes})
    if (rows.length && (approvalCandidate?.request.id!==request.id || JSON.stringify(approvalCandidate.rows)!==JSON.stringify(rows))) {
      setApprovalCandidate({request,rows})
    } else await decide.mutateAsync({target:request.id,approve:true})
  },[])
  const cancelRequest = useAction((target: string) => rpc('cancel_leave_request', { target }), leaveKeys, () => setCancel(null))
  const reviewCancellation = useAction((input: { target: string; requested_at: string; confirm: boolean }) =>
    rpc('review_leave_cancellation', input), leaveKeys, () => setConfirmCancellation(null))
  const archive = useAction((type: LeaveType) => rpc('save_leave_type', { target: type.id, label: type.name, enabled: !type.active }), leaveKeys)
  const leaveTypes = types.data ?? []
  const directory = people.data ?? []
  const balances = own.data ?? []
  return <>
    <PageTitle title="Leave" icon={Umbrella} description="Check your credits, submit requests, and track decisions.">
      {canReview && view === 'review' && <Button onClick={() => setEditing({ forEmployee: true })}><Plus size={16}/> Add request</Button>}
      <Button variant="primary" disabled={!leaveTypes.some(type => type.active)} onClick={() => setEditing({})}><Plus size={16}/> Request leave</Button>
    </PageTitle>
    {availableViews.length > 1 && <nav className="segmented leave-tabs" aria-label="Leave views">{availableViews.map(([id, label]) =>
      <button type="button" aria-pressed={id === view} onClick={() => setParams(id === 'mine' ? {} : { view: id })} key={id}>
        {label}{id === 'review' && pendingReviews > 0 && <span className="badge">{pendingReviews}</span>}
      </button>)}</nav>}
    <ErrorText issue={types.error || people.error || pending.error || pendingCancellations.error}/>
    {view === 'mine' && <Card title="Available leave credits" icon={Wallet} className="leave-wallet"
      description="Pending requests reserve credit. Denied or cancelled requests return it.">
      <ErrorText issue={own.error}/>
      {own.isPending || types.isPending ? <Busy/> : <ul className="leave-balance-grid">
        {leaveTypes.filter(type => type.active || balances.some(row => row.type_id === type.id && row.available_minutes > 0)).map(type => {
          const minutes = balances.find(row => row.type_id === type.id)?.available_minutes ?? 0
          const { icon: Icon, color } = creditStyle(type.name)
          return <li key={type.id} className="leave-balance-card">
            <div className="leave-balance-label">
              <span className={'stat-icon '+color} aria-hidden="true"><Icon size={18}/></span><h3>{type.name}</h3>
            </div>
            <strong>{daysLabel(minutes)}</strong><small>{hoursLabel(minutes)}{!type.active && ' · Archived'}</small>
          </li>
        })}
      </ul>}
    </Card>}
    {(view === 'mine' || view === 'review') && <Card title={requestId ? 'Leave request' : view === 'review' ? 'Leave requests' : 'My requests'}
      className="leave-requests" icon={CalendarRange}
      action={requestId ? <Button size="small" onClick={() => setParams(view === 'review' ? { view, status: filter === 'cancellation' ? filter : 'all' } : {})}>Back to requests</Button> : undefined}>
      {!requestId && <nav className="segmented leave-status-tabs" aria-label="Leave request status">
        {statusOptions.map(([id, label]) => <button type="button" aria-pressed={id === filter} key={id}
          onClick={() => setParams(view === 'review' ? { view, status: id } : { status: id })}>
          {label}{id === 'cancellation' && view === 'review' && !!pendingCancellations.data && <span className="badge">{pendingCancellations.data}</span>}
        </button>)}
      </nav>}
      {cancelRequest.isSuccess && <p className="leave-cancellation-notice" role="status">Cancellation submitted. Check the request status below.</p>}
      {reviewCancellation.isSuccess && <p className="leave-cancellation-notice" role="status">
        {reviewCancellation.variables.confirm ? 'Cancellation confirmed. Leave credits returned.' : 'Cancellation declined. The leave stays approved.'}
      </p>}
      <ErrorText issue={requests.error || (!approvalCandidate ? decide.error || checkApproval.error : null) || (!confirmCancellation ? reviewCancellation.error : null)}/>
      {requests.isPending ? <Busy/> : requests.data?.length ? <PaginatedRows key={[view,filter,requestId].join('|')} rows={requests.data} label="Leave requests">{rows=><div className="record-list">{rows.map(request => {
        const name = request.requester_id === user.id ? user.full_name :
          directory.find(person => person.id === request.requester_id)?.full_name ?? 'Former employee'
        const type = leaveTypes.find(item => item.id === request.type_id)?.name ?? 'Leave'
        const { icon: Icon, color } = creditStyle(type)
        const cancellationTime = request.cancellation_requested_at
        const editable = !cancellationTime && (request.status === 'pending' || request.status === 'approved')
        return <article className="leave-row" key={request.id}>
          {view === 'review' ? <Avatar name={name}/> :
            <span className={'stat-icon '+color} aria-hidden="true"><Icon size={18}/></span>}
          <div className="leave-request-info">
            <h3>{view === 'review' ? name : type}</h3>
            {view === 'review' && <p className="leave-request-type">{type}</p>}
            <div className="leave-request-meta">
              <span><CalendarDays size={14} aria-hidden="true"/> {pretty(request.starts_on)}
                {request.starts_on !== request.ends_on && ' – ' + pretty(request.ends_on)}</span>
              {request.credit_minutes != null && <span><Clock3 size={14} aria-hidden="true"/>
              {request.start_minute == null ? hoursLabel(request.credit_minutes)+' charged' :
                timeLabel(request.start_minute) + ' – ' + timeLabel(request.start_minute + request.credit_minutes) + ' · ' + hoursLabel(request.credit_minutes)}</span>}
            </div>
            <p className="leave-request-reason preserve">{request.reason}</p>
            {cancellationTime && <small>Awaiting confirmation from the Supervising Administrative Officer.</small>}
          </div>
          <div className="leave-request-actions">
            <Status status={request.status}/>
            <div className="actions">
              {view === 'review' && canConfirm && cancellationTime && <>
                <Button size="small" disabled={reviewCancellation.isPending} onClick={() =>
                  reviewCancellation.mutate({ target: request.id, requested_at: cancellationTime, confirm: false })}>Decline cancellation</Button>
                <Button size="small" variant="primary" disabled={reviewCancellation.isPending}
                  onClick={() => { reviewCancellation.reset(); setConfirmCancellation(request) }}>Confirm cancellation</Button>
              </>}
              {view === 'review' && canReview && request.status === 'pending' && request.requester_id !== user.id && <>
                <Button size="small" onClick={() => decide.mutate({ target: request.id, approve: false })} disabled={decide.isPending}>Deny</Button>
                <Button size="small" variant="primary" onClick={() => checkApproval.mutate(request)} disabled={decide.isPending || checkApproval.isPending}>Approve</Button>
              </>}
              {view === 'review' && canReview && editable && !(request.status === 'approved' && request.requester_id === user.id) &&
                <Button size="small" variant="ghost" onClick={() => setEditing({ request })}>Edit</Button>}
              {editable && (canReview || request.requester_id === user.id) && <Button size="small" disabled={cancelRequest.isPending}
                onClick={() => { cancelRequest.reset(); setCancel(request) }}>{request.status === 'approved' ? 'Request cancellation' : 'Cancel request'}</Button>}
            </div>
          </div>
        </article>
      })}</div>}</PaginatedRows> : <Empty icon={CalendarRange} title={requestId ? 'Leave request unavailable' :
        filter === 'all' ? 'No leave requests' : filter === 'cancellation' ? 'No cancellations awaiting confirmation' : 'No '+filterLabel.toLowerCase()+' requests'}/>}
    </Card>}
    {view === 'credits' && <Card title="Employee credits" action={<select aria-label="Employee for leave credits" value={employee}
      onChange={event => setEmployee(event.target.value)}>{directory.map(person => <option value={person.id} key={person.id}>{person.full_name}</option>)}</select>}>
      <ErrorText issue={credits.error}/>
      {credits.isPending ? <Busy/> : <div className="record-list">{leaveTypes.map(type => {
        const minutes = credits.data?.find(item => item.type_id === type.id)?.available_minutes ?? 0
        return <div className="record-row leave-admin-row" key={type.id}>
          <div><strong>{type.name}{!type.active && ' · Archived'}</strong><small>{daysLabel(minutes)} · {hoursLabel(minutes)} available</small></div>
          <div className="actions">
            <Button size="small" onClick={() => setBalanceEditor({ employee, type, minutes })}>{minutes ? 'Edit credit' : 'Add credit'}</Button>
            {!!minutes && <Button size="small" variant="ghost" onClick={() => setBalanceEditor({ employee, type, minutes, remove: true })}>Remove credit</Button>}
          </div>
        </div>
      })}</div>}
    </Card>}
    {(view === 'mine' || view === 'credits') && <LeaveCreditLedger key={view==='mine' ? user.id : employee}
      employee={view==='mine' ? user.id : employee} viewer={user.id} types={leaveTypes} people={directory}/>}
    {view === 'summary' && canReview && <LeaveSummary viewerId={user.id} people={directory} types={leaveTypes}/>}
    {view === 'types' && <Card title="Leave types" action={<Button variant="primary" onClick={() => setTypeEditor({})}><Plus size={16}/> Add leave type</Button>}>
      <ErrorText issue={archive.error}/>
      <div className="record-list">{leaveTypes.map(type => <div className="record-row leave-admin-row" key={type.id}>
        <div><strong>{type.name}</strong><small>{type.active ? hoursLabel(type.daily_charge_minutes)+' per weekday / '+(type.allow_hourly ? 'Hourly requests allowed' : 'Days only') : 'Archived'}</small>
          {type.eligible_classifications.length>0 && <small>Eligible: {type.eligible_classifications.join(', ')}</small>}</div>
        <div className="actions"><Button size="small" onClick={() => setTypeEditor({ type })}>Edit</Button>
          <Button size="small" variant="ghost" disabled={archive.isPending} onClick={() => archive.mutate(type)}>{type.active ? 'Archive' : 'Restore'}</Button></div>
      </div>)}</div>
    </Card>}
    {(editing || (params.get('action')==='new' && leaveTypes.some(type=>type.active))) &&
      <RequestForm user={user} editor={editing ?? {}} people={directory} types={leaveTypes} close={() => {
        setEditing(null)
        if (params.has('action')) { params.delete('action'); setParams(params,{replace:true}) }
      }}/>}
    {balanceEditor && <BalanceForm editor={balanceEditor} close={() => setBalanceEditor(null)}/>}
    {typeEditor && <TypeForm editor={typeEditor} close={() => setTypeEditor(null)}/>}
    {approvalCandidate && <Dialog title="Review overlapping leave" close={()=>{if (!checkApproval.isPending) setApprovalCandidate(null)}}>
      <LeaveOverlapWarning rows={approvalCandidate.rows}/>
      <ErrorText issue={decide.error || checkApproval.error}/>
      <div className="dialog-actions">
        <Button disabled={checkApproval.isPending} onClick={()=>setApprovalCandidate(null)}>Back to request</Button>
        <Button variant="primary" disabled={checkApproval.isPending} onClick={()=>checkApproval.mutate(approvalCandidate.request)}>Approve despite overlap</Button>
      </div>
    </Dialog>}
    {cancel && <Dialog title={cancel.status === 'approved' ? 'Request leave cancellation' : 'Cancel leave request'} close={() => setCancel(null)}><div className="stack">
      <p><strong>{pretty(cancel.starts_on)}{cancel.starts_on !== cancel.ends_on && ' – '+pretty(cancel.ends_on)}</strong></p>
      {cancel.status === 'approved' ? <p>Your leave stays approved and your credits stay deducted until the Supervising Administrative Officer confirms the cancellation.</p> :
        cancel.credit_minutes != null && <p>{hoursLabel(cancel.credit_minutes)} will be returned to the leave balance.</p>}
      <ErrorText issue={cancelRequest.error}/>
      <div className="dialog-actions">
        <Button disabled={cancelRequest.isPending} onClick={() => setCancel(null)}>Keep request</Button>
        <Button variant="danger" disabled={cancelRequest.isPending}
          onClick={() => cancelRequest.mutate(cancel.id)}>{cancel.status === 'approved' ? 'Submit cancellation request' : 'Confirm cancellation'}</Button>
      </div>
    </div></Dialog>}
    {confirmCancellation && <Dialog title="Confirm leave cancellation" close={() => setConfirmCancellation(null)}><div className="stack">
      <p>This will remove the approved leave from the office calendar{confirmCancellation.credit_minutes != null &&
        ' and return '+hoursLabel(confirmCancellation.credit_minutes)+' to the employee’s leave balance'}.</p>
      <ErrorText issue={reviewCancellation.error}/>
      <div className="dialog-actions">
        <Button disabled={reviewCancellation.isPending} onClick={() => setConfirmCancellation(null)}>Go back</Button>
        <Button variant="danger" disabled={reviewCancellation.isPending} onClick={() => reviewCancellation.mutate({
          target: confirmCancellation.id, requested_at: confirmCancellation.cancellation_requested_at!, confirm: true,
        })}>Confirm cancellation</Button>
      </div>
    </div></Dialog>}
  </>
}
