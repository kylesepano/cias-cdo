import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, BookOpen, Check, Download, FileText, Plus, Upload, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { can, day, db, pretty, rpc, unwrap, useAction, useDirectory, type Person, type Profile } from '../data'
import { fileSize, knowledgeAccept, knowledgeBucket, validateKnowledgeFile, type KnowledgeAcknowledgement, type KnowledgeFile } from '../knowledge-files'
import { useMarkNotificationRead } from '../notification-data'
import { useConfirmation } from '../ui/Confirmation'
import { PaginatedRows, Pagination } from '../ui/Pagination'
import { Avatar, Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle } from '../ui/controls'

const keys=['knowledge-files','knowledge-acknowledgements','notifications']
const pageSize=12

export default function Knowledge({user}:{user:Profile}) {
  const [params,setParams]=useSearchParams()
  const selected=params.get('file')
  const [search,setSearch]=useState(''), [view,setView]=useState('shared'), [page,setPage]=useState(0)
  const [upload,setUpload]=useState(false)
  const people=useDirectory()
  const files=useQuery({queryKey:['knowledge-files','list',view,search,page],queryFn:async()=>{
    const query=db.from('knowledge_files').select('*',{count:'exact'}).not('published_at','is',null)
      .order('published_at',{ascending:false}).order('id').range(page*pageSize,(page+1)*pageSize-1)
    if (view==='archived') query.not('archived_at','is',null)
    else query.is('archived_at',null)
    if (view==='mine') query.eq('author_id',user.id)
    if (search.trim()) query.ilike('title','%'+search.trim().replace(/[\\%_]/g,'\\$&')+'%')
    const result=await query
    if (result.error) throw new Error(result.error.message)
    return {rows:result.data as KnowledgeFile[],count:result.count ?? 0}
  },refetchInterval:30_000})
  const pending=useQuery({queryKey:['knowledge-files','pending',user.id],queryFn:()=>unwrap<KnowledgeFile[]>(
    db.from('knowledge_files').select('*').eq('author_id',user.id).is('published_at',null).order('created_at',{ascending:false}))})
  const focused=useQuery({queryKey:['knowledge-files','detail',selected],enabled:!!selected,refetchInterval:30_000,queryFn:()=>unwrap<KnowledgeFile|null>(
    db.from('knowledge_files').select('*').eq('id',selected!).maybeSingle())})
  const notification=useQuery({queryKey:['notifications','knowledge',selected],enabled:!!selected,queryFn:()=>unwrap<{id:string}|null>(
    db.from('notifications').select('id').eq('dedupe_key','knowledge:'+selected).is('read_at',null).maybeSingle())})
  const {mutate:markRead}=useMarkNotificationRead()
  useEffect(()=>{if (focused.data && notification.data) markRead(notification.data.id)},[focused.data,notification.data,markRead])
  const publish=useAction((target:string)=>rpc('publish_knowledge_file',{target}),keys)
  const discard=useAction(async(item:KnowledgeFile)=>{
    const result=await db.storage.from(knowledgeBucket).remove([item.object_path])
    if (result.error) throw new Error(result.error.message)
    await rpc('discard_knowledge_upload',{target:item.id})
  },keys)
  const confirm=useConfirmation()
  const rows=files.data?.rows ?? []
  return <div className="stack"><PageTitle title="Knowledge Repository" icon={BookOpen} description="Share what you know. Keep learning together.">
    <Button variant="primary" onClick={()=>setUpload(true)}><Plus size={17}/> Share a file</Button>
  </PageTitle>
    <div className="work-filters">
      <input type="search" aria-label="Search file titles" placeholder="Search file titles" value={search} onChange={event=>{setSearch(event.target.value);setPage(0)}}/>
      <select aria-label="Repository view" value={view} onChange={event=>{setView(event.target.value);setPage(0)}}>
        <option value="shared">Shared with everyone</option><option value="mine">My shared files</option><option value="archived">Archive</option>
      </select>
      <small className="muted">{files.data?.count ?? 0} files · Private to CIAS employees</small>
    </div>
    <ErrorText issue={files.error || pending.error || people.error || publish.error || discard.error}/>
    {!!pending.data?.length && <Card title="Finish your uploads" icon={Upload} description="Unfinished uploads are visible only to you. Publish a completed upload or discard it and try again.">
      <PaginatedRows rows={pending.data} label="Unfinished uploads">{items=><ul className="simple-list">{items.map(item=><li key={item.id}>
        <div><strong>{item.title}</strong><small>{item.file_name} · {fileSize(item.file_size)}</small></div>
        <div className="actions"><Button size="small" disabled={publish.isPending || discard.isPending} onClick={()=>publish.mutate(item.id)}>Publish upload</Button>
          <Button size="small" variant="danger" disabled={publish.isPending || discard.isPending} onClick={()=>confirm({title:'Discard unfinished upload?',detail:`Remove the unfinished upload “${item.title}”.`,action:'Discard upload',danger:true,onConfirm:()=>discard.mutate(item)})}>Discard</Button></div>
      </li>)}</ul>}</PaginatedRows>
    </Card>}
    {files.isPending ? <Busy/> : rows.length ? <>
      <div className="knowledge-grid">{rows.map(item=><Card key={item.id} className="knowledge-card">
        <div className="knowledge-file-heading"><span className="knowledge-file-icon"><FileText size={26}/></span>
          <span className="badge">{item.file_name.split('.').at(-1)?.toUpperCase()} · {fileSize(item.file_size)}</span></div>
        <h2>{item.title}</h2><p className="knowledge-description muted">{item.description || 'Shared learning material for the CIAS team.'}</p>
        <div className="knowledge-author"><Avatar name={people.data?.find(person=>person.id===item.author_id)?.full_name || 'Employee'}/>
          <div><strong>{people.data?.find(person=>person.id===item.author_id)?.full_name || 'Employee'}</strong><small>Shared {pretty(item.published_at)}{item.archived_at && ' · Archived'}</small></div></div>
        <Button onClick={()=>setParams({file:item.id})}><BookOpen size={16}/> View file & acknowledgments</Button>
      </Card>)}</div>
      <Pagination label="Knowledge files" status={`Page ${page+1} · ${files.data!.count} files`}
        previous={page ? ()=>setPage(page-1) : undefined} next={(page+1)*pageSize<files.data!.count ? ()=>setPage(page+1) : undefined}/>
    </> : <Card><Empty title="No shared files found" detail="Upload a learning resource or try another search." icon={BookOpen}/>
      {page>0 && <Button onClick={()=>setPage(0)}>Return to first page</Button>}</Card>}
    {upload && <UploadKnowledge close={()=>setUpload(false)}/>}
    {selected && <Dialog title="Shared knowledge" close={()=>setParams({})}>
      <ErrorText issue={focused.error}/>{focused.isPending ? <Busy/> : focused.data ?
        <KnowledgeDetails key={focused.data.id} item={focused.data} people={people.data ?? []} user={user}/> :
        <Empty title="File unavailable" detail="This file may not have been published or you may no longer have access."/>}
    </Dialog>}
  </div>
}

