alter table public.conversation_members
  add column muted boolean not null default false,
  add column archived boolean not null default false;
alter table public.messages
  add column reply_to bigint references public.messages(id) on delete set null,
  add column edited_at timestamptz;

create function public.save_conversation_preferences(target uuid, mute boolean, archive boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.in_conversation(target) then raise exception 'Permission denied'; end if;
  update public.conversation_members set muted=coalesce(mute,muted),archived=coalesce(archive,archived)
    where conversation_id=target and user_id=auth.uid();
end $$;

create function public.send_chat_message(target uuid, message_body text, replied_to bigint)
returns bigint language plpgsql security definer set search_path='' as $$
declare message_id bigint;
begin
  perform 1 from public.conversations where id=target for update;
  if not public.in_conversation(target) then raise exception 'Permission denied'; end if;
  if replied_to is not null and not exists(select 1 from public.messages where id=replied_to and conversation_id=target)
    then raise exception 'Choose a message in this conversation'; end if;
  insert into public.messages(conversation_id,body,reply_to) values(target,trim(message_body),replied_to) returning id into message_id;
  return message_id;
end $$;

create function public.edit_chat_message(target uuid, message_id bigint, message_body text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.conversations where id=target for update;
  if not public.in_conversation(target) then raise exception 'Permission denied'; end if;
  update public.messages set body=trim(message_body),edited_at=now()
    where id=message_id and conversation_id=target and author_id=auth.uid();
  if not found then raise exception 'Choose one of your own messages'; end if;
end $$;

create function public.conversation_previews()
returns table(conversation_id uuid, body text, sent_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select c.id,m.body,m.created_at
  from public.conversation_members mine join public.conversations c on c.id=mine.conversation_id
  cross join lateral (
    select body,created_at from public.messages where conversation_id=c.id order by id desc limit 1
  ) m
  where mine.user_id=auth.uid()
$$;

create function public.notify_chat_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select p.id,'New message','/messages?chat='||new.conversation_id,'chat:'||new.conversation_id
    from public.conversation_members m join public.profiles p on p.id=m.user_id
    where m.conversation_id=new.conversation_id and not m.muted and p.active and p.id<>new.author_id
    on conflict(recipient_id,dedupe_key) do update set read_at=null,created_at=now();
  return new;
end $$;
create trigger notify_chat_message after insert on public.messages for each row execute function public.notify_chat_message();

create or replace function public.mark_conversation(target uuid, through_id bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.conversations where id=target for update;
  if not public.in_conversation(target) or not exists (
    select 1 from public.messages where conversation_id=target and id=through_id
  ) then return; end if;
  update public.conversation_members set last_read_id=greatest(last_read_id,through_id)
    where conversation_id=target and user_id=auth.uid();
  if not exists(select 1 from public.messages where conversation_id=target and id>through_id and author_id<>auth.uid()) then
    update public.notifications set read_at=now() where recipient_id=auth.uid()
      and dedupe_key='chat:'||target and read_at is null;
  end if;
end $$;

revoke all on function public.save_conversation_preferences(uuid,boolean,boolean),public.send_chat_message(uuid,text,bigint),
  public.edit_chat_message(uuid,bigint,text),public.conversation_previews(),public.notify_chat_message()
  from public,anon,authenticated;
grant execute on function public.save_conversation_preferences(uuid,boolean,boolean),public.send_chat_message(uuid,text,bigint),
  public.edit_chat_message(uuid,bigint,text),public.conversation_previews() to authenticated;
