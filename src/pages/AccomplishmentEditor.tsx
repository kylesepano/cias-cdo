import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query'
import { Download,FileText,Plus,Save,Send,Trash2 } from 'lucide-react'
import { useEffect,useState } from 'react'
import { detailedActivityRows,draftSchema,emptyActivity,emptyTask,reportStatusNames,startingDraft,type AccomplishmentDraft,type Annex,type ApprovedTask,type ReportPeriod,type ReportRow,type SavedAccomplishment } from '../accomplishments'
import { pages,readEvents,readExceptions } from '../calendar-data'
import { day,db,pretty,rpc,unwrap,useDirectory,type Person,type Profile } from '../data'
import { Busy,Button,Card,Dialog,Empty,ErrorText,Field } from '../ui/controls'
import { AccomplishmentHistory,accomplishmentHistoryKey } from '../ui/AccomplishmentHistory'

export default function AccomplishmentEditor({user,period,onDirty,savedOnly=false}:{
  user:Profile;period:ReportPeriod;onDirty:(dirty:boolean)=>void;savedOnly?:boolean
}) {
  const saved=useQuery({queryKey:['accomplishment-report',user.id,period],queryFn:()=>unwrap<SavedAccomplishment|null>(
    db.from('accomplishment_report_drafts').select('period_start,period_end,revision,updated_at,content,status,submitted_at,reviewer_id,review_started_at,revision_note,returned_at,approved_at')
      .eq('owner_id',user.id).eq('period_start',period.from_date).eq('period_end',period.to_date).maybeSingle(),
  )})
  const source=useQuery({queryKey:['accomplishment-source',user.id,period],enabled:!savedOnly && saved.isSuccess && !saved.data,
    queryFn:()=>rpc<ApprovedTask[]>('accomplishment_draft',{staff_id:user.id,...period}),
  })
  if (saved.isPending || (!savedOnly && saved.isSuccess && !saved.data && source.isPending)) return <Card title="My accomplishment draft"><Busy/></Card>
  if (saved.error || source.error && !saved.data) return <Card title="My accomplishment draft"><ErrorText issue={saved.error || source.error}/></Card>
  if (savedOnly && !saved.data) return <Card><Empty title="Report unavailable"/></Card>
  const initial=saved.data ? draftSchema.safeParse(saved.data.content) : null
  if (initial && !initial.success) return <Card title="My accomplishment draft">
    <p className="error" role="alert">This saved draft could not be opened.</p>
  </Card>
  return <Editor key={saved.data?.returned_at ?? 'initial'} user={user} period={period} onDirty={onDirty} revision={saved.data?.revision || 0}
    initial={initial?.data || startingDraft(user,source.data || [])} report={saved.data ?? null}/>
}

