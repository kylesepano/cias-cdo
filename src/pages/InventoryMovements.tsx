import { useQuery } from '@tanstack/react-query'
import { Download, History } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { db, downloadCsv, now, rpc, useAction, useDirectory, values } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field } from '../ui/controls'
import { PaginatedRows } from '../ui/Pagination'

export type StockItem={id:string;name:string;unit:string;quantity:number;updated_at:string}
export type StockKind='in'|'out'|'adjustment'
const labels:Record<string,string>={opening:'Opening balance',in:'Stock in',out:'Stock out',adjustment:'Adjustment'}
const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:2})
export const movementKeys=['inventory-items','inventory-movements']

export function StockTransaction({item,initialKind,close}:{item:StockItem;initialKind:StockKind;close:()=>void}) {
  const [kind,setKind]=useState<StockKind>(initialKind)
  const [amount,setAmount]=useState(initialKind==='adjustment' ? String(item.quantity) : '1')
  const people=useDirectory()
  const save=useAction((data:Record<string,string>)=>rpc('record_inventory_movement',{
    target:item.id,movement_kind:kind,amount:Number(data.amount),effective_date:data.date,
    movement_source:data.source || '',recipient:kind==='out' ? data.recipient : null,
    movement_reason:data.reason,expected_updated_at:item.updated_at,
  }),movementKeys,close)
  const balance=kind==='in' ? Number(item.quantity)+Number(amount) : kind==='out' ? Number(item.quantity)-Number(amount) : Number(amount)
  return <Dialog title={labels[kind]+' · '+item.name} close={()=>{if(!save.isPending)close()}}>
    <form className="form-grid" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
      <p className="muted wide">Current balance: <strong>{format.format(item.quantity)} {item.unit}</strong>. Every stock change records who made it and why.</p>
      <Field label="Transaction type"><select aria-label="Transaction type" value={kind} disabled={save.isPending} onChange={event=>{const next=event.target.value as StockKind;setKind(next);setAmount(next==='adjustment' ? String(item.quantity) : '1');save.reset()}}>
        <option value="in">Stock in</option><option value="out">Stock out</option><option value="adjustment">Adjustment</option>
      </select></Field>
      <Field label="Transaction date"><input name="date" aria-label="Transaction date" type="date" required max={now().toISODate()!} defaultValue={now().toISODate()!}/></Field>
      <Field label={kind==='adjustment' ? 'Corrected balance' : 'Quantity'}><input name="amount" aria-label={kind==='adjustment' ? 'Corrected balance' : 'Quantity'} type="number" step="0.01" min={kind==='adjustment' ? 0 : .01}
        max={kind==='out' ? item.quantity : 9999999999.99} required value={amount} onChange={event=>setAmount(event.target.value)}/></Field>
      <div className="inventory-balance-preview"><small>Balance after transaction</small><strong>{Number.isFinite(balance) ? format.format(balance) : '—'} {item.unit}</strong></div>
      {kind==='in' && <Field label="Supplier or source" wide><input name="source" aria-label="Supplier or source" required maxLength={200}/></Field>}
      {kind==='out' && <Field label="Receiving employee" wide><select name="recipient" aria-label="Receiving employee" required defaultValue=""><option value="" disabled>Select employee</option>{people.data?.map(person=><option value={person.id} key={person.id}>{person.full_name}</option>)}</select></Field>}
      <Field label={kind==='adjustment' ? 'Reason for correction' : 'Purpose / remarks'} wide><textarea name="reason" aria-label="Transaction reason" required maxLength={1000} rows={3}/></Field>
      <ErrorText issue={save.error || (kind==='out' && people.error)}/>
      <div className="dialog-actions wide"><Button disabled={save.isPending} onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={save.isPending || balance<0 || (kind==='out' && !people.isSuccess)}>Record transaction</Button></div>
    </form>
  </Dialog>
}

