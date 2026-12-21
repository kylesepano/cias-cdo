import { useQuery } from '@tanstack/react-query'
import { Download, FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { db, day, downloadCsv, pretty } from '../data'
import { Busy, Button, Card, Empty, ErrorText, Field } from '../ui/controls'
import { PaginatedRows } from '../ui/Pagination'
import { conditionLabels, type Equipment } from './EquipmentMaintenance'

type Item={id:string;name:string;category_id:string;description:string;remarks:string}
type Category={id:string;name:string}
type Person={id:string;full_name:string}
type Entry={id:string;equipment_id:string;item_id:string;item_name:string;serial_number:string|null;event_type:string;event_date:string;condition_before:string|null;condition_after:string;last_maintained_on:string|null;next_maintenance_on:string|null;notes:string;actor_name:string;created_at:string}
const events:Record<string,string>={baseline:'Starting record',registered:'Registered',inspection:'Inspection',maintenance:'Maintenance completed',returned:'Returned'}
const dateFields={next_maintenance_on:'Next maintenance date',last_maintained_on:'Last maintenance date',returned_at:'Return date'} as const
const unavailable='unavailable'

export function EquipmentReports({units,items,categories,people,ready}:{units:Equipment[];items:Item[];categories:Category[];people:Person[];ready:boolean}) {
  const [report,setReport]=useState<'register'|'history'>('register')
  const [category,setCategory]=useState('')
  const [from,setFrom]=useState('')
  const [through,setThrough]=useState('')
  const [dateField,setDateField]=useState<keyof typeof dateFields>('next_maintenance_on')
  const [status,setStatus]=useState('all')
  const [event,setEvent]=useState('')
  const [search,setSearch]=useState('')
  const valid=!from || !through || from<=through
  const history=useQuery({queryKey:['equipment-history','report',from,through,event],enabled:ready && valid && report==='history',queryFn:()=>pages<Entry>((a,b)=>{
    let query=db.from('inventory_equipment_history').select('*').order('event_date',{ascending:false}).order('created_at',{ascending:false}).order('id').range(a,b)
    if(from)query=query.gte('event_date',from)
    if(through)query=query.lte('event_date',through)
    if(event)query=query.eq('event_type',event)
    return query
  })})
  const itemMap=new Map(items.map(item=>[item.id,item]))
  const categoryMap=new Map(categories.map(value=>[value.id,value.name]))
  const employeeMap=new Map(people.map(person=>[person.id,person.full_name]))
  const categoryId=(id:string)=>itemMap.get(id)?.category_id ?? unavailable
  const categoryName=(id:string)=>categoryMap.get(categoryId(id)) ?? 'Unavailable / deleted item'
  const employee=(id:string|null)=>id ? employeeMap.get(id) ?? 'Employee unavailable' : 'Unassigned'
  const condition=(unit:Equipment)=>unit.returned_at ? 'returned' : unit.condition
  const query=search.trim().toLowerCase()
  const matches=(texts:(string|null|undefined)[])=>texts.some(text=>text?.toLowerCase().includes(query))
  const register=valid ? units.filter(unit=>{
    const item=itemMap.get(unit.item_id)
    const date=unit[dateField] ? (dateField==='returned_at' ? day(unit.returned_at!).toISODate() : unit[dateField]) : null
    return (!category || categoryId(unit.item_id)===category) &&
      (status==='all' || (status==='active' ? !unit.returned_at : condition(unit)===status)) &&
      (!from && !through || Boolean(date && (!from || date>=from) && (!through || date<=through))) &&
      matches([item?.name,unit.serial_number,employee(unit.assigned_to),item?.description,item?.remarks])
  }) : []
  const entries=valid ? (history.data ?? []).filter(entry=>(!category || categoryId(entry.item_id)===category) &&
    matches([entry.item_name,entry.serial_number,entry.notes,entry.actor_name])) : []
  const rows=report==='register' ? register : entries
  const exportReady=ready && valid && rows.length>0 && (report==='register' || history.isSuccess && !history.isFetching)
  const label=report==='register' ? 'Equipment register' : 'Maintenance history'
  function exportReport() {
    if(!exportReady)return
    if(report==='register')downloadCsv(register.map(unit=>{
      const item=itemMap.get(unit.item_id)
      return {'Equipment ID':unit.id,Item:item?.name ?? 'Unavailable item','Current category':categoryName(unit.item_id),Serial:unit.serial_number ?? '',
        'Assigned to':employee(unit.assigned_to),Condition:conditionLabels[condition(unit)],'Last maintenance date':unit.last_maintained_on ?? '',
        'Next maintenance date':unit.next_maintenance_on ?? '', 'Return date (PHT)':unit.returned_at ? day(unit.returned_at).toISODate() : '',
        Description:item?.description ?? '',Remarks:item?.remarks ?? ''}
    }),'cias-equipment-register.csv')
    else downloadCsv(entries.map(entry=>({'Equipment ID':entry.equipment_id,'Event date':entry.event_date,Item:entry.item_name,
      'Current category':categoryName(entry.item_id),Serial:entry.serial_number ?? '',Event:events[entry.event_type],
      'Condition before':entry.condition_before ? conditionLabels[entry.condition_before] : '', 'Condition after':conditionLabels[entry.condition_after],
      'Last maintenance date':entry.last_maintained_on ?? '', 'Next maintenance date':entry.next_maintenance_on ?? '',
      Notes:entry.notes,'Recorded by':entry.actor_name,'Recorded at (PHT)':day(entry.created_at).toFormat('yyyy-MM-dd HH:mm:ss'),
    })),'cias-equipment-maintenance-history.csv')
  }
  return <Card title="Equipment reports" icon={FileSpreadsheet} description="Export all matching records across every page. Dates use Philippine time."
    action={<Button size="small" disabled={!exportReady} onClick={exportReport}><Download size={14}/> Export CSV</Button>}>
    <div className="segmented inventory-report-tabs" role="group" aria-label="Equipment report type">
      <button type="button" aria-pressed={report==='register'} onClick={()=>setReport('register')}>Equipment register</button>
      <button type="button" aria-pressed={report==='history'} onClick={()=>setReport('history')}>Maintenance history</button>
    </div>
    <div className="inventory-filterbar">
      <Field label="Search"><input type="search" aria-label="Search equipment reports" value={search} placeholder={report==='register' ? 'Item, serial, employee, notes' : 'Item, serial, actor, notes'} onChange={e=>setSearch(e.target.value)}/></Field>
      <Field label="Current category"><select aria-label="Report category" value={category} onChange={e=>setCategory(e.target.value)}><option value="">All categories</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}<option value={unavailable}>Unavailable / deleted item</option></select></Field>
      {report==='register' ? <>
        <Field label="Condition"><select aria-label="Report condition" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Active and returned</option><option value="active">Active only</option><option value="working">Working (active)</option><option value="for_repair">For repair (active)</option><option value="returned">Returned</option></select></Field>
        <Field label="Date filter applies to"><select aria-label="Register date field" value={dateField} onChange={e=>setDateField(e.target.value as typeof dateField)}>{Object.entries(dateFields).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></Field>
      </> : <Field label="Event"><select aria-label="Report event" value={event} onChange={e=>setEvent(e.target.value)}><option value="">All events</option>{Object.entries(events).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></Field>}
      <Field label="From"><input type="date" aria-label="Reports from" value={from} onChange={e=>setFrom(e.target.value)}/></Field>
      <Field label="Through"><input type="date" aria-label="Reports through" value={through} onChange={e=>setThrough(e.target.value)}/></Field>
      {(category||from||through||status!=='all'||event||search) && <Button size="small" onClick={()=>{setCategory('');setFrom('');setThrough('');setStatus('all');setEvent('');setSearch('');setDateField('next_maintenance_on')}}>Clear report filters</Button>}
    </div>
    <p className="muted inventory-report-note">{report==='register' ? 'One row per equipment unit. Undated units are included unless a date range is set; then only the selected date field is used.' : 'Dates filter the event date. Item names, serials, notes, and actors are saved snapshots. Category refers to the item’s current category; it is unavailable if the source item was deleted.'}</p>
    {!valid ? <p role="alert" className="error">The end date must be on or after the start date.</p> : !ready ? <p className="muted">Waiting for inventory and employee data. Export is unavailable until all required data loads.</p> : report==='history' ? <>
      <ErrorText issue={history.error}/>{history.isPending ? <Busy/> : history.isSuccess && (entries.length ? <>
        <p className="muted" role="status">{entries.length} matching history {entries.length===1 ? 'record' : 'records'}</p>
        <PaginatedRows key={[category,from,through,event,query].join('|')} rows={entries} label="Maintenance report">{page=><div className="inventory-table-scroll" role="region" aria-label="Maintenance report" tabIndex={0}>
          <table className="inventory-table"><thead><tr><th>Event date / recorded by</th><th>Item / serial</th><th>Current category</th><th>Event / condition</th><th>Service dates</th><th>Notes</th></tr></thead><tbody>{page.map(entry=><tr key={entry.id}>
            <td>{pretty(entry.event_date)}<small>{entry.actor_name}</small><small>Recorded {day(entry.created_at).toFormat('MMM d, yyyy HH:mm')} PHT</small></td>
            <td><strong>{entry.item_name}</strong><small>{entry.serial_number || 'No serial number'}</small></td><td>{categoryName(entry.item_id)}</td>
            <td>{events[entry.event_type]}<small>{entry.condition_before ? conditionLabels[entry.condition_before]+' → ' : ''}{conditionLabels[entry.condition_after]}</small></td>
            <td><small>Last: {entry.last_maintained_on ? pretty(entry.last_maintained_on) : 'Not recorded'}</small><small>Next: {entry.next_maintenance_on ? pretty(entry.next_maintenance_on) : 'Not scheduled'}</small></td>
            <td className="inventory-table-notes">{entry.notes}</td>
          </tr>)}</tbody></table>
        </div>}</PaginatedRows>
      </> : <Empty title="No maintenance records match your filters"/>)}</> : register.length ? <>
      <p className="muted" role="status">{register.length} matching equipment {register.length===1 ? 'unit' : 'units'}</p>
      <PaginatedRows key={[category,from,through,dateField,status,query].join('|')} rows={register} label="Equipment register">{page=><div className="inventory-table-scroll" role="region" aria-label="Equipment register report" tabIndex={0}>
        <table className="inventory-table"><thead><tr><th>Item / serial</th><th>Current category</th><th>Assigned to</th><th>Condition</th><th>Maintenance dates</th><th>Returned</th><th>Description / remarks</th></tr></thead><tbody>{page.map(unit=>{
          const item=itemMap.get(unit.item_id)
          return <tr key={unit.id}><td><strong>{item?.name ?? 'Unavailable item'}</strong><small>{unit.serial_number || 'No serial number'}</small></td><td>{categoryName(unit.item_id)}</td><td>{employee(unit.assigned_to)}</td>
            <td><span className={'inventory-status '+(condition(unit)==='for_repair' ? 'low' : condition(unit)==='returned' ? 'empty' : 'available')}>{conditionLabels[condition(unit)]}</span></td>
            <td><small>Last: {unit.last_maintained_on ? pretty(unit.last_maintained_on) : 'Not recorded'}</small><small>Next: {unit.next_maintenance_on ? pretty(unit.next_maintenance_on) : 'Not scheduled'}</small></td>
            <td>{unit.returned_at ? pretty(unit.returned_at) : 'Active'}</td><td className="inventory-table-notes">{item?.description || '—'}{item?.remarks && <small>{item.remarks}</small>}</td></tr>
        })}</tbody></table>
      </div>}</PaginatedRows>
    </> : <Empty title="No equipment matches your filters"/>}
    <p className="muted inventory-report-note">{label} exports follow the selected filters. Earlier maintenance before tracking began cannot be reconstructed.</p>
  </Card>
}
