import { useQuery } from '@tanstack/react-query'
import { Check, Megaphone, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { can, day, db, localInput, now, pickerValue, pretty, rpc, unwrap, useAction, useDirectory, values, type Notice, type Person, type Profile } from '../data'
import { Busy, Button, Card, Dialog, Empty, ErrorText, Field, PageTitle, StaffPicker } from '../ui/controls'
import { useConfirmation } from '../ui/Confirmation'
import { useMarkNotificationRead } from '../notification-data'
import { useAnnouncementCategories, type AnnouncementCategory } from '../announcement-categories'

type Recipient = { user_id:string }
type Acknowledgement = Recipient & { acknowledged_at:string }
type Publication = Notice & {
  category:string; category_id:string; priority:string; all_staff:boolean; pinned:boolean; publish_at:string|null
  expires_at:string|null; released_at:string|null; archived_at:string|null
}
const keys = ['announcements','announcement_recipients','announcement_acknowledgements','notifications']
const stateOf = (item:Publication) => item.archived_at ? 'Archived' :
  item.expires_at && day(item.expires_at)<=now() ? 'Expired' :
    item.released_at ? 'Published' : item.publish_at ? 'Scheduled' : 'Draft'

export default function Announcements({user}:{user:Profile}) {
  const confirm=useConfirmation()
  const [params,setParams]=useSearchParams()
  const noticeId=params.get('notice')
  const [composer,setComposer]=useState<Publication|'new'|null>(null)
  const [filter,setFilter]=useState(''), [category,setCategory]=useState(''), [view,setView]=useState('Published')
  const publisher=can(user,'notices:manage')
  const staff=useDirectory()
  const categories=useAnnouncementCategories()
  const notices=useQuery({queryKey:['announcements','publication',noticeId],queryFn:()=>{
    const query=db.from('announcements').select('*').order('pinned',{ascending:false}).order('created_at',{ascending:false})
    return unwrap<Publication[]>(noticeId ? query.eq('id',noticeId) : query.limit(200))
  },refetchInterval:30_000})
  const alert=useQuery({queryKey:['notifications','announcement',noticeId],enabled:!!noticeId,queryFn:()=>unwrap<{id:string}|null>(
    db.from('notifications').select('id').eq('dedupe_key',noticeId!).is('read_at',null).maybeSingle())})
  const {mutate:markRead}=useMarkNotificationRead()
  useEffect(()=>{
    if (alert.data && notices.data?.length) markRead(alert.data.id)
  },[alert.data,notices.data,markRead])
  const unread=useQuery({queryKey:['notifications','announcements'],queryFn:()=>unwrap<{dedupe_key:string}[]>(
    db.from('notifications').select('dedupe_key').eq('title','New announcement').is('read_at',null))})
  const archive=useAction((target:string)=>rpc('archive_announcement',{target}),keys)
  const closeComposer=()=>{
    setComposer(null)
    if (params.has('action')) { params.delete('action');setParams(params,{replace:true}) }
  }
  const matches=(notices.data ?? []).filter(item=>noticeId ||
    (view==='Published' ? stateOf(item)==='Published' : item.author_id===user.id && stateOf(item)!=='Published') &&
    (!category || item.category_id===category) && (item.title+' '+item.body+' '+item.category).toLowerCase().includes(filter.trim().toLowerCase()))
  return <><PageTitle title="Announcements" icon={Megaphone} description="Office notices and acknowledgements.">
    {noticeId && <Button asChild><Link to="/announcements">All announcements</Link></Button>}
    {publisher && <Button variant="primary" onClick={()=>setComposer('new')}><Plus size={17}/> Post notice</Button>}
  </PageTitle>
  {!noticeId && <div className="work-filters">
    <input type="search" aria-label="Search announcements" placeholder="Search announcements" value={filter} onChange={event=>setFilter(event.target.value)}/>
    <select aria-label="Announcement category" value={category} onChange={event=>setCategory(event.target.value)}>
      <option value="">All categories</option>{categories.data?.map(item=><option key={item.id} value={item.id}>
        {item.name}{!item.active && ' (archived)'}
      </option>)}
    </select>
    {publisher && <select aria-label="Announcement view" value={view} onChange={event=>setView(event.target.value)}>
      <option>Published</option><option>My drafts, scheduled and archived notices</option>
    </select>}
  </div>}
  <ErrorText issue={notices.error || archive.error || unread.error || categories.error}/>
  {notices.isPending ? <Busy/> : matches.length ? <div className="stack">{matches.map(item=>{
    const state=stateOf(item), owner=publisher && item.author_id===user.id
    const person=staff.data?.find(p=>p.id===item.author_id)?.full_name || 'Office'
    return <Card key={item.id} title={item.title} icon={Megaphone} className="announcement" description={person+' · '+pretty(item.released_at ?? item.publish_at ?? item.created_at)}>
      <div className="actions">
        <span className="badge">{item.category}</span>
        {item.pinned && <span className="badge">Pinned</span>}
        {item.priority==='high' && <span className="badge declined">High priority</span>}
        {state!=='Published' && <span className="badge">{state}</span>}
        {!noticeId && unread.data?.some(row=>row.dedupe_key===item.id) && <span className="badge in_progress">Unread</span>}
      </div>
      <p className="article-body preserve">{item.body}</p>
      <div className="actions">
        {!noticeId && <Button asChild size="small"><Link to={'/announcements?notice='+item.id}>Open notice</Link></Button>}
        {owner && !item.released_at && !item.archived_at && <Button size="small" onClick={()=>setComposer(item)}>Edit notice</Button>}
        {owner && !item.archived_at && <Button size="small" disabled={archive.isPending}
          onClick={()=>confirm({title:'Archive announcement?',detail:<>Move <strong>{item.title}</strong> to the announcement archive.</>,
            action:'Archive announcement',onConfirm:()=>archive.mutate(item.id)})}>Archive notice</Button>}
      </div>
      {item.acknowledgement_required && item.released_at && (noticeId || owner) &&
        <NoticeAcknowledgements item={item} user={user} owner={owner} people={staff.data ?? []}/>}
    </Card>
  })}</div> : <Card><Empty title={noticeId ? 'Announcement unavailable' : 'No matching announcements'}/></Card>}
  {publisher && (composer || params.get('action')==='new') && <NoticeComposer
    item={composer==='new' ? null : composer} people={(staff.data ?? []).filter(person=>person.id!==user.id)}
    categories={categories.data} categoryPending={categories.isPending} close={closeComposer}/>}
  </>
}

function NoticeComposer({item,people,close,categories,categoryPending}:{
  item:Publication|null;people:Person[];close:()=>void;categories:AnnouncementCategory[]|undefined;categoryPending:boolean
}) {
  const [mode,setMode]=useState(item ? item.publish_at ? 'schedule' : 'draft' : 'publish')
  const [everyone,setEveryone]=useState(item?.all_staff ?? true)
  const [selection,setSelection]=useState<string[]|null>(null)
  const [categoryChoice,setCategoryChoice]=useState<string|null>(null)
  const activeCategories=(categories ?? []).filter(category=>category.active)
  const available=(categories ?? []).filter(category=>category.active || category.id===item?.category_id)
  const categoryId=categoryChoice ?? item?.category_id ??
    activeCategories.find(category=>category.name.toLowerCase()==='general')?.id ?? activeCategories[0]?.id ?? ''
  const validCategory=available.some(category=>category.id===categoryId)
  const recipients=useQuery({queryKey:['announcement_recipients',item?.id],enabled:!!item && !item.all_staff,
    queryFn:()=>unwrap<Recipient[]>(db.from('announcement_recipients').select('user_id').eq('announcement_id',item!.id))})
  const selected=selection ?? (recipients.data ?? []).map(person=>person.user_id)
  const save=useAction((form:Record<string,string>)=>rpc('save_announcement',{target:item?.id ?? null,
    audience:everyone ? [] : selected,data:{
      title:form.title,body:form.body,category_id:categoryId,priority:form.priority,all_staff:everyone,
      pinned:form.pinned==='on',acknowledgement_required:form.ack==='on',
      publish_at:mode==='draft' ? null : mode==='publish' ? now().toUTC().toISO() : pickerValue(form.publish),
      expires_at:form.expires ? pickerValue(form.expires) : null,
    }}),keys,close)
  return <Dialog title={item ? 'Edit announcement' : 'Post announcement'} close={close}>
    <form className="form-grid" onSubmit={event=>{
      event.preventDefault()
      if (validCategory && !save.isPending) save.mutate(values(event.currentTarget))
    }}>
      <Field label="Title" wide><input name="title" required maxLength={160} defaultValue={item?.title}/></Field>
      <Field label="Announcement" wide><textarea name="body" rows={5} required maxLength={10000} defaultValue={item?.body}/></Field>
      <Field label="Category"><select name="category" aria-label="Category" required value={validCategory ? categoryId : ''}
        disabled={categoryPending || !available.length} onChange={event=>setCategoryChoice(event.target.value)}>
        <option value="" disabled>{categoryPending ? 'Loading categories…' : available.length ? 'Choose a category' : 'No active categories'}</option>
        {available.map(category=><option value={category.id} key={category.id}>
          {category.id===item?.category_id ? item.category : category.name}{!category.active && ' (archived)'}
        </option>)}
      </select></Field>
      <Field label="Priority"><select name="priority" defaultValue={item?.priority}><option value="normal">Normal</option><option value="high">High</option></select></Field>
      <Field label="Audience" wide><select aria-label="Audience" value={everyone?'all':'selected'} onChange={event=>setEveryone(event.target.value==='all')}>
        <option value="all">All staff</option><option value="selected">Selected employees</option></select></Field>
      {!everyone && <StaffPicker label="Intended recipients" people={people} selected={selected} setSelected={setSelection}/>}
      <Field label="Publication"><select value={mode} onChange={event=>setMode(event.target.value)}>
        <option value="publish">Publish now</option><option value="draft">Save as draft</option><option value="schedule">Schedule publication</option></select></Field>
      <Field label="Expires (Philippine time)"><input name="expires" type="datetime-local" defaultValue={localInput(item?.expires_at)}/></Field>
      {mode==='schedule' && <Field label="Publish (Philippine time)" wide><input name="publish" type="datetime-local" required defaultValue={localInput(item?.publish_at)}/></Field>}
      <label className="check"><input type="checkbox" name="pinned" defaultChecked={item?.pinned}/> Pin announcement</label>
      <label className="check"><input type="checkbox" name="ack" defaultChecked={item?.acknowledgement_required}/> Require acknowledgment</label>
      <ErrorText issue={save.error || recipients.error}/>
      <div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={save.isPending || !validCategory || !everyone && !selected.length}>
        {mode==='publish' ? 'Publish' : mode==='draft' ? 'Save draft' : 'Schedule'}
      </Button></div>
    </form>
  </Dialog>
}

function NoticeAcknowledgements({item,user,owner,people}:{item:Publication;user:Profile;owner:boolean;people:Person[]}) {
  const acknowledgements=useQuery({queryKey:['announcement_acknowledgements',item.id],queryFn:()=>unwrap<Acknowledgement[]>(
    db.from('announcement_acknowledgements').select('user_id,acknowledged_at').eq('announcement_id',item.id))})
  const recipients=useQuery({queryKey:['announcement_recipients',item.id],enabled:owner,queryFn:()=>unwrap<Recipient[]>(
    db.from('announcement_recipients').select('user_id').eq('announcement_id',item.id))})
  const acknowledge=useAction(()=>unwrap(db.from('announcement_acknowledgements').insert({announcement_id:item.id})),keys)
  const mine=acknowledgements.data?.find(person=>person.user_id===user.id)
  return <div className="stack">
    <ErrorText issue={acknowledgements.error || recipients.error || acknowledge.error}/>
    {mine ? <span className="badge completed"><Check size={14}/> Acknowledged</span> : !owner && stateOf(item)==='Published' &&
      <Button onClick={()=>acknowledge.mutate()} disabled={acknowledge.isPending || acknowledgements.isPending}>Acknowledge</Button>}
    {owner && recipients.data && acknowledgements.data && <details><summary>Acknowledgments ({acknowledgements.data.length} recorded)</summary>
      <ul className="simple-list">{recipients.data.map(person=>{
        const response=acknowledgements.data!.find(row=>row.user_id===person.user_id)
        return <li key={person.user_id}><span>{people.find(row=>row.id===person.user_id)?.full_name ?? 'Former employee'}</span>
          <small>{response ? day(response.acknowledged_at).toFormat('MMM d, yyyy · h:mm a') : 'Awaiting acknowledgment'}</small></li>
      })}</ul>
    </details>}
  </div>
}
