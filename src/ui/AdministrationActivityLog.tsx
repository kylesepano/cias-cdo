import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { FileText, History } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { day, db, rpc, unwrap, type Profile } from '../data'
import { Busy, Button, Card, Empty, ErrorText } from './controls'
import { Pagination } from './Pagination'

type LogRow = { id: number; entity: string; action: string; created_at: string; actor_id: string | null }
type Filters = { entity: string; from: string; through: string }

const emptyFilters: Filters = { entity: '', from: '', through: '' }
const pageSize = 10
const typeLabel = (entity: string) => entity.charAt(0).toUpperCase() + entity.slice(1).replaceAll('_', ' ')

export function AdministrationActivityLog({userId,accounts}:{userId:string;accounts?:Profile[]}) {
  const [draft,setDraft] = useState(emptyFilters)
  const [filters,setFilters] = useState(emptyFilters)
  const [invalidRange,setInvalidRange] = useState(false)
  const [page,setPage]=useState(0)
  const types = useQuery({
    queryKey:['activity_logs',userId,'types'],
    queryFn:()=>rpc<string[]>('administration_activity_log_types'),
  })
  const logs = useInfiniteQuery({
    queryKey:['activity_logs',userId,filters],
    initialPageParam:null as number|null,
    queryFn:async ({pageParam,signal})=>{
      let request = db.from('activity_logs').select('id,entity,action,created_at,actor_id')
        .order('id',{ascending:false}).limit(pageSize+1)
      if (filters.entity) request = request.eq('entity',filters.entity)
      if (filters.from) request = request.gte('created_at',day(filters.from).toUTC().toISO()!)
      if (filters.through) request = request.lt('created_at',day(filters.through).plus({days:1}).toUTC().toISO()!)
      if (pageParam !== null) request = request.lt('id',pageParam)
      const rows = await unwrap<LogRow[]>(request.abortSignal(signal))
      return {rows:rows.slice(0,pageSize),next:rows.length>pageSize ? rows[pageSize-1].id : undefined}
    },
    getNextPageParam:page=>page.next,
  })
  const current=Math.min(page,Math.max(0,(logs.data?.pages.length ?? 1)-1))
  const rows = logs.data?.pages[current]?.rows ?? []
  const actorNames = new Map(accounts?.map(person=>[person.id,person.full_name]))
  const filtered = Object.values(filters).some(Boolean)

  function apply(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const invalid = [draft.from,draft.through].some(value=>value && !day(value).isValid)
      || Boolean(draft.from && draft.through && draft.from>draft.through)
    setInvalidRange(invalid)
    if (!invalid) {setFilters(draft);setPage(0)}
  }

  return <Card title="Activity log" icon={History} description="Browse recorded office actions. Dates and times are in Philippine time.">
    <form className="calendar-range-filter activity-log-filter" aria-label="Activity log filters" onSubmit={apply}>
      <label>Record type <select value={draft.entity} onChange={event=>setDraft({...draft,entity:event.target.value})}>
        <option value="">All record types</option>
        {types.data?.map(entity=><option key={entity} value={entity}>{typeLabel(entity)}</option>)}
      </select></label>
      <label>From <input type="date" value={draft.from} onChange={event=>{setInvalidRange(false);setDraft({...draft,from:event.target.value})}}/></label>
      <label>Through <input type="date" value={draft.through} onChange={event=>{setInvalidRange(false);setDraft({...draft,through:event.target.value})}}/></label>
      <Button type="submit" size="small">Apply filters</Button>
      <Button type="button" size="small" disabled={!filtered && !Object.values(draft).some(Boolean)} onClick={()=>{
        setDraft(emptyFilters);setFilters(emptyFilters);setInvalidRange(false);setPage(0)
      }}>Clear filters</Button>
      {invalidRange && <p className="error" role="alert">Choose valid dates with the end on or after the start.</p>}
    </form>
    <ErrorText issue={types.error || logs.error}/>
    {logs.isPending && <Busy/>}
    {logs.isSuccess && !rows.length && <Empty title={filtered ? 'No matching activity' : 'No recorded activity'}/>}
    {rows.length>0 && <>
      <div className="record-list">{rows.map(row=><div className="record-row" key={row.id}><FileText size={16}/>
        <div><strong>{typeLabel(row.entity)} · {row.action}</strong>
          <small>{row.actor_id ? actorNames.get(row.actor_id) ?? 'Unknown staff member' : 'System'} · <time dateTime={row.created_at}>{day(row.created_at).toFormat('MMM d, yyyy, h:mm a')}</time></small>
        </div>
      </div>)}</div>
      {(current>0 || logs.hasNextPage) && <Pagination label="Activity log" status={`Page ${current+1}`}
        previous={current>0 && !logs.isFetchingNextPage ? ()=>setPage(current-1) : undefined}
        next={logs.isFetching ? undefined : current+1<(logs.data?.pages.length ?? 0) ? ()=>setPage(current+1) :
          logs.hasNextPage ? async ()=>{
            const next=await logs.fetchNextPage()
            if (next.data?.pages[current+1]?.rows.length) setPage(current+1)
          } : undefined}/>}
    </>}
  </Card>
}
