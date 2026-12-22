import { useQuery } from '@tanstack/react-query'
import { BarChart3, Download } from 'lucide-react'
import { useState } from 'react'
import { pages } from '../calendar-data'
import { db, day, downloadCsv, now } from '../data'
import { consumptionSummary, reorderSummary, type StockMovement, type SupplyCategory, type SupplyRecord } from '../inventory-summary'
import { Busy, Button, Card, Empty, ErrorText, Field } from '../ui/controls'
import { PaginatedRows } from '../ui/Pagination'
import { SupplyIssuanceReport } from './SupplyIssuanceReport'
const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:2})

export function SupplySummary({items,categories,equipmentItems,ready}:{items:SupplyRecord[];categories:SupplyCategory[];equipmentItems:Set<string>;ready:boolean}) {
  const [view,setView]=useState<'consumption'|'planning'|'issuance'>('consumption')
  const [month,setMonth]=useState(now().toFormat('yyyy-MM'))
  const [category,setCategory]=useState('')
  const [categoryLabel,setCategoryLabel]=useState('')
  const [search,setSearch]=useState('')
  const [review,setReview]=useState('all')
  const start=day(month+'-01')
  const valid=/^\d{4}-\d{2}$/.test(month) && start.isValid && month<=now().toFormat('yyyy-MM')
  const movements=useQuery({queryKey:['inventory-movements','monthly-summary',month],enabled:ready && valid && view!=='issuance',queryFn:()=>pages<StockMovement>((a,b)=>db.from('inventory_movements')
    .select('id,item_id,item_name,category_id,category_name,unit,kind,quantity_change,created_at')
    .gte('movement_date',start.toISODate()!).lt('movement_date',start.plus({months:1}).toISODate()!).order('created_at').order('id').range(a,b))})
  const records=movements.data ?? []
  const query=search.trim().toLowerCase()
  const consumption=consumptionSummary(items,categories,equipmentItems,records).filter(row=>(!category||row.categoryId===category) && [row.name,row.unit,row.categoryName].some(text=>text.toLowerCase().includes(query)))
  const planning=reorderSummary(items,categories,equipmentItems,records).filter(row=>(!category||row.categoryId===category) &&
    (review==='all' || (review==='reorder' ? row.needsReorder : row.threshold==null)) && [row.name,row.unit,row.categoryName].some(text=>text.toLowerCase().includes(query)))
  const categoryOptions=new Map(categories.filter(c=>!c.track_equipment).map(c=>[c.id,c.name]))
  if(view==='consumption')for(const row of records)if(!categoryOptions.has(row.category_id))categoryOptions.set(row.category_id,row.category_name+' (recorded category)')
  if(category && !categoryOptions.has(category))categoryOptions.set(category,categoryLabel)
  const isReady=ready && valid && movements.isSuccess && !movements.isFetching
  const count=view==='consumption' ? consumption.length : planning.length
  function exportReport(){
    if(!isReady || !count)return
    if(view==='consumption')downloadCsv(consumption.map(row=>({Month:month,'Item ID':row.itemId,Item:row.name,'Recorded category':row.categoryName,Unit:row.unit,
      'Starting stock recorded':row.opening,Received:row.received,'Issued (consumption)':row.issued,'Corrections (net)':row.adjustments,'Movement records':row.records,
      'Current item/category/unit':row.current ? 'Yes' : 'Historical record',
    })),`cias-supply-consumption-${month}.csv`)
    else downloadCsv(planning.map(row=>({Month:month,'Item ID':row.itemId,Item:row.name,'Current category':row.categoryName,Unit:row.unit,
      'Current stock':row.quantity,'Reorder threshold':row.threshold ?? '', 'Selected month recorded issues':row.issued,'Gap to recorded usage':row.gap,
      'Needs reorder review':row.needsReorder ? 'Yes' : 'No','Threshold configured':row.threshold==null ? 'No' : 'Yes',
    })),`cias-reorder-planning-${month}.csv`)
  }
  return <Card title="Supply summaries" icon={BarChart3} description="Supply usage, employee issues, and replenishment planning."
    action={view!=='issuance' && <Button size="small" disabled={!isReady || !count} onClick={exportReport}><Download size={14}/> Export CSV</Button>}>
    <div className="segmented inventory-report-tabs inventory-supply-tabs" role="group" aria-label="Supply summary type">
      <button type="button" aria-pressed={view==='consumption'} onClick={()=>setView('consumption')}>Monthly consumption</button>
      <button type="button" aria-pressed={view==='planning'} onClick={()=>setView('planning')}>Reorder planning</button>
      <button type="button" aria-pressed={view==='issuance'} onClick={()=>setView('issuance')}>Employee issuance</button>
    </div>
    {view==='issuance' ? <SupplyIssuanceReport ready={ready}/> : <>
    <div className="inventory-filterbar">
      <Field label="Month"><input type="month" aria-label="Summary month" value={month} max={now().toFormat('yyyy-MM')} onChange={e=>setMonth(e.target.value)}/></Field>
      <Field label={view==='consumption' ? 'Recorded category' : 'Current category'}><select aria-label="Summary category" value={category} onChange={e=>{setCategory(e.target.value);setCategoryLabel(e.target.selectedOptions[0].text)}}><option value="">All categories</option>{[...categoryOptions].map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></Field>
      <Field label="Search"><input type="search" aria-label="Search supply summaries" value={search} placeholder="Supply, category, unit" onChange={e=>setSearch(e.target.value)}/></Field>
      {view==='planning' && <Field label="Review"><select aria-label="Reorder review filter" value={review} onChange={e=>setReview(e.target.value)}><option value="all">All current supplies</option><option value="reorder">Needs reorder review</option><option value="unconfigured">No threshold configured</option></select></Field>}
      {(category||search||review!=='all') && <Button size="small" onClick={()=>{setCategory('');setSearch('');setReview('all')}}>Clear summary filters</Button>}
    </div>
    <p className="muted inventory-report-note">{view==='consumption' ? 'Consumption counts issued stock only. Receipts, starting entries, and corrections stay separate. Rows retain recorded categories and units, including deleted supplies; current supplies with no movements show zero. These figures do not reconstruct opening or closing balances.' : 'Stock and thresholds are current, even for a past month. The gap compares current stock with that month’s recorded issues in the current unit; no unit conversion, forecast, lead time, or pending purchase orders is included. A threshold signals review, not an order quantity.'}</p>
    {!valid ? <p className="error" role="alert">Select a valid current or past month.</p> : !ready ? <p className="muted">Waiting for inventory data. Export is unavailable until all required data loads.</p> : <>
      <ErrorText issue={movements.error}/>{movements.isPending ? <Busy/> : movements.isSuccess && <>
        <div className="supply-summary-stats" aria-label="Supply summary totals">
          <div><small>Selected month</small><strong>{start.toFormat('MMMM yyyy')}</strong></div>
          <div><small>{view==='consumption' ? 'Lines with recorded issues' : 'Lines needing reorder review'}</small><strong>{view==='consumption' ? consumption.filter(row=>row.issued>0).length : planning.filter(row=>row.needsReorder).length}</strong></div>
          <div><small>Matching lines</small><strong>{count}</strong></div>
        </div>
        {view==='consumption' ? (consumption.length ? <PaginatedRows key={[month,category,query].join('|')} rows={consumption} label="Monthly consumption">{rows=><div className="inventory-table-scroll" role="region" aria-label="Monthly consumption report" tabIndex={0}>
          <table className="inventory-table"><thead><tr><th>Supply / recorded category</th><th>Unit</th><th>Issued</th><th>Received</th><th>Starting entries</th><th>Corrections (net)</th><th>Records</th></tr></thead><tbody>{rows.map(row=><tr key={row.key}>
            <td><strong>{row.name}</strong><small>{row.categoryName}</small>{!row.current && <small>Historical category / unit or removed item</small>}</td><td>{row.unit}</td><td><strong>{format.format(row.issued)}</strong></td><td>{format.format(row.received)}</td><td>{format.format(row.opening)}</td><td>{format.format(row.adjustments)}</td><td>{row.records}</td>
          </tr>)}</tbody></table>
        </div>}</PaginatedRows> : <Empty title="No supplies or movements match your filters"/>) : (planning.length ? <PaginatedRows key={[month,category,query,review].join('|')} rows={planning} label="Reorder planning">{rows=><div className="inventory-table-scroll" role="region" aria-label="Reorder planning report" tabIndex={0}>
          <table className="inventory-table"><thead><tr><th>Supply / current category</th><th>Unit</th><th>Current stock</th><th>Threshold</th><th>Recorded issues</th><th>Gap to recorded usage</th><th>Review</th></tr></thead><tbody>{rows.map(row=><tr key={row.itemId}>
            <td><strong>{row.name}</strong><small>{row.categoryName}</small></td><td>{row.unit}</td><td>{format.format(row.quantity)}</td><td>{row.threshold==null ? 'Not configured' : format.format(row.threshold)}</td><td>{format.format(row.issued)}</td><td>{format.format(row.gap)}</td><td><span className={'inventory-status '+(row.needsReorder ? 'low' : 'available')}>{row.needsReorder ? 'Reorder review' : row.threshold==null ? 'No threshold' : 'Above threshold'}</span></td>
          </tr>)}</tbody></table>
        </div>}</PaginatedRows> : <Empty title="No current supplies match your filters"/>)}
      </>}
    </>}
    <p className="muted inventory-report-note">All matching pages are included in CSV. Only transactions recorded since stock tracking began are available. Backdated entries can change a previously viewed month.</p>
    </>}
  </Card>
}