function UploadKnowledge({close}:{close:()=>void}) {
  const cache=useQueryClient()
  const [file,setFile]=useState<File|null>(null)
  const share=useMutation({mutationFn:async(form:HTMLFormElement)=>{
    if (!file) throw new Error('Choose a file to share.')
    const mime=validateKnowledgeFile(file), fields=new FormData(form)
    const item=await rpc<KnowledgeFile>('prepare_knowledge_file',{
      file_title:String(fields.get('title') ?? ''),file_description:String(fields.get('description') ?? ''),
      original_name:file.name,byte_size:file.size,content_type:mime,
    })
    // Leave a recoverable reservation on any network failure. Never delete a
    // potentially published file in a catch handler after an uncertain response.
    try {
      const result=await db.storage.from(knowledgeBucket).upload(item.object_path,new Blob([file],{type:mime}),{contentType:mime,upsert:false})
      if (result.error) throw new Error(result.error.message)
      await rpc('publish_knowledge_file',{target:item.id})
    } catch (error) {
      throw new Error(`${error instanceof Error ? error.message : 'Upload failed.'} Check Finish your uploads to publish or discard the unfinished upload.`)
    }
  },onSuccess:close,onSettled:async()=>{await Promise.all(keys.map(key=>cache.invalidateQueries({queryKey:[key]})))}})
  return <Dialog title="Share a knowledge file" close={()=>{if (!share.isPending) close()}}><form className="stack" onSubmit={event=>{event.preventDefault();share.mutate(event.currentTarget)}}>
    <Field label="Title"><input name="title" required maxLength={160} placeholder="Give this resource a clear title"/></Field>
    <Field label="Description"><textarea name="description" maxLength={4000} rows={4} placeholder="What can colleagues learn from this file?"/></Field>
    <Field label="File"><input type="file" required accept={knowledgeAccept} disabled={share.isPending} onChange={event=>setFile(event.target.files?.[0] ?? null)}/></Field>
    <p className="muted">PDF, Word, Excel, PowerPoint, text, CSV, JPG or PNG · Up to 20 MB. Shared with all active employees. To change the file later, archive it and share a new version.</p>
    <ErrorText issue={share.error}/><div className="dialog-actions"><Button onClick={close} disabled={share.isPending}>Cancel</Button>
      <Button type="submit" variant="primary" disabled={share.isPending}><Upload size={16}/>{share.isPending ? 'Uploading…' : 'Upload & share'}</Button></div>
  </form></Dialog>
}

