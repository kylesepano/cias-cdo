import { useInfiniteQuery,useQuery,useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, AtSign, Check, ChevronUp, MessageSquare, Plus, Search, Send, UsersRound, X } from 'lucide-react'
import { useEffect,useRef,useState } from 'react'
import { Link,useSearchParams } from 'react-router-dom'
import { day,db,rpc,unwrap,useAction,useDirectory,type Person,type Profile } from '../data'
import { pages } from '../calendar-data'
import { Avatar,Busy,Button,Card,Dialog,Empty,ErrorText,Field,PageTitle,StaffPicker } from '../ui/controls'

type Workspace={id:string;title:string;kind:'project'|'audit';creator_id:string;lead_id:string}
type Chat={id:string;title:string|null;creator_id:string;direct_key:string|null;created_at:string;pinned_message_id:number|null;
  workspace_id:string|null;workspace:Workspace|null}
type Member={conversation_id:string;user_id:string;last_read_id:number;is_manager:boolean;muted:boolean;archived:boolean}
type Message={id:number;conversation_id:string;author_id:string;body:string;created_at:string;reply_to:number|null;edited_at:string|null;
  message_reactions:{emoji:string;user_id:string}[];message_mentions:{user_id:string}[]}
type Preview={conversation_id:string;body:string;sent_at:string}
const keys=['conversations','conversation_members','conversation_unread','conversation_previews']
const pageSize=35
const messageColumns='*,message_reactions(emoji,user_id),message_mentions(user_id)'
const mentionAtEnd=/(^|\s)@([^\s@]*)$/u
const reactions=[['👍','Thumbs up'],['✅','Check mark'],['❤️','Heart']] as const
export default function Messages({user}:{user:Profile}) {
  const [params,setParams]=useSearchParams()
  const active=params.get('chat')
  const linked=params.get('message')
  const focusId=linked && /^[1-9]\d{0,18}$/.test(linked) && BigInt(linked)<=9223372036854775807n ? linked : null
  const target=params.get('person')
  const [filter,setFilter]=useState(''), [editing,setEditing]=useState<'new'|'edit'|null>(null)
  const [archived,setArchived]=useState(false)
  const chats=useQuery({queryKey:['conversations','inbox'],queryFn:()=>pages<Chat>((first,last)=>
    db.from('conversations').select('*,workspace:audit_engagements!conversations_workspace_id_fkey(id,title,kind,creator_id,lead_id)')
      .order('created_at',{ascending:false}).order('id').range(first,last)),refetchInterval:15000})
  const people=useDirectory()
  const members=useQuery({queryKey:['conversation_members'],queryFn:()=>pages<Member>((first,last)=>
    db.from('conversation_members').select('*').order('conversation_id').order('user_id').range(first,last)),refetchInterval:15000})
  const unread=useQuery({queryKey:['conversation_unread'],queryFn:()=>rpc<{conversation_id:string;unread:number}[]>('conversation_unread'),refetchInterval:15000})
  const previews=useQuery({queryKey:['conversation_previews'],queryFn:()=>rpc<Preview[]>('conversation_previews'),refetchInterval:15000})
  const cache=useQueryClient()
  useEffect(()=>{
    const channel=db.channel('cias-inbox-'+user.id)
      .on('postgres_changes',{event:'*',schema:'public',table:'messages'},event=>{
        if(event.eventType==='DELETE') return
        const item=event.new as Message
        void cache.invalidateQueries({queryKey:['messages',item.conversation_id]})
        void cache.invalidateQueries({queryKey:['conversation_unread']})
        void cache.invalidateQueries({queryKey:['conversation_previews']})
      }).on('postgres_changes',{event:'UPDATE',schema:'public',table:'conversation_members'},()=>void cache.invalidateQueries({queryKey:['conversation_members']}))
      .subscribe()
    return ()=>{void db.removeChannel(channel)}
  },[cache,user.id])
  const existing=chats.data?.find(row=>row.id===active)
  useEffect(()=>{
    if (active && chats.isSuccess && !existing) cache.removeQueries({queryKey:['messages',active]})
  },[active,cache,chats.isSuccess,existing])
  const names=(id:string)=>people.data?.find(person=>person.id===id)?.full_name || 'Former employee'
  const title=(row:Chat)=>row.workspace?.title || row.title ||
    names(members.data?.find(member=>member.conversation_id===row.id && member.user_id!==user.id)?.user_id || '')
  const byConversation=new Map(previews.data?.map(item=>[item.conversation_id,item]))
  const search=filter.trim().toLowerCase()
  const visible=(chats.data ?? []).filter(row=>Boolean(members.data?.find(member=>member.conversation_id===row.id && member.user_id===user.id)?.archived)===archived &&
    (title(row).toLowerCase().includes(search) || members.data?.some(m=>m.conversation_id===row.id && m.user_id!==user.id &&
      names(m.user_id).toLowerCase().includes(search))))
    .sort((first,second)=>(byConversation.get(second.id)?.sent_at ?? second.created_at)
      .localeCompare(byConversation.get(first.id)?.sent_at ?? first.created_at))
  const select=(id:string)=>setParams({chat:id})
  return <><PageTitle title="Messages" icon={MessageSquare} description="Direct messages and private team conversations.">
    <Button variant="primary" onClick={()=>setEditing('new')}><Plus size={17}/> New conversation</Button>
  </PageTitle><ErrorText issue={chats.error || members.error || people.error || unread.error || previews.error}/>
  <Card className={'messages-layout'+(active ? ' chat-open' : '')}>
    <aside className="chat-list" aria-labelledby="conversation-list-title"><div className="chat-search">
      <h2 id="conversation-list-title">Conversations</h2>
      <label className="search"><Search size={16}/><input aria-label="Search conversations" placeholder="Search conversations" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
      <label className="check"><input type="checkbox" checked={archived} onChange={event=>setArchived(event.target.checked)}/> Archived conversations</label>
    </div>
      {chats.isPending ? <Busy/> : visible.length ? visible.map(row=>{
        const count=unread.data?.find(item=>item.conversation_id===row.id)?.unread || 0
        return <button type="button" className={'chat-link'+(active===row.id ? ' selected' : '')} key={row.id} onClick={()=>select(row.id)} aria-pressed={active===row.id}>
          {row.title ? <span className="stat-icon mint"><UsersRound size={17}/></span> : <Avatar name={title(row)}/>}
          <span><strong>{title(row)}</strong><small className="chat-preview">
            {byConversation.get(row.id)?.body || (row.workspace ? row.workspace.kind==='audit' ? 'Audit team' : 'Project team' : row.title ? 'Private group' : 'Direct message')}
          </small></span>
          {!!count && <span className="unread-count" aria-label={count+' unread'}>{count}</span>}
        </button>
      }) : <Empty title={filter ? 'No matching conversations' : 'No conversations'} icon={MessageSquare}/>}
    </aside>
    <section className="chat-area" aria-label="Conversation">
      {existing ? <Conversation key={existing.id+'|'+focusId} chat={existing} title={title(existing)} user={user}
        focusId={focusId} showLatest={()=>select(existing.id)}
        members={members.data?.filter(m=>m.conversation_id===existing.id) || []} people={people.data || []}
        back={()=>setParams({})} edit={()=>setEditing('edit')}/> : active ? <div className="chat-unavailable">
          <Button size="small" onClick={()=>setParams({})}><ArrowLeft size={16}/> Back to conversations</Button>
          {chats.isPending ? <Busy/> : <Empty title="Conversation unavailable" icon={MessageSquare}/>}
        </div> : <Empty title="Select a conversation" detail="Choose a conversation or start a new one with a colleague." icon={MessageSquare}/>}
    </section>
  </Card>
  {(editing || target || params.get('action')==='new') && <ChatEditor chat={editing==='edit' ? existing : undefined} user={user}
    initial={editing==='edit' ? members.data?.filter(m=>m.conversation_id===existing?.id && m.user_id!==user.id).map(m=>m.user_id) : target ? [target] : []}
    people={(people.data || []).filter(p=>p.id!==user.id)} close={()=>{setEditing(null);if(target || params.has('action'))setParams({})}}
    done={id=>{setEditing(null);select(id)}}/>}</>
}
function Conversation({chat,title,user,members,people,edit,back,focusId,showLatest}:{
  chat:Chat;title:string;user:Profile;members:Member[];people:Person[];edit:()=>void;back:()=>void;focusId:string|null;showLatest:()=>void
}) {
  const history=useInfiniteQuery({queryKey:['messages',chat.id],initialPageParam:null as number|null,
    enabled:!focusId,
    queryFn:({pageParam})=>{
      let query=db.from('messages').select(messageColumns).eq('conversation_id',chat.id).order('id',{ascending:false}).limit(pageSize)
      if (pageParam!==null) query=query.lt('id',pageParam)
      return unwrap<Message[]>(query)
    },
    getNextPageParam:last=>last.length===pageSize ? last[last.length-1].id : undefined,refetchInterval:15000,
  })
  const focused=useQuery({queryKey:['messages',chat.id,'context',focusId],enabled:!!focusId,queryFn:async()=>{
    const read=()=>db.from('messages').select(messageColumns).eq('conversation_id',chat.id)
    const target=await unwrap<Message|null>(read().eq('id',focusId!).maybeSingle())
    if (!target) return []
    const [before,after]=await Promise.all([
      unwrap<Message[]>(read().lt('id',focusId!).order('id',{ascending:false}).limit(12)),
      unwrap<Message[]>(read().gt('id',focusId!).order('id').limit(12)),
    ])
    return [...after.reverse(),target,...before]
  }})
  const [body,setBody]=useState('')
  const [reply,setReply]=useState<Message|null>(null)
  const [editingMessage,setEditingMessage]=useState<Message|null>(null)
  const [searchDraft,setSearchDraft]=useState('')
  const [search,setSearch]=useState('')
  const [mentions,setMentions]=useState<string[]>([])
  const [mentionMode,setMentionMode]=useState<'typed'|'picker'|null>(null)
  const [mentionFilter,setMentionFilter]=useState('')
  const composer=useRef<HTMLInputElement>(null)
  const mentionPicker=useRef<HTMLDivElement>(null)
  const highlighted=useRef<HTMLDivElement>(null)
  const bottom=useRef<HTMLDivElement>(null)
  const newest=focusId ? focused.data?.[0]?.id : history.data?.pages[0]?.[0]?.id
  const cache=useQueryClient()
  const lastRead=members.find(member=>member.user_id===user.id)?.last_read_id || 0
  const settings=members.find(member=>member.user_id===user.id)
  const searchResult=useQuery({queryKey:['messages',chat.id,'search',search],enabled:!!search,queryFn:()=>unwrap<Message[]>(
    db.from('messages').select(messageColumns).eq('conversation_id',chat.id)
      .ilike('body','%'+search.replace(/[\\%_]/g,character=>'\\'+character)+'%').order('id',{ascending:false}).limit(75))})
  const pinned=useQuery({queryKey:['messages',chat.id,'pin',chat.pinned_message_id],enabled:!!chat.pinned_message_id,queryFn:()=>unwrap<{body:string}|null>(
    db.from('messages').select('body').eq('id',chat.pinned_message_id!).eq('conversation_id',chat.id).maybeSingle())})
  useEffect(()=>{
    if (!newest || search) return
    if (focusId) highlighted.current?.scrollIntoView({block:'center'})
    else bottom.current?.scrollIntoView({block:'nearest'})
  },[newest,focusId,search])
  useEffect(()=>{
    if (!newest || (!focusId && newest<=lastRead)) return
    let alive=true
    const mark=()=>{if(document.visibilityState==='visible') void rpc('mark_conversation',{target:chat.id,through_id:newest})
      .then(async ()=>{if(alive) await Promise.all([...keys,'notifications'].map(key=>cache.invalidateQueries({queryKey:[key]})))}).catch(()=>{})}
    mark()
    document.addEventListener('visibilitychange',mark)
    return ()=>{alive=false;document.removeEventListener('visibilitychange',mark)}
  },[cache,chat.id,focusId,lastRead,newest])
  const eligible=people.filter(person=>person.id!==user.id && members.some(member=>member.user_id===person.id))
  const matches=eligible.filter(person=>!mentions.includes(person.id) && person.full_name.toLowerCase().includes(mentionFilter.trim().toLowerCase()))
  const employeeName=(id:string)=>people.find(person=>person.id===id)?.full_name ?? 'Former employee'
  const resetComposer=()=>{setBody('');setReply(null);setEditingMessage(null);setMentions([]);setMentionMode(null)}
  function pickMention(id:string) {
    setMentions(current=>current.includes(id) ? current : [...current,id])
    if (mentionMode==='typed') {
      setBody(current=>current.replace(mentionAtEnd,'$1'))
      setMentionMode(null)
      composer.current?.focus()
    }
  }
  const send=useAction(()=>editingMessage
    ? rpc('edit_chat_message_with_mentions',{target:chat.id,message_id:editingMessage.id,message_body:body,mentions})
    : rpc('send_chat_message_with_mentions',{target:chat.id,message_body:body,replied_to:reply?.id ?? null,mentions}),
  ['messages','conversation_unread','conversation_previews','notifications'],()=>{
    resetComposer()
    if (focusId && !editingMessage) showLatest()
  })
  const preferences=useAction((options:{mute:boolean|null;archive:boolean|null})=>
    rpc('save_conversation_preferences',{target:chat.id,...options}),['conversation_members'])
  const react=useAction((input:{message_id:number;choice:string|null})=>rpc('set_message_reaction',{target:chat.id,...input}),['messages'])
  const pin=useAction((message_id:number|null)=>rpc('pin_conversation_message',{target:chat.id,message_id}),['conversations'])
  const canPin=settings && (chat.direct_key || settings.is_manager ||
    (chat.workspace && [chat.workspace.lead_id,chat.workspace.creator_id].includes(user.id)))
  const loaded=(focusId ? focused.data : history.data?.pages.flat()) ?? []
  const messages=(search ? searchResult.data ?? [] : loaded).slice().reverse()
  const byId=new Map([...loaded,...messages].map(item=>[item.id,item]))
  return <><div className="chat-chrome"><div className="chat-head">
    <Button className="chat-back" size="icon" aria-label="Back to conversations" onClick={back}><ArrowLeft size={17}/></Button>
    {chat.title ? <span className="stat-icon mint"><UsersRound size={18}/></span> : <Avatar name={title}/>}
    <div><h2>{title}</h2><small>{chat.title ? members.length+' members' : 'Direct message'}</small></div>
    {chat.workspace && <Link className="text-link" to={(chat.workspace.kind==='audit' ? '/engagements/' : '/projects/')+chat.workspace.id}>
      {chat.workspace.kind==='audit' ? 'Open audit' : 'Open project'}
    </Link>}
    {chat.title && !chat.workspace_id && settings?.is_manager && <Button size="small" onClick={edit}>Manage group</Button>}
  </div>
  <div className="chat-options">
    {focusId && <Button size="small" onClick={showLatest}>Latest messages</Button>}
    <form className="actions" onSubmit={event=>{event.preventDefault();setSearch(searchDraft.trim())}}>
      <input type="search" aria-label="Search message content" placeholder="Search messages" value={searchDraft} onChange={event=>setSearchDraft(event.target.value)}/>
      <Button type="submit" size="small">Search</Button>
      {search && <Button size="small" onClick={()=>{setSearch('');setSearchDraft('')}}>Clear search</Button>}
    </form>
    <Button size="small" disabled={!settings || preferences.isPending} onClick={()=>preferences.mutate({mute:!settings?.muted,archive:null})}>
      {settings?.muted ? 'Unmute' : 'Mute'}
    </Button>
    <Button size="small" disabled={!settings || preferences.isPending} onClick={()=>preferences.mutate({archive:!settings?.archived,mute:null})}>
      {settings?.archived ? 'Restore conversation' : 'Archive conversation'}
    </Button>
    <ErrorText issue={preferences.error || pin.error || react.error || pinned.error}/>
  </div>
  {pinned.data && <div className="chat-options">
    <span className="chat-reply"><strong>Pinned message</strong> · {pinned.data.body.slice(0,260)}</span>
    {canPin && <Button size="small" disabled={pin.isPending} onClick={()=>pin.mutate(null)}>Unpin</Button>}
  </div>}
  </div>
  <div className="chat-history">
    {!focusId && !search && history.hasNextPage && <div className="actions justify-center"><Button size="small" onClick={()=>void history.fetchNextPage()} disabled={history.isFetchingNextPage}><ChevronUp size={16}/> Older messages</Button></div>}
    <ErrorText issue={history.error || focused.error || searchResult.error}/>
    {(search ? searchResult.isPending : focusId ? focused.isPending : history.isPending) ? <Busy/> : !messages.length ?
      <Empty title={search ? 'No matching messages' : focusId ? 'Message unavailable' : 'Start the conversation'}/> : messages.map((item,index)=>{
      const own=item.author_id===user.id
      const read=own && members.some(m=>m.user_id!==user.id && m.last_read_id>=item.id)
      const date=day(item.created_at).toISODate()
      const previous=messages[index-1]
      const separator=!previous || day(previous.created_at).toISODate()!==date
      const quoted=item.reply_to ? byId.get(item.reply_to) : null
      const isFocused=String(item.id)===focusId
      return <div className="chat-message-group" key={item.id} ref={isFocused ? highlighted : undefined}>
        {separator && <time className="chat-date" dateTime={date ?? undefined}>{day(item.created_at).toFormat('EEE, MMM d, yyyy')}</time>}
        <div className={'chat-message'+(own ? ' own' : '')+(isFocused ? ' chat-message-highlighted' : '')} aria-label={isFocused ? 'Linked message' : undefined}>
        {!own && chat.title && <strong>{employeeName(item.author_id)}</strong>}
        {item.reply_to && <blockquote className="chat-reply">{quoted?.body.slice(0,180) ?? 'Reply to an earlier message'}</blockquote>}
        {item.message_mentions.length>0 && <div className="chat-mentions" aria-label="Mentioned colleagues">
          {item.message_mentions.map(mention=><span className="badge" key={mention.user_id}>@{employeeName(mention.user_id)}</span>)}
        </div>}
        <p className="preserve">{item.body}</p>
        <small>{day(item.created_at).toFormat('h:mm a')}{item.edited_at && ' · Edited'}{read && <span title="Read"><Check size={13}/> Read</span>}</small>
        <div className="chat-tools">
          <Button size="small" variant="ghost" disabled={send.isPending} onClick={()=>{if(editingMessage)resetComposer();setReply(item)}}>Reply</Button>
          {own && <Button size="small" variant="ghost" disabled={send.isPending} onClick={()=>{
            setReply(null);setEditingMessage(item);setBody(item.body);setMentionMode(null)
            setMentions(item.message_mentions.map(mention=>mention.user_id))
          }}>Edit</Button>}
          {canPin && item.id!==chat.pinned_message_id && <Button size="small" variant="ghost" disabled={pin.isPending} onClick={()=>pin.mutate(item.id)}>Pin</Button>}
          {reactions.map(([emoji,label])=>{
            const matching=item.message_reactions.filter(reaction=>reaction.emoji===emoji)
            const selected=matching.some(reaction=>reaction.user_id===user.id)
            return <Button key={emoji} size="small" variant={selected?'outline':'ghost'} aria-pressed={selected}
              aria-label={label+(matching.length ? ', '+matching.length+(matching.length===1 ? ' reaction' : ' reactions') : '')} disabled={react.isPending}
              onClick={()=>react.mutate({message_id:item.id,choice:selected?null:emoji})}>{emoji}{matching.length || ''}</Button>
          })}
        </div>
      </div></div>
    })}
    <div ref={bottom}/>
  </div><form className="chat-compose" onSubmit={e=>{e.preventDefault();send.mutate()}}>
    {(reply || editingMessage) && <div className="chat-compose-context actions">
      <span>{editingMessage ? 'Editing message' : 'Replying to '+reply?.body.slice(0,100)}</span>
      <Button size="small" disabled={send.isPending} onClick={resetComposer}>Cancel</Button>
    </div>}
    <div className="chat-compose-context chat-mentions">
      {mentions.map(id=><Button key={id} size="small" disabled={send.isPending} aria-label={'Remove mention of '+employeeName(id)}
        onClick={()=>setMentions(current=>current.filter(item=>item!==id))}>@{employeeName(id)} <X size={13}/></Button>)}
      {eligible.length>0 && <Button size="small" variant="ghost" disabled={send.isPending} aria-expanded={!!mentionMode}
        onClick={()=>{setMentionMode(mentionMode ? null : 'picker');setMentionFilter('')}}><AtSign size={15}/> Mention someone</Button>}
    </div>
    {mentionMode && <div ref={mentionPicker} className="chat-compose-context chat-mention-picker" aria-label="Conversation members to mention">
      {mentionMode==='picker' && <input type="search" aria-label="Find conversation member" value={mentionFilter}
        onChange={event=>setMentionFilter(event.target.value)} placeholder="Find conversation member"/>}
      <div className="actions">{matches.length ? matches.slice(0,8).map(person=><Button key={person.id} size="small"
        disabled={send.isPending} onClick={()=>pickMention(person.id)}>{person.full_name}</Button>) : <small>No matching members</small>}</div>
    </div>}
    <input ref={composer} aria-label="Message" value={body}
      onChange={event=>{
        const value=event.target.value
        setBody(value)
        const token=event.target.selectionStart===value.length && value.match(mentionAtEnd)
        if (token) {setMentionMode('typed');setMentionFilter(token[2])}
        else if (mentionMode==='typed') setMentionMode(null)
      }}
      onKeyDown={event=>{
        if (!mentionMode) return
        if (event.key==='Escape') {event.preventDefault();setMentionMode(null)}
        if (event.key==='ArrowDown') {event.preventDefault();mentionPicker.current?.querySelector('button')?.focus()}
        if (event.key==='Enter' && mentionMode==='typed' && matches[0]) {event.preventDefault();pickMention(matches[0].id)}
      }}
      placeholder="Write a message…" maxLength={8000} required disabled={send.isPending}/>
    <Button aria-label={editingMessage ? 'Save message edit' : 'Send message'} type="submit" variant="primary" disabled={send.isPending || !body.trim()}><Send size={17}/></Button>
    <ErrorText issue={send.error}/>
  </form></>
}
function ChatEditor({chat,user,people,initial,close,done}:{chat?:Chat;user:Profile;people:Person[];initial?:string[];close:()=>void;done:(id:string)=>void}) {
  const [group,setGroup]=useState(!!chat), [selected,setSelected]=useState(initial || []), [name,setName]=useState(chat?.title || '')
  const cache=useQueryClient()
  const save=useAction(async ()=>{
    const id=await rpc<string>('save_conversation',{target:chat?.id || null,group_name:group ? name : null,members:selected})
    await Promise.all(keys.map(key=>cache.invalidateQueries({queryKey:[key]})))
    done(id)
  },[])
  return <Dialog title={chat ? 'Manage private group' : 'New conversation'} close={close}>
    <form className="form-grid" onSubmit={e=>{e.preventDefault();save.mutate()}}>
      {!chat && <Field label="Type" wide><select aria-label="Type" value={group ? 'group' : 'direct'} onChange={e=>{setGroup(e.target.value==='group');setSelected([])}}>
        <option value="direct">Direct message</option><option value="group">Private group</option></select></Field>}
      {group ? <><Field label="Group name" wide><input value={name} onChange={e=>setName(e.target.value)} maxLength={120} required/></Field>
        <StaffPicker label="Group members" people={people} selected={selected} setSelected={setSelected}/></> :
        <Field label="Colleague" wide><select value={selected[0] || ''} onChange={e=>setSelected([e.target.value])} required>
          <option value="" disabled>Choose a colleague</option>{people.filter(person=>person.id!==user.id).map(person=><option value={person.id} key={person.id}>{person.full_name}</option>)}</select></Field>}
      <ErrorText issue={save.error}/><div className="dialog-actions wide"><Button variant="primary" type="submit" disabled={save.isPending || !group && selected.length!==1}>{chat ? 'Save group' : group ? 'Create group' : 'Open conversation'}</Button></div>
    </form>
  </Dialog>
}