function Editor({user,period,onDirty,revision,initial,report}:{
  user:Profile;period:ReportPeriod;onDirty:(dirty:boolean)=>void;revision:number;initial:AccomplishmentDraft;report:SavedAccomplishment|null
}) {
  const returned=report?.status==='returned'
  const editable=!report || report.status==='draft' || returned
  const [draft,setContent]=useState(initial)
  const content=editable ? draft : initial
  const [savedContent,setSavedContent]=useState(initial)
  const [savedRevision,setSavedRevision]=useState(revision)
  const [annex,setAnnex]=useState<Annex>('A')
  const [confirmSubmit,setConfirmSubmit]=useState(false)
  const dirty=editable && draft!==savedContent
  const cache=useQueryClient()
  const updateReport=(record:SavedAccomplishment)=>{
    cache.setQueryData(['accomplishment-report',user.id,period],record)
    void cache.invalidateQueries({queryKey:['accomplishment-periods',user.id]})
    void cache.invalidateQueries({queryKey:accomplishmentHistoryKey(user.id,period)})
  }

  useEffect(()=>{
    onDirty(dirty)
    if (!dirty) return
    const leave=(event:BeforeUnloadEvent)=>event.preventDefault()
    window.addEventListener('beforeunload',leave)
    return ()=>{onDirty(false);window.removeEventListener('beforeunload',leave)}
  },[dirty,onDirty])

  const save=useMutation({
    mutationFn:(draft:AccomplishmentDraft)=>rpc<SavedAccomplishment>('save_accomplishment_report',{
      ...period,draft:draftSchema.parse(draft),expected_revision:savedRevision,
    }),
    onSuccess:(record,submitted)=>{
      setSavedContent(submitted)
      setSavedRevision(record.revision)
      updateReport(record)
    },
  })
  const submit=useMutation({
    mutationFn:()=>rpc<SavedAccomplishment>('submit_accomplishment_report',{...period,expected_revision:savedRevision}),
    onSuccess:record=>{updateReport(record);setConfirmSubmit(false)},
  })
  const canSubmit=!!savedRevision && revision===savedRevision && !dirty && !save.isPending && !submit.isPending && editable
  const download=useMutation({mutationFn:async (target:Annex)=>{
    const {downloadAccomplishment}=await import('../accomplishment-word')
    const draft=draftSchema.parse(content)
    if (target==='A') return downloadAccomplishment(target,draft,period)

    const start=day(period.from_date).toUTC().toISO()!
    const end=day(period.to_date).plus({days:1}).toUTC().toISO()!
    const [records,holidays,exceptions]=await Promise.all([
      pages<ReportRow>((from,to)=>db.rpc('detailed_activity_records',period).range(from,to)),
      readEvents(start,end,true),
      readExceptions(),
    ])
    await downloadAccomplishment(target,draft,period,detailedActivityRows(period,draft.activities,records,holidays,exceptions))
  }})
  const set=<K extends keyof AccomplishmentDraft,>(key:K,value:AccomplishmentDraft[K])=>setContent(current=>({...current,[key]:value}))
  const short=(key:'employee'|'position'|'division'|'preparedOn'|'reviewer'|'reviewerPosition'|'completed'|'ongoing',label:string,type='text')=>
    <Field label={label}><input type={type} maxLength={160} value={content[key]} onChange={event=>set(key,event.target.value)}/></Field>
  const long=(key:'summary'|'issues'|'plans',label:string)=>
    <Field label={label} wide><textarea maxLength={6000} rows={3} value={content[key]} onChange={event=>set(key,event.target.value)}/></Field>

  return <Card title={report?.submitted_at ? 'My accomplishment report' : 'My accomplishment draft'} icon={FileText}>
    <div className="stack">
      <div className="report-draft-toolbar">
        <div className="segmented" role="group" aria-label="Word annex">
          <button type="button" aria-pressed={annex==='A'} onClick={()=>setAnnex('A')}>Annex A · Monthly report</button>
          <button type="button" aria-pressed={annex==='B'} onClick={()=>setAnnex('B')}>Annex B · Detailed activity</button>
        </div>
        <div className="actions">
          <Button onClick={()=>download.mutate(annex)} disabled={download.isPending}><Download size={16}/> Download Word</Button>
          {editable && <><Button variant="primary" onClick={()=>save.mutate(content)}
            disabled={save.isPending || submit.isPending || !!savedRevision && !dirty}>
            <Save size={16}/> {save.isPending ? 'Saving…' : returned ? 'Save revisions' : 'Save draft'}
          </Button>
          <Button onClick={()=>{submit.reset();setConfirmSubmit(true)}} disabled={!canSubmit}>
            <Send size={16}/> {returned ? 'Resubmit report' : 'Submit report'}</Button></>}
        </div>
      </div>
      {report?.status && report.status!=='draft' && <p className="muted" role="status">{reportStatusNames[report.status]} ·
        {' '+pretty(returned ? report.returned_at : report.approved_at ?? report.review_started_at ?? report.submitted_at)}</p>}
      {editable && <p className="muted" role="status">{
        revision!==savedRevision ? 'Draft changed in another tab. Reload to open the latest saved version.' :
        dirty ? 'Unsaved changes' : returned ? 'Revisions saved' : savedRevision ? 'Draft saved' : 'New draft'}</p>}
      <ErrorText issue={save.error || download.error}/>
      {report?.revision_note && <section className="stack"><h3>Latest revision note</h3><p className="preserve">{report.revision_note}</p></section>}
      {report && report.status!=='draft' && <ReviewerAssignment key={report.revision} report={report} period={period} onAssigned={updateReport}/>}
      <fieldset className="stack accomplishment-fields" disabled={!editable || submit.isPending}>
      <div className="form-grid">
        {short('employee','Employee name')}
        {short('position','Position')}
        {annex==='A' && short('division','Division or section')}
        {short('preparedOn','Date prepared','date')}
        {annex==='A' && <>{short('reviewer','Reviewer name')}{short('reviewerPosition','Reviewer position')}</>}
      </div>
      {annex==='A' ? <>
        <section className="stack" aria-labelledby="draft-tasks">
          <div className="report-draft-toolbar">
            <h3 id="draft-tasks">I. Key tasks and responsibilities</h3>
            <Button size="small" onClick={()=>set('tasks',[...content.tasks,emptyTask()])} disabled={content.tasks.length>=150}><Plus size={15}/> Add task</Button>
          </div>
          {!content.tasks.length && <p className="muted">Add a task or responsibility to report.</p>}
          {content.tasks.map((row,index)=><fieldset className="form-grid draft-row" key={index}>
            <legend>Task {index+1}</legend>
            <Field label="Task or responsibility" wide><textarea rows={2} maxLength={6000} value={row.task}
              onChange={event=>set('tasks',content.tasks.map((item,i)=>i===index ? {...item,task:event.target.value} : item))}/></Field>
            <Field label="Target output"><input maxLength={160} value={row.target}
              onChange={event=>set('tasks',content.tasks.map((item,i)=>i===index ? {...item,target:event.target.value} : item))}/></Field>
            <Field label="Actual accomplishment"><input maxLength={160} value={row.actual}
              onChange={event=>set('tasks',content.tasks.map((item,i)=>i===index ? {...item,actual:event.target.value} : item))}/></Field>
            <Field label="Remarks" wide><textarea rows={2} maxLength={6000} value={row.remarks}
              onChange={event=>set('tasks',content.tasks.map((item,i)=>i===index ? {...item,remarks:event.target.value} : item))}/></Field>
            <Button size="small" className="draft-remove" aria-label={'Remove task '+(index+1)}
              onClick={()=>set('tasks',content.tasks.filter((_,i)=>i!==index))}><Trash2 size={14}/> Remove task</Button>
          </fieldset>)}
        </section>
        <section className="form-grid" aria-labelledby="draft-summary">
          <h3 id="draft-summary" className="wide">II. Summary of outputs and results</h3>
          {short('completed','Total task groups accomplished')}
          {short('ongoing','Total tasks ongoing')}
          {long('summary','Summary')}
          <h3 className="wide">III. Issues and challenges encountered</h3>
          {long('issues','Issues and challenges')}
          <h3 className="wide">IV. Recommendations and action plans for the next month</h3>
          {long('plans','Recommendations and action plans')}
        </section>
      </> : <section className="stack" aria-labelledby="draft-activities">
        <div className="report-draft-toolbar">
          <h3 id="draft-activities">Detailed activities</h3>
          <Button size="small" onClick={()=>set('activities',[...content.activities,emptyActivity()])} disabled={content.activities.length>=365}><Plus size={15}/> Add activity</Button>
        </div>
        <p className="muted">The Word download adds visible tasks, Office report records you can access, and blank rows for working days without entries. Add your own activities below.</p>
        {content.activities.map((row,index)=><fieldset className="form-grid draft-row draft-activity" key={index}>
          <legend>Activity {index+1}</legend>
          <Field label="Activity date"><input type="date" value={row.date}
            onChange={event=>set('activities',content.activities.map((item,i)=>i===index ? {...item,date:event.target.value} : item))}/></Field>
          <Field label="Activity"><textarea rows={2} maxLength={6000} value={row.activity}
            onChange={event=>set('activities',content.activities.map((item,i)=>i===index ? {...item,activity:event.target.value} : item))}/></Field>
          <Button size="small" className="draft-remove" aria-label={'Remove activity '+(index+1)}
            onClick={()=>set('activities',content.activities.filter((_,i)=>i!==index))}><Trash2 size={14}/> Remove activity</Button>
        </fieldset>)}
      </section>}
      </fieldset>
      {report && report.status!=='draft' && <AccomplishmentHistory ownerId={user.id} viewerId={user.id} period={period}/>}
    </div>
    {confirmSubmit && <Dialog title={returned ? 'Resubmit accomplishment report' : 'Submit accomplishment report'} close={()=>{if (!submit.isPending) setConfirmSubmit(false)}}>
      <p>Submitting makes the saved report read-only. You can still download both Word annexes.</p>
      <ErrorText issue={submit.error}/>
      <div className="dialog-actions">
        <Button onClick={()=>setConfirmSubmit(false)} disabled={submit.isPending}>{returned ? 'Keep editing' : 'Keep draft'}</Button>
        <Button variant="primary" onClick={()=>submit.mutate()} disabled={!canSubmit}>Confirm submission</Button>
      </div>
    </Dialog>}
  </Card>
}