function KnowledgeDetails({item,people,user}:{item:KnowledgeFile;people:Person[];user:Profile}) {
  const [read,setRead]=useState(false)
  const confirm=useConfirmation()
  const acknowledgements=useQuery({queryKey:['knowledge-acknowledgements',item.id],queryFn:()=>unwrap<KnowledgeAcknowledgement[]>(
    db.from('knowledge_acknowledgements').select('*').eq('file_id',item.id).order('acknowledged_at')),refetchInterval:30_000})
  const acknowledge=useAction(()=>rpc('acknowledge_knowledge_file',{target:item.id}),keys)
  const archive=useAction(()=>rpc('archive_knowledge_file',{target:item.id,archive:!item.archived_at}),keys)
  const download=useMutation({mutationFn:async()=>{
    const {data,error}=await db.storage.from(knowledgeBucket).download(item.object_path)
    if (error) throw new Error(error.message)
    const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}))
    const link=document.createElement('a');link.href=url;link.download=item.file_name;link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30_000)
  }})
  const mine=acknowledgements.data?.find(record=>record.user_id===user.id)
  const audience=people.filter(person=>person.id!==item.author_id)
  const confirmed=audience.filter(person=>acknowledgements.data?.some(record=>record.user_id===person.id)).length
  const former=(acknowledgements.data ?? []).filter(record=>!people.some(person=>person.id===record.user_id))
  return <div className="stack">
    <div className="knowledge-detail-heading"><span className="knowledge-file-icon"><FileText size={26}/></span><div><h3>{item.title}</h3><small className="muted">{item.file_name} · {fileSize(item.file_size)}</small></div></div>
    <p className="preserve">{item.description}</p><p className="muted">Shared by {people.find(person=>person.id===item.author_id)?.full_name || 'Employee'} · {pretty(item.published_at)}</p>
    <ErrorText issue={acknowledgements.error || acknowledge.error || archive.error || download.error}/>
    <div className="actions">{!item.archived_at && item.published_at && <Button variant="primary" onClick={()=>download.mutate()} disabled={download.isPending}><Download size={16}/>{download.isPending ? 'Downloading…' : 'Download file'}</Button>}
      {(item.author_id===user.id || can(user,'notices:manage')) && item.published_at && <Button disabled={archive.isPending} onClick={()=>confirm({
        title:item.archived_at ? 'Restore shared file?' : 'Archive shared file?',detail:item.archived_at ? 'Make this file available to employees again. Existing acknowledgments will remain.' : 'Move this file to the archive. Downloads and new acknowledgments will stop. Existing acknowledgments will remain.',
        action:item.archived_at ? 'Restore file' : 'Archive file',onConfirm:()=>archive.mutate(),
      })}><Archive size={16}/>{item.archived_at ? 'Restore file' : 'Archive file'}</Button>}</div>
    {item.archived_at ? <p className="badge">Archived · {pretty(item.archived_at)}</p> : mine ?
      <p className="badge completed" role="status"><Check size={16}/> You acknowledged this file on {day(mine.acknowledged_at).toFormat('MMM d, yyyy · h:mm a')} PHT</p> :
      item.author_id!==user.id && item.published_at && <section className="knowledge-read-confirmation stack">
        <label className="check"><input type="checkbox" checked={read} onChange={event=>setRead(event.target.checked)}/> I have read the shared file.</label>
        <Button variant="primary" disabled={!read || acknowledge.isPending || !acknowledgements.data} onClick={()=>acknowledge.mutate()}><Check size={16}/> Acknowledge reading</Button>
      </section>}
    <section className="stack" aria-label="Reading acknowledgments"><h3><Users size={17}/> Reading acknowledgments</h3>
      <p className="muted">{confirmed} of {audience.length} other active employees have acknowledged. Dates and times are in Philippine time.</p>
      <progress className="knowledge-progress" aria-label="Active employees acknowledged" value={confirmed} max={Math.max(1,audience.length)}/>
      {acknowledgements.isPending ? <Busy/> : <PaginatedRows rows={audience} label="Reading acknowledgments">{rows=><ul className="simple-list">{rows.map(person=>{
        const ack=acknowledgements.data?.find(record=>record.user_id===person.id)
        return <li key={person.id}><div><strong>{person.full_name}</strong><small>{ack ? day(ack.acknowledged_at).toFormat('MMM d, yyyy · h:mm a') : 'Awaiting acknowledgment'}</small></div>
          <span className={'badge '+(ack ? 'completed' : '')}>{ack ? 'Read' : 'Pending'}</span></li>
      })}</ul>}</PaginatedRows>}
      {!!former.length && <details><summary>{former.length} acknowledgments from employees no longer in the active directory</summary>
        <PaginatedRows rows={former} label="Historical acknowledgments">{rows=><ul className="simple-list">{rows.map(ack=><li key={ack.user_id}><small>Employee {ack.user_id} · {pretty(ack.acknowledged_at)}</small></li>)}</ul>}</PaginatedRows></details>}
    </section>
  </div>
}
