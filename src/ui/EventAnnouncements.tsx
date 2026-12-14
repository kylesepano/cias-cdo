import { useQuery } from '@tanstack/react-query'
import { Megaphone } from 'lucide-react'
import { useState } from 'react'
import { day, db, rpc, unwrap, useAction, values } from '../data'
import type { Occurrence } from '../recurrence'
import { Busy, Button, Dialog, ErrorText, Field } from './controls'

type Announcement = {
  id:string; title:string; body:string; effective_start:string|null; created_at:string
}

export function EventAnnouncements({eventId,item,focused,canSend}:{
  eventId:string; item?:Occurrence; focused?:string|null; canSend?:boolean
}) {
  const [composing,setComposing]=useState(false)
  const [recipientCount,setRecipientCount]=useState<number|null>(null)
  const [showAll,setShowAll]=useState(false)
  const [limit,setLimit]=useState(10)
  const target=!showAll && focused ? focused : null
  const feed=useQuery({queryKey:['event_announcements',eventId,item?.original,target,limit],queryFn:()=>{
    const query=db.from('event_announcements').select('id,title,body,effective_start,created_at')
      .eq('event_id',eventId).order('created_at',{ascending:false}).order('id').limit(limit+1)
    if (target) query.eq('id',target)
    else if (item) query.or('occurrence_at.is.null,occurrence_at.eq.'+item.original)
    else query.is('occurrence_at',null)
    return unwrap<Announcement[]>(query)
  },refetchInterval:30000})
  return <section className="stack event-announcement-feed" aria-label="Event announcements">
    <div className="actions">
      <h3>Event announcements</h3>
      {item && canSend && <Button size="small" onClick={()=>{setRecipientCount(null);setComposing(true)}}>
        <Megaphone size={15}/> Send announcement
      </Button>}
      {target && <Button size="small" onClick={()=>setShowAll(true)}>Show event announcements</Button>}
    </div>
    {recipientCount!==null && <p role="status">Announcement sent to {recipientCount} {recipientCount===1 ? 'participant' : 'participants'}.</p>}
    <ErrorText issue={feed.error}/>
    {feed.isPending ? <Busy/> : !feed.error && (feed.data?.length ? <ul className="event-announcement-list">
      {feed.data.slice(0,limit).map(announcement=><li key={announcement.id} className="stack">
        <strong>{announcement.title}</strong>
        <p className="muted">{announcement.effective_start ? 'Event date '+day(announcement.effective_start).toFormat('MMM d, yyyy') : 'Entire series'}
          {' · Sent '+day(announcement.created_at).toFormat('MMM d, yyyy, h:mm a')}</p>
        <p className="preserve">{announcement.body}</p>
      </li>)}
    </ul> : <p className="muted">{target ? 'Announcement unavailable.' : 'No announcements yet.'}</p>)}
    {(feed.data?.length ?? 0)>limit && <div><Button size="small" onClick={()=>setLimit(value=>value+10)}>Load earlier announcements</Button></div>}
    {item && composing && <AnnouncementComposer item={item} close={()=>setComposing(false)} sent={count=>{setRecipientCount(count);setShowAll(true)}}/>}
  </section>
}

function AnnouncementComposer({item,close,sent}:{item:Occurrence;close:()=>void;sent:(count:number)=>void}) {
  const [requestId]=useState(()=>crypto.randomUUID())
  const [series,setSeries]=useState(false)
  const save=useAction(async (form:Record<string,string>)=>{
    const count=await rpc<number>('publish_event_announcement',{
      target:item.event.id,announcement:requestId,original_start:series ? null : item.original,
      expected_start:series ? null : item.start,headline:form.headline,message_text:form.message,
    })
    sent(count)
  },['event_announcements','notifications','event_history'],close)
  return <Dialog title="Send event announcement" close={()=>{if(!save.isPending) close()}}>
    <form className="form-grid" onSubmit={event=>{event.preventDefault();save.mutate(values(event.currentTarget))}}>
      <p className="muted wide">Sends an in-app notification to invited participants.</p>
      {item.event.rrule && <Field label="Announcement applies to" wide><select value={series ? 'series' : 'date'}
        onChange={event=>setSeries(event.target.value==='series')}>
        <option value="date">This occurrence · {day(item.start).toFormat('MMM d, yyyy')}</option>
        <option value="series">Entire series</option>
      </select></Field>}
      <Field label="Announcement title" wide><input name="headline" required maxLength={160}/></Field>
      <Field label="Message" wide><textarea name="message" required maxLength={4000} rows={4}/></Field>
      <ErrorText issue={save.error}/>
      <div className="dialog-actions wide"><Button type="submit" variant="primary" disabled={save.isPending}>Send to participants</Button></div>
    </form>
  </Dialog>
}