function ReviewerAssignment({report,period,onAssigned}:{
  report:SavedAccomplishment;period:ReportPeriod;onAssigned:(record:SavedAccomplishment)=>void
}) {
  const [selected,setSelected]=useState(report.reviewer_id ?? '')
  const directory=useDirectory()
  const reviewers=useQuery({
    queryKey:['accomplishment-reviewers'],enabled:report.status==='submitted',
    queryFn:()=>rpc<Person[]>('accomplishment_reviewers'),
  })
  const assign=useMutation({
    mutationFn:()=>rpc<SavedAccomplishment>('assign_accomplishment_reviewer',{
      ...period,assigned_reviewer:selected,expected_revision:report.revision,
    }),
    onSuccess:onAssigned,
  })
  const reviewer=directory.data?.find(person=>person.id===report.reviewer_id)
  return <div className="stack">
    <p><strong>Assigned reviewer</strong> {reviewer?.full_name ?? (report.reviewer_id ? 'Reviewer unavailable' : 'Unassigned')}</p>
    {report.status==='submitted' && (reviewers.isPending ? <Busy/> : reviewers.data?.length ? <form className="compact-form"
      onSubmit={event=>{event.preventDefault();assign.mutate()}}>
      <Field label="Choose report reviewer"><select value={selected} onChange={event=>setSelected(event.target.value)} disabled={assign.isPending}>
        <option value="">Select a reviewer</option>
        {reviewers.data.map(person=><option value={person.id} key={person.id}>{person.full_name}</option>)}
      </select></Field>
      <Button type="submit" disabled={assign.isPending || selected===report.reviewer_id || !reviewers.data.some(person=>person.id===selected)}>
        Assign reviewer
      </Button>
    </form> : reviewers.isSuccess && <p className="muted">No eligible reviewers are available.</p>)}
    <ErrorText issue={assign.error || reviewers.error || directory.error}/>
  </div>
}
