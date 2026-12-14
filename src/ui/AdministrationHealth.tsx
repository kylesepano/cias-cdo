import { useQuery } from '@tanstack/react-query'
import { Activity, RefreshCw } from 'lucide-react'
import { day, db, unwrap } from '../data'
import { Button, Card } from './controls'

const options={retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false,refetchOnMount:'always' as const}

function healthTime(value:string|null) {
  if (!value || !day(value).isValid) throw new Error('Invalid health response.')
  return value
}

export function AdministrationHealth({userId}:{userId:string}) {
  const database=useQuery({
    ...options, queryKey:['administration-health',userId,'database'],
    queryFn:async ({signal})=>healthTime(await unwrap<string|null>(db.rpc('administration_database_health')
      .abortSignal(AbortSignal.any([signal,AbortSignal.timeout(8000)])))),
  })
  const accounts=useQuery({
    ...options, queryKey:['administration-health',userId,'accounts'],
    queryFn:async ({signal})=>{
      const reply=await db.functions.invoke<{checked_at:string}>('accounts',{body:{action:'health'},signal,timeout:8000})
      if (reply.error) throw reply.error
      return healthTime(reply.data?.checked_at ?? null)
    },
  })
  const checking=database.isFetching || accounts.isFetching
  return <Card title="System health" icon={Activity} description="Live checks from this browser."
    action={<Button size="small" disabled={checking} onClick={()=>void Promise.all([database.refetch(),accounts.refetch()])}>
      <RefreshCw size={15}/> {checking ? 'Checking services…' : 'Check again'}
    </Button>}>
    <ul className="simple-list" aria-live="polite">
      <HealthRow label="Database connectivity" result={database}/>
      <HealthRow label="Account service" result={accounts}/>
    </ul>
  </Card>
}

function HealthRow({label,result}:{label:string;result:{
  isFetching:boolean;isSuccess:boolean;data?:string;errorUpdatedAt:number
}}) {
  const checkedAt=result.isSuccess ? result.data : result.errorUpdatedAt ? new Date(result.errorUpdatedAt).toISOString() : null
  return <li>
    <div><strong>{label}</strong>
      {checkedAt && !result.isFetching && <small>Checked <time dateTime={checkedAt}>
        {day(checkedAt).toFormat('MMM d, yyyy, h:mm:ss a')} PHT
      </time></small>}
    </div>
    <span className={'badge '+(result.isFetching ? 'pending' : result.isSuccess ? 'completed' : 'declined')}>
      {result.isFetching ? 'Checking…' : result.isSuccess ? 'Reachable' : 'Check failed'}
    </span>
  </li>
}