type Movement={id:string;item_id:string;item_name:string;category_id:string;category_name:string;unit:string;kind:string;quantity_change:number;balance_before:number;balance_after:number;movement_date:string;created_at:string;actor_name:string;recipient_name:string;source:string;reason:string}
export function StockHistory({categories}:{categories:{id:string;name:string}[]}) {
  const [from,setFrom]=useState('')
  const [through,setThrough]=useState('')
  const [category,setCategory]=useState('')
  const [categoryLabel,setCategoryLabel]=useState('')
  const [kind,setKind]=useState('')
  const valid=!from || !through || from<=through
  const history=useQuery({queryKey:['inventory-movements',from,through,category,kind],enabled:valid,queryFn:()=>pages<Movement>((a,b)=>{
    let query=db.from('inventory_movements').select('*').order('movement_date',{ascending:false}).order('created_at',{ascending:false}).order('id').range(a,b)
    if(from)query=query.gte('movement_date',from)
    if(through)query=query.lte('movement_date',through)
    if(category)query=query.eq('category_id',category)
    if(kind)query=query.eq('kind',kind)
    return query
  })})
  // Include snapshot categories retained after category deletion.
  const categoryOptions=new Map(categories.map(c=>[c.id,c.name]))
  if(category && !categoryOptions.has(category))categoryOptions.set(category,categoryLabel)
  for(const row of history.data ?? [])if(!categoryOptions.has(row.category_id))categoryOptions.set(row.category_id,row.category_name+' (previous category)')
  return <Card title="Stock movement history" description="Receipts, issues, and corrections. Balances follow recording order; transaction dates may be backdated." icon={History}
    action={<Button size="small" disabled={!valid || history.isFetching || history.isError || !history.data?.length} onClick={()=>downloadCsv(history.data!.map(row=>({
      'Transaction date':row.movement_date,'Recorded at (PHT)':new Date(row.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}),
      Item:row.item_name,Category:row.category_name,Type:labels[row.kind],Change:row.quantity_change,Unit:row.unit,'Balance before':row.balance_before,'Balance after':row.balance_after,
      Source:row.source,Recipient:row.recipient_name,Reason:row.reason,'Recorded by':row.actor_name,
    })),'cias-stock-movements.csv')}><Download size={14}/> Export CSV</Button>}>
    <div className="inventory-filterbar">
      <Field label="From"><input type="date" aria-label="Movements from" value={from} onChange={event=>setFrom(event.target.value)}/></Field>
      <Field label="Through"><input type="date" aria-label="Movements through" value={through} onChange={event=>setThrough(event.target.value)}/></Field>
      <Field label="Category"><select aria-label="Movement category" value={category} onChange={event=>{setCategory(event.target.value);setCategoryLabel(event.target.selectedOptions[0].text)}}><option value="">All categories</option>{[...categoryOptions].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></Field>
      <Field label="Transaction"><select aria-label="Movement type" value={kind} onChange={event=>setKind(event.target.value)}><option value="">All transactions</option>{Object.entries(labels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
      {(from||through||category||kind) && <Button size="small" onClick={()=>{setFrom('');setThrough('');setCategory('');setKind('')}}>Clear history filters</Button>}
    </div>
    {!valid ? <p role="alert" className="error">The end date must be on or after the start date.</p> : <><ErrorText issue={history.error}/>{history.isPending ? <Busy/> : history.isSuccess && (history.data.length ? <PaginatedRows key={[from,through,category,kind].join('|')} rows={history.data} label="Stock movements">{rows=><div className="inventory-table-scroll" role="region" aria-label="Stock movements" tabIndex={0}>
      <table className="inventory-table"><thead><tr><th>Date / recorded by</th><th>Item / category</th><th>Transaction</th><th>Change</th><th>Before → after</th><th>Source / recipient</th><th>Reason</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}>
        <td>{row.movement_date}<small>{row.actor_name}</small><small>Recorded {new Date(row.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</small></td>
        <td><strong>{row.item_name}</strong><small>{row.category_name}</small></td><td>{labels[row.kind]}</td>
        <td>{Number(row.quantity_change)>0 ? '+' : ''}{format.format(row.quantity_change)} {row.unit}</td><td>{format.format(row.balance_before)} → {format.format(row.balance_after)}</td>
        <td>{row.source || row.recipient_name || '—'}</td><td className="inventory-table-notes">{row.reason}</td>
      </tr>)}</tbody></table>
    </div>}</PaginatedRows> : <Empty title="No stock movements for these filters"/>)}</>}
  </Card>
}
