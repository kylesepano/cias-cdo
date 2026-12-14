create table public.message_mentions (
  message_id bigint references public.messages on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  primary key(message_id,user_id)
);
create index message_mentions_recipient on public.message_mentions(user_id,message_id);
alter table public.message_mentions enable row level security;
revoke all on public.message_mentions from public,anon,authenticated;
grant select on public.message_mentions to authenticated;
create policy message_mentions_read on public.message_mentions for select to authenticated using(
  exists(select 1 from public.messages m where m.id=message_id and public.in_conversation(m.conversation_id))
);

create function public.replace_chat_mentions(target uuid, message_id bigint, recipients uuid[])
returns void language plpgsql security definer set search_path='' as $$
begin
  recipients := coalesce(recipients,'{}');
  if exists(
    select 1 from unnest(recipients) requested(id)
    where requested.id is null or requested.id=auth.uid() or not exists(
      select 1 from public.conversation_members m join public.profiles p on p.id=m.user_id
      join public.conversations c on c.id=m.conversation_id
      where m.conversation_id=target and m.user_id=requested.id and p.active and not p.must_change_password
        and (c.workspace_id is null or exists(select 1 from public.audit_engagement_members w
          where w.engagement_id=c.workspace_id and w.user_id=m.user_id))
    )
  ) then raise exception 'Mention current conversation members'; end if;

  with removed as (
    delete from public.message_mentions m
    where m.message_id=replace_chat_mentions.message_id and m.user_id<>all(recipients) returning m.user_id
  )
  update public.notifications n set read_at=now() from removed
  where n.recipient_id=removed.user_id and n.dedupe_key='mention:'||message_id and n.read_at is null;

  with added as (
    insert into public.message_mentions(message_id,user_id)
      select distinct replace_chat_mentions.message_id,r.id from unnest(recipients) r(id)
      on conflict do nothing returning user_id
  )
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select added.user_id,'You were mentioned','/messages?chat='||target||'&message='||message_id,'mention:'||message_id
    from added join public.conversation_members m on m.user_id=added.user_id and m.conversation_id=target
    where not m.muted
    on conflict(recipient_id,dedupe_key) do nothing;
end $$;

create function public.send_chat_message_with_mentions(target uuid,message_body text,replied_to bigint,mentions uuid[])
returns bigint language plpgsql security definer set search_path='' as $$
declare saved_id bigint;
begin
  saved_id := public.send_chat_message(target,message_body,replied_to);
  perform public.replace_chat_mentions(target,saved_id,mentions);
  return saved_id;
end $$;

create function public.edit_chat_message_with_mentions(target uuid,message_id bigint,message_body text,mentions uuid[])
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.edit_chat_message(target,message_id,message_body);
  perform public.replace_chat_mentions(target,message_id,mentions);
end $$;

-- Deliver the generic message alert after mention recipients have been saved.
drop trigger notify_chat_message on public.messages;
create or replace function public.notify_chat_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select p.id,'New message','/messages?chat='||new.conversation_id,'chat:'||new.conversation_id
    from public.conversation_members m join public.profiles p on p.id=m.user_id
    join public.conversations c on c.id=m.conversation_id
    where m.conversation_id=new.conversation_id and not m.muted and p.active and p.id<>new.author_id
      and not exists(select 1 from public.message_mentions mention where mention.message_id=new.id and mention.user_id=p.id)
      and (c.workspace_id is null or (not p.must_change_password and exists(
        select 1 from public.audit_engagement_members w where w.engagement_id=c.workspace_id and w.user_id=m.user_id
      )))
    on conflict(recipient_id,dedupe_key) do update set read_at=null,created_at=now();
  return new;
end $$;
create constraint trigger notify_chat_message after insert on public.messages deferrable initially deferred
  for each row execute function public.notify_chat_message();

create or replace function public.mark_conversation(target uuid, through_id bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.conversations where id=target for update;
  if not public.in_conversation(target) or not exists (
    select 1 from public.messages where conversation_id=target and id=through_id
  ) then return; end if;
  update public.conversation_members set last_read_id=greatest(last_read_id,through_id)
    where conversation_id=target and user_id=auth.uid();
  update public.notifications n set read_at=now()
    where n.recipient_id=auth.uid() and n.read_at is null and n.dedupe_key in (
      select 'mention:'||mention.message_id from public.message_mentions mention join public.messages m on m.id=mention.message_id
      where mention.user_id=auth.uid() and m.conversation_id=target and m.id<=through_id
    );
  if not exists(select 1 from public.messages where conversation_id=target and id>through_id and author_id<>auth.uid()) then
    update public.notifications set read_at=now() where recipient_id=auth.uid()
      and dedupe_key='chat:'||target and read_at is null;
  end if;
end $$;

create function public.clear_removed_member_mentions()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.notifications set read_at=now() where recipient_id=old.user_id and read_at is null
    and href like '/messages?chat='||old.conversation_id||'&message=%' and dedupe_key like 'mention:%';
  return old;
end $$;
create trigger clear_removed_member_mentions after delete on public.conversation_members
  for each row execute function public.clear_removed_member_mentions();

revoke all on function public.replace_chat_mentions(uuid,bigint,uuid[]),
  public.send_chat_message_with_mentions(uuid,text,bigint,uuid[]),public.edit_chat_message_with_mentions(uuid,bigint,text,uuid[]),
  public.clear_removed_member_mentions() from public,anon,authenticated;
grant execute on function public.send_chat_message_with_mentions(uuid,text,bigint,uuid[]),
  public.edit_chat_message_with_mentions(uuid,bigint,text,uuid[]) to authenticated;
