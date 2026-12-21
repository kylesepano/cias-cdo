import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { db, now, pretty, rpc, useAction, values } from '../data'
import { Busy, Button, Empty, ErrorText, Field } from '../ui/controls'
import { PaginatedRows } from '../ui/Pagination'

export type Equipment={id:string;item_id:string;serial_number:string|null;assigned_to:string|null;updated_at:string;returned_at:string|null;condition:'working'|'for_repair';last_maintained_on:string|null;next_maintenance_on:string|null}
export const conditionLabels:Record<string,string>={working:'Working',for_repair:'For repair',returned:'Returned'}
const eventLabels:Record<string,string>={baseline:'Starting record',registered:'Registered',inspection:'Inspection',maintenance:'Maintenance completed',returned:'Returned'}
type Entry={id:string;event_type:string;event_date:string;condition_before:string|null;condition_after:string;last_maintained_on:string|null;next_maintenance_on:string|null;notes:string;actor_name:string;created_at:string}
export function EquipmentCondition({unit}:{unit:Equipment}) {
  const status=unit.returned_at ? 'returned' : unit.condition
  const due=!unit.returned_at && unit.next_maintenance_on && unit.next_maintenance_on<=now().toISODate()!
  return <div className="equipment-condition"><span className={'inventory-status '+(status==='for_repair' ? 'low' : status==='returned' ? 'empty' : 'available')}>{conditionLabels[status]}</span>
    {unit.last_maintained_on && <small>Last maintained: {pretty(unit.last_maintained_on)}</small>}
    {unit.next_maintenance_on && <small className={due ? 'equipment-due' : ''}>Next maintenance: {pretty(unit.next_maintenance_on)}{due ? ' · Due' : ''}</small>}
  </div>
}
export function EquipmentMaintenance({unit,editable}:{unit:Equipment;editable:boolean}) {
  const [form,setForm]=useState<'inspection'|'maintenance'|null>(null)
  const [condition,setCondition]=useState(unit.condition)
  const history=useQuery({queryKey:['equipment-history',unit.id],queryFn:()=>pages<Entry>((a,b)=>db.from('inventory_equipment_history').select('*').eq('equipment_id',unit.id).order('created_at',{ascending:false}).order('id').range(a,b))})
  const save=useAction((data:Record<string,string>)=>rpc('record_equipment_maintenance',{
    target:unit.id,entry_type:form,equipment_condition:condition,effective_date:data.date,next_due:data.next_due || null,
    entry_notes:data.notes,expected_updated_at:unit.updated_at,
  }),['inventory-equipment','equipment-history'],()=>setForm(null))
  function open(kind:'inspection'|'maintenance'){save.reset();setCondition(unit.condition);setForm(kind)}
  return <div className="stack">
    <div><strong>{unit.serial_number || 'No serial number'}</strong><EquipmentCondition unit={unit}/></div>
    {form ? <form className="form-grid" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
      <h3 className="wide">{form==='maintenance' ? 'Record completed maintenance' : 'Record condition inspection'}</h3>
      <Field label="Condition"><select aria-label="Equipment condition" value={condition} onChange={event=>setCondition(event.target.value as Equipment['condition'])}><option value="working">Working</option><option value="for_repair">For repair</option></select></Field>
      <Field label={form==='maintenance' ? 'Maintenance date' : 'Inspection date'}><input name="date" aria-label="Equipment entry date" type="date" required min={unit.last_maintained_on ?? undefined} max={now().toISODate()!} defaultValue={now().toISODate()!}/></Field>
      <Field label="Next maintenance date (optional)" wide><input name="next_due" aria-label="Next maintenance date" type="date" defaultValue={form==='maintenance' && unit.next_maintenance_on && unit.next_maintenance_on<now().toISODate()! ? '' : unit.next_maintenance_on ?? ''}/></Field>
      <p className="muted wide">Leave the next date blank to clear the schedule. Inspections update condition and scheduling; completed maintenance also records the last service date.</p>
      <Field label={form==='maintenance' ? 'Work performed / remarks' : 'Condition notes / reason'} wide><textarea name="notes" aria-label="Equipment entry notes" rows={3} required maxLength={2000}/></Field>
      <ErrorText issue={save.error}/><div className="dialog-actions wide"><Button disabled={save.isPending} onClick={()=>setForm(null)}>Cancel entry</Button><Button type="submit" variant="primary" disabled={save.isPending}>Save entry</Button></div>
    </form> : <>
      {editable && !unit.returned_at && <div className="actions"><Button onClick={()=>open('inspection')}>Record inspection</Button><Button onClick={()=>open('maintenance')}>Record maintenance</Button></div>}
      <div><h3>Condition &amp; maintenance history</h3><p className="muted">Entries follow recording order. Existing equipment starts with a default working condition; confirm it through an inspection.</p></div>
      <ErrorText issue={history.error}/>
      {history.isPending ? <Busy/> : history.isSuccess && (history.data.length ? <PaginatedRows rows={history.data} label="Equipment history">{rows=><ol className="equipment-history">{rows.map(entry=><li key={entry.id}>
        <div className="actions"><strong>{eventLabels[entry.event_type]}</strong><span className="inventory-status">{conditionLabels[entry.condition_after]}</span></div>
        <small>{pretty(entry.event_date)} · {entry.actor_name}</small>
        {entry.condition_before && entry.condition_before!==entry.condition_after && <small>{conditionLabels[entry.condition_before]} → {conditionLabels[entry.condition_after]}</small>}
        <p>{entry.notes}</p>
        {entry.next_maintenance_on && <small>Next maintenance: {pretty(entry.next_maintenance_on)}</small>}
        <small>Recorded {new Date(entry.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} PHT</small>
      </li>)}</ol>}</PaginatedRows> : <Empty title="No equipment history yet"/>)}
    </>}
  </div>
}
