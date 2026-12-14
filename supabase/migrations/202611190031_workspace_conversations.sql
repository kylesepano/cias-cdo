alter table public.conversations
  add column workspace_id uuid unique references public.audit_engagements(id) on delete cascade,
  add constraint workspace_conversation_is_group check(workspace_id is null or direct_key is null);

create or replace function public.in_conversation(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select public.ready() and exists(
    select 1 from public.conversations c join public.conversation_members m on m.conversation_id=c.id
    where c.id=target and m.user_id=auth.uid() and (c.workspace_id is null or exists(
      select 1 from public.audit_engagement_members w where w.engagement_id=c.workspace_id and w.user_id=m.user_id
    ))
  )
$$;

create function public.open_workspace_conversation(target uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare workspace public.audit_engagements; conversation uuid;
begin
  if not public.in_engagement(target) then raise exception 'Workspace unavailable'; end if;
  select * into workspace from public.audit_engagements where id=target for update;
  if not found or not public.in_engagement(target) then raise exception 'Workspace unavailable'; end if;
  select id into conversation from public.conversations where workspace_id=target;
  if found then return conversation; end if;

  insert into public.conversations(title,workspace_id) values(left(trim(workspace.title),120),target)
    returning id into conversation;
  insert into public.conversation_members(conversation_id,user_id)
    select conversation,user_id from public.audit_engagement_members where engagement_id=target;
  return conversation;
end $$;

create function public.sync_workspace_conversation_member(workspace uuid, member uuid, joined boolean)
returns void language plpgsql security definer set search_path='' as $$
declare conversation uuid;
begin
  -- Serialize with conversation creation and message delivery.
  perform 1 from public.audit_engagements where id=workspace for key share;
  select id into conversation from public.conversations where workspace_id=workspace for update;
  if not found then return; end if;
  if joined then
    insert into public.conversation_members(conversation_id,user_id,last_read_id)
      values(conversation,member,coalesce((select max(id) from public.messages where conversation_id=conversation),0))
      on conflict do nothing;
  else
    delete from public.conversation_members where conversation_id=conversation and user_id=member;
    update public.notifications set read_at=now() where recipient_id=member
      and dedupe_key='chat:'||conversation and read_at is null;
  end if;
end $$;

create function public.sync_workspace_conversation_membership()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and (old.engagement_id,old.user_id) is not distinct from (new.engagement_id,new.user_id) then return null; end if;
  if tg_op<>'INSERT' then perform public.sync_workspace_conversation_member(old.engagement_id,old.user_id,false); end if;
  if tg_op<>'DELETE' then perform public.sync_workspace_conversation_member(new.engagement_id,new.user_id,true); end if;
  return null;
end $$;
create trigger sync_workspace_conversation_membership
  after insert or delete or update of engagement_id,user_id on public.audit_engagement_members
  for each row execute function public.sync_workspace_conversation_membership();

create or replace function public.save_conversation(target uuid, group_name text, members uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved_id uuid; dm text; current_chat public.conversations;
begin
  if not public.ready() then raise exception 'Permission denied'; end if;
  if target is null and group_name is null then
    if coalesce(cardinality(members),0)<>1 or members[1]=auth.uid() or members[1] is null
      then raise exception 'Choose one colleague'; end if;
    dm := least(auth.uid(),members[1])::text||':'||greatest(auth.uid(),members[1])::text;
  end if;
  if target is not null then
    select * into current_chat from public.conversations where id=target for update;
    if not public.in_conversation(target) or current_chat.direct_key is not null or current_chat.workspace_id is not null
      or not exists(select 1 from public.conversation_members where conversation_id=target and user_id=auth.uid() and is_manager)
      then raise exception 'Permission denied'; end if;
    members := array_append(members,current_chat.creator_id);
  end if;
  members := array_append(coalesce(members,'{}'),auth.uid());
  if exists(select 1 from unnest(members) u where not exists(select 1 from public.profiles p where p.id=u and active))
    then raise exception 'Choose active personnel'; end if;
  if target is null then
    insert into public.conversations(title,direct_key) values(nullif(trim(group_name),''),dm)
      on conflict(direct_key) do update set direct_key=excluded.direct_key returning id into saved_id;
  else
    update public.conversations set title=nullif(trim(group_name),'') where id=target returning id into saved_id;
    delete from public.conversation_members where conversation_id=target and user_id<>all(members);
  end if;
  insert into public.conversation_members(conversation_id,user_id,is_manager)
    select distinct saved_id,u,group_name is not null and u=auth.uid() from unnest(members) u on conflict do nothing;
  return saved_id;
end $$;

create or replace function public.conversation_unread() returns table(conversation_id uuid, unread bigint)
language sql stable security definer set search_path='' as $$
  select m.conversation_id,count(s.id)
  from public.conversation_members m left join public.messages s
    on s.conversation_id=m.conversation_id and s.id>m.last_read_id and s.author_id<>auth.uid()
  where m.user_id=auth.uid() and public.in_conversation(m.conversation_id)
  group by m.conversation_id
$$;

create or replace function public.notify_chat_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select p.id,'New message','/messages?chat='||new.conversation_id,'chat:'||new.conversation_id
    from public.conversation_members m join public.profiles p on p.id=m.user_id
    join public.conversations c on c.id=m.conversation_id
    where m.conversation_id=new.conversation_id and not m.muted and p.active and p.id<>new.author_id
      and (c.workspace_id is null or (not p.must_change_password and exists(
        select 1 from public.audit_engagement_members w where w.engagement_id=c.workspace_id and w.user_id=m.user_id
      )))
    on conflict(recipient_id,dedupe_key) do update set read_at=null,created_at=now();
  return new;
end $$;

create or replace function public.pin_conversation_message(target uuid, message_id bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.conversations where id=target for update;
  if not public.in_conversation(target) or not exists(
    select 1 from public.conversations c join public.conversation_members m on m.conversation_id=c.id
    left join public.audit_engagements w on w.id=c.workspace_id
    where c.id=target and m.user_id=auth.uid()
      and (c.direct_key is not null or m.is_manager or auth.uid() in (w.creator_id,w.lead_id))
  ) then raise exception 'Only a conversation manager or workspace lead can change its pin'; end if;
  if message_id is not null and not exists(select 1 from public.messages where id=message_id and conversation_id=target)
    then raise exception 'Choose a message in this conversation'; end if;
  update public.conversations set pinned_message_id=message_id where id=target;
end $$;

revoke all on function public.open_workspace_conversation(uuid),public.sync_workspace_conversation_member(uuid,uuid,boolean),
  public.sync_workspace_conversation_membership() from public,anon,authenticated;
grant execute on function public.open_workspace_conversation(uuid) to authenticated;
