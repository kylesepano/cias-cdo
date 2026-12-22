import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { db, day, downloadCsv, now, pretty } from '../data'
import { Busy, Button, Empty, ErrorText, Field } from '../ui/controls'
import { PaginatedRows } from '../ui/Pagination'

type Issue={id:string;item_id:string;item_name:string;category_id:string;category_name:string;unit:string;quantity_change:number;balance_before:number;balance_after:number;movement_date:string;recipient_id:string|null;recipient_name:string;reason:string;actor_name:string;created_at:string}
const unknown='unrecorded'
const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:2})
const recipientName=(issue:Issue)=>issue.recipient_name || 'Recipient not recorded'

export function SupplyIssuanceReport({ready}:{ready:boolean}) {
  const [from,setFrom]=useState(now().startOf('month').toISODate()!)
  const [through,setThrough]=useState(now().toISODate()!)
  const [recipient,setRecipient]=useState('')
  const [recipientLabel,setRecipientLabel]=useState('')
  const [category,setCategory]=useState('')
  const [categoryLabel,setCategoryLabel]=useState('')
  const [search,setSearch]=useState('')
  const valid=(!from || day(from).isValid) && (!through || day(through).isValid) && (!from || !through || from<=through)
  const issues=useQuery({queryKey:['inventory-movements','employee-issuance',from,through],enabled:ready && valid,queryFn:()=>pages<Issue>((a,b)=>{
    let query=db.from('inventory_movements').select('id,item_id,item_name,category_id,category_name,unit,quantity_change,balance_before,balance_after,movement_date,recipient_id,recipient_name,reason,actor_name,created_at')
      .eq('kind','out').order('movement_date',{ascending:false}).order('created_at',{ascending:false}).order('id').range(a,b)
    if(from)query=query.gte('movement_date',from)
    if(through)query=query.lte('movement_date',through)
    return query
  })})
  // Options come from retained ledger snapshots, including inactive/deleted recipients/categories.
  const recipientOptions=new Map<string,string>()
  const categoryOptions=new Map<string,string>()
  const latest=[...(issues.data ?? [])].sort((a,b)=>b.created_at.localeCompare(a.created_at)||a.id.localeCompare(b.id))
  for(const issue of latest){
    const id=issue.recipient_id ?? unknown
    if(!recipientOptions.has(id))recipientOptions.set(id,recipientName(issue))
    if(!categoryOptions.has(issue.category_id))categoryOptions.set(issue.category_id,issue.category_name)
  }
  if(recipient && !recipientOptions.has(recipient))recipientOptions.set(recipient,recipientLabel)
  if(category && !categoryOptions.has(category))categoryOptions.set(category,categoryLabel)
  const query=search.trim().toLowerCase()
  const rows=(issues.data ?? []).filter(issue=>(!recipient || (issue.recipient_id ?? unknown)===recipient) && (!category || issue.category_id===category) &&
    [issue.item_name,issue.category_name,issue.recipient_name,issue.reason,issue.actor_name,issue.unit].some(value=>value.toLowerCase().includes(query)))
  const exportReady=ready && valid && issues.isSuccess && !issues.isFetching && rows.length>0
  function exportReport(){
    if(!exportReady)return
    downloadCsv(rows.map(issue=>({'Issue ID':issue.id,'Issue date':issue.movement_date,'Recipient ID':issue.recipient_id ?? '',Recipient:recipientName(issue),
      'Item ID':issue.item_id,Item:issue.item_name,'Recorded category ID':issue.category_id,'Recorded category':issue.category_name,
      'Quantity issued':-Number(issue.quantity_change),Unit:issue.unit,Purpose:issue.reason,'Issued by':issue.actor_name,
      'Balance before':issue.balance_before,'Balance after':issue.balance_after,'Recorded at (PHT)':day(issue.created_at).toFormat('yyyy-MM-dd HH:mm:ss'),
    })),'cias-employee-supply-issuance.csv')
  }
  return <div className="stack">
    <div className="actions inventory-category-heading"><div><h3>Employee supply issuance</h3><p className="muted">Supplies issued to employees, with recorded purposes and accountability.</p></div>
      <Button size="small" disabled={!exportReady} onClick={exportReport}><Download size={14}/> Export CSV</Button>
    </div>
    <div className="inventory-filterbar">
      <Field label="From"><input type="date" aria-label="Issuance from" value={from} onChange={e=>setFrom(e.target.value)}/></Field>
      <Field label="Through"><input type="date" aria-label="Issuance through" value={through} onChange={e=>setThrough(e.target.value)}/></Field>
      <Field label="Receiving employee"><select aria-label="Issuance recipient" value={recipient} onChange={e=>{setRecipient(e.target.value);setRecipientLabel(e.target.selectedOptions[0].text)}}>
        <option value="">All recipients</option>{[...recipientOptions].sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0])).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></Field>
      <Field label="Recorded category"><select aria-label="Issuance category" value={category} onChange={e=>{setCategory(e.target.value);setCategoryLabel(e.target.selectedOptions[0].text)}}>
        <option value="">All categories</option>{[...categoryOptions].sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0])).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></Field>
      <Field label="Supply, purpose, or issued by"><input type="search" aria-label="Search supply issuance" value={search} placeholder="Search recorded details" onChange={e=>setSearch(e.target.value)}/></Field>
      {(from||through||recipient||category||search) && <Button size="small" onClick={()=>{setFrom('');setThrough('');setRecipient('');setCategory('');setSearch('')}}>Clear issuance filters</Button>}
    </div>
    <p className="muted">Dates use the recorded issue date in Philippine time. Names, categories and purposes are saved snapshots; filters retain former employees and deleted supplies. Only stock-out transactions are included.</p>
    {!valid ? <p className="error" role="alert">The end date must be on or after the start date.</p> : !ready ? <p className="muted">Waiting for inventory data. Export is unavailable until required reads finish.</p> : <>
      <ErrorText issue={issues.error}/>{issues.isPending ? <Busy/> : issues.isSuccess && <>
        <div className="supply-summary-stats" aria-label="Issuance totals">
          <div><small>Issue transactions</small><strong>{rows.length}</strong></div>
          <div><small>Recorded recipients</small><strong>{new Set(rows.map(row=>row.recipient_id).filter(Boolean)).size}</strong></div>
          <div><small>Supply / unit combinations</small><strong>{new Set(rows.map(row=>JSON.stringify([row.item_id,row.unit]))).size}</strong></div>
        </div>
        {rows.length ? <PaginatedRows key={[from,through,recipient,category,query].join('|')} rows={rows} label="Employee issuance">{page=><div className="inventory-table-scroll" role="region" aria-label="Employee issuance report" tabIndex={0}>
          <table className="inventory-table"><thead><tr><th>Issue date</th><th>Receiving employee</th><th>Supply / recorded category</th><th>Quantity issued</th><th>Purpose</th><th>Issued by / recorded at</th><th>Before → after</th></tr></thead><tbody>{page.map(issue=><tr key={issue.id}>
            <td>{pretty(issue.movement_date)}</td><td>{recipientName(issue)}</td><td><strong>{issue.item_name}</strong><small>{issue.category_name}</small></td>
            <td>{format.format(-Number(issue.quantity_change))} {issue.unit}</td><td className="inventory-table-notes">{issue.reason}</td>
            <td>{issue.actor_name}<small>{day(issue.created_at).toFormat('MMM d, yyyy HH:mm')} PHT</small></td><td>{format.format(issue.balance_before)} → {format.format(issue.balance_after)}</td>
          </tr>)}</tbody></table>
        </div>}</PaginatedRows> : <Empty title="No issued supplies match your filters"/>}
      </>}
    </>}
    <p className="muted">CSV includes every matching page. Quantities remain in their recorded units; mixed units are not added together. Balances follow recording order, including backdated issues. Pre-tracking activity is unavailable.</p>
  </div>
}
