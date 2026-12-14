import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { Link } from 'react-router-dom'
import { day, db, unwrap, type Person } from '../data'
import { hoursLabel, type LeaveType } from '../leave-data'
import { Busy, Button, Card, Empty, ErrorText } from './controls'

const entryNames:Record<string,string> = {
  opening:'Opening balance',grant:'Credit granted',adjustment:'Credit reduced',
  reserved:'Credits reserved',reservation_changed:'Reservation adjusted',released:'Reservation released',
  denied:'Credits returned after denial',cancelled:'Credits returned after cancellation',
}

type LedgerEntry = {
  id:number; type_id:string; actor_id:string|null; request_id:string|null; entry_kind:string
  delta_minutes:number; balance_minutes:number; created_at:string
}
const pageSize=15

export function LeaveCreditLedger({employee,viewer,types,people}:{
  employee:string;viewer:string;types:LeaveType[];people:Person[]
}) {
  const [type,setType]=useState('')
  const [limit,setLimit]=useState(pageSize)
  const ledger=useQuery({
    queryKey:['leave_credit_ledger',viewer,employee,type,limit],
    queryFn:()=>{
      const query=db.from('leave_credit_ledger').select('id,type_id,actor_id,request_id,entry_kind,delta_minutes,balance_minutes,created_at')
        .eq('employee_id',employee).order('id',{ascending:false})
      if (type) query.eq('type_id',type)
      return unwrap<LedgerEntry[]>(query.range(0,limit))
    },
  })
  const rows=ledger.data?.slice(0,limit) ?? []
  return <Card title="Leave credit history" icon={History} className="leave-credit-ledger" description="Grants, reservations, and credits returned. Balances are shown after each change.">
    <div className="work-filters"><select aria-label="Credit history leave type" value={type}
      onChange={event=>{setType(event.target.value);setLimit(pageSize)}}>
      <option value="">All leave types</option>{types.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></div>
    <ErrorText issue={ledger.error}/>
    {ledger.isPending ? <Busy/> : ledger.isSuccess && (rows.length ? <>
      <ul className="simple-list">{rows.map(entry=><li key={entry.id}>
        <div><strong>{entryNames[entry.entry_kind]}</strong>
          <small>{types.find(item=>item.id===entry.type_id)?.name ?? 'Leave'}</small>
          <small>{day(entry.created_at).toFormat('MMM d, yyyy, h:mm a')}
            {entry.actor_id && ' / '+(people.find(person=>person.id===entry.actor_id)?.full_name ?? 'Former employee')}</small>
          {entry.request_id && <small><Link className="text-link" to={'/leave?'+new URLSearchParams({
            request:entry.request_id,...(employee===viewer ? {} : {view:'review',status:'all'}),
          })}>Open leave request</Link></small>}
        </div>
        <div><strong>{entry.delta_minutes>0 ? '+' : entry.delta_minutes<0 ? '-' : ''}{hoursLabel(Math.abs(entry.delta_minutes))}</strong>
          <small>{hoursLabel(entry.balance_minutes)} after change</small></div>
      </li>)}</ul>
      {(ledger.data?.length ?? 0)>limit && <Button onClick={()=>setLimit(limit+pageSize)}>Show more credit history</Button>}
    </> : <Empty title="No credit history for this selection"/>)}
  </Card>
}
