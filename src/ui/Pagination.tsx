import { useState, type ReactNode } from 'react'
import { Button } from './controls'

export function Pagination({status,previous,next,label}:{status:string;previous?:()=>void;next?:()=>void;label:string}) {
  return <nav className="actions table-pagination" aria-label={label+' pagination'}>
    <Button size="small" disabled={!previous} onClick={previous}>Previous</Button>
    <small className="muted" role="status">{status}</small>
    <Button size="small" disabled={!next} onClick={next}>Next</Button>
  </nav>
}

export function PaginatedRows<T>({rows,label,children,showAll=false}:{rows:readonly T[];label:string;children:(rows:readonly T[])=>ReactNode;showAll?:boolean}) {
  const [page,setPage]=useState(0)
  const pageSize=10
  const last=Math.max(0,Math.ceil(rows.length/pageSize)-1)
  const current=Math.min(page,last)
  const start=current*pageSize
  return <>{children(showAll ? rows : rows.slice(start,start+pageSize))}
    {!showAll && last>0 && <Pagination label={label} status={`${start+1}–${Math.min(start+pageSize,rows.length)} of ${rows.length}`}
      previous={current>0 ? ()=>setPage(current-1) : undefined} next={current<last ? ()=>setPage(current+1) : undefined}/>}
  </>
}
