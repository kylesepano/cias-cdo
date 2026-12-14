import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { pages } from '../calendar-data'
import { can, db, now, pretty, rpc, useAction, values, type Profile } from '../data'
import { Busy, Button, Empty, ErrorText, Field } from './controls'

type TrainingRecord = {
  id:string;kind:'training'|'certificate';title:string;provider:string;completed_on:string
  expires_on:string|null;reference_number:string;updated_at:string
}
const trainingKey='employee-training'
const pageSize=15

export function EmployeeTraining({employeeId,viewer}:{employeeId:string;viewer:Profile}) {
  const editable=can(viewer,'directory:edit')
  const allowed=employeeId===viewer.id || editable
  const [filter,setFilter]=useState('')
  const [limit,setLimit]=useState(pageSize)
  const [editing,setEditing]=useState<TrainingRecord|'new'|null>(null)
  const records=useQuery({
    queryKey:[trainingKey,viewer.id,employeeId],enabled:allowed,
    queryFn:()=>pages<TrainingRecord>((first,last)=>db.from('employee_training_records')
      .select('id,kind,title,provider,completed_on,expires_on,reference_number,updated_at')
      .eq('employee_id',employeeId).order('completed_on',{ascending:false}).order('id').range(first,last)),
  })
  if (!allowed) return <Empty title="Training records are available to the employee and directory editors"/>
  if (editing && editable) return <TrainingEditor employeeId={employeeId} item={editing==='new' ? null : editing} close={()=>setEditing(null)}/>
  const rows=(records.data ?? []).filter(item=>!filter || item.kind===filter)
  const today=now().toISODate()!
  return <section className="stack" aria-label="Training and certificates">
    <div className="actions">
      <select aria-label="Training record type" value={filter} onChange={event=>{setFilter(event.target.value);setLimit(pageSize)}}>
        <option value="">All records</option><option value="training">Training</option><option value="certificate">Certificates</option>
      </select>
      {editable && <Button variant="primary" onClick={()=>setEditing('new')}>Add training record</Button>}
    </div>
    <ErrorText issue={records.error}/>
    {records.isPending ? <Busy/> : records.isSuccess && (rows.length ? <>
      <ul className="simple-list">{rows.slice(0,limit).map(item=><li key={item.id}>
        <div><strong>{item.title}</strong>
          <small>{item.kind==='certificate' ? 'Issued ' : 'Completed '}{pretty(item.completed_on)}{item.provider && ' / '+item.provider}</small>
          {item.reference_number && <small>Certificate reference {item.reference_number}</small>}
          {item.expires_on && <small>Expires {pretty(item.expires_on)}</small>}
        </div>
        <span className={'badge '+(item.expires_on && item.expires_on<today ? 'declined' : '')}>
          {item.expires_on && item.expires_on<today ? 'Expired' : item.kind==='certificate' ? 'Certificate' : 'Training'}</span>
        {editable && <Button size="small" aria-label={'Edit '+item.title} onClick={()=>setEditing(item)}>Edit</Button>}
      </li>)}</ul>
      {rows.length>limit && <Button onClick={()=>setLimit(limit+pageSize)}>Show more records</Button>}
    </> : <Empty title="No training or certificate records"/>)}
  </section>
}

function TrainingEditor({employeeId,item,close}:{employeeId:string;item:TrainingRecord|null;close:()=>void}) {
  const [kind,setKind]=useState(item?.kind ?? 'training')
  const [confirm,setConfirm]=useState(false)
  const save=useAction((input:{data:Record<string,string>;archive:boolean})=>rpc('save_employee_training_record',{
    employee:employeeId,target:item?.id ?? null,expected_updated_at:item?.updated_at ?? null,...input,
  }),[trainingKey],close)
  return <form className="form-grid" onSubmit={event=>{event.preventDefault();save.mutate({data:values(event.currentTarget),archive:false})}}>
    <h3 className="wide">{item ? 'Edit training record' : 'New training record'}</h3>
    <Field label="Record type" wide><select name="kind" aria-label="Record type" value={kind} onChange={event=>setKind(event.target.value as TrainingRecord['kind'])}>
      <option value="training">Training</option><option value="certificate">Certificate</option>
    </select></Field>
    <Field label="Title" wide><input name="title" required maxLength={160} defaultValue={item?.title}/></Field>
    <Field label="Provider or issuer" wide><input name="provider" maxLength={160} defaultValue={item?.provider}/></Field>
    <Field label={kind==='certificate' ? 'Issue date' : 'Completion date'}><input name="completed_on" type="date" required defaultValue={item?.completed_on}/></Field>
    {kind==='certificate' && <>
      <Field label="Expiry date (optional)"><input name="expires_on" type="date" defaultValue={item?.expires_on ?? ''}/></Field>
      <Field label="Certificate reference (optional)" wide><input name="reference_number" maxLength={120} defaultValue={item?.reference_number}/></Field>
    </>}
    <ErrorText issue={save.error}/>
    {confirm ? <div className="dialog-actions wide">
      <p>This record will be removed from the employee profile.</p>
      <Button onClick={()=>setConfirm(false)} disabled={save.isPending}>Keep record</Button>
      <Button variant="danger" onClick={()=>save.mutate({data:{},archive:true})} disabled={save.isPending}>Confirm archive</Button>
    </div> : <div className="dialog-actions wide">
      <Button onClick={close} disabled={save.isPending}>Back to records</Button>
      {item && <Button variant="danger" onClick={()=>setConfirm(true)} disabled={save.isPending}>Archive record</Button>}
      <Button variant="primary" type="submit" disabled={save.isPending}>Save record</Button>
    </div>}
  </form>
}
