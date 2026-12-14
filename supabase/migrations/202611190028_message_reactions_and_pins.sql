alter table public.conversations add column pinned_message_id bigint references public.messages(id) on delete set null;

create table public.message_reactions (
  message_id bigint references public.messages on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  emoji text not null check(emoji in ('👍','✅','❤️')),
  primary key(message_id,user_id)
);
alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon,authenticated;
grant select on public.message_reactions to authenticated;
create policy message_reactions_read on public.message_reactions for select to authenticated using(
  exists(select 1 from public.messages m where m.id=message_id and public.in_conversation(m.conversation_id))
);

create function public.set_message_reaction(target uuid, message_id bigint, choice text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.in_conversation(target) or not exists(select 1 from public.messages where id=message_id and conversation_id=target)
    then raise exception 'Permission denied'; end if;
  if choice is null then
    delete from public.message_reactions m where m.message_id=set_message_reaction.message_id and m.user_id=auth.uid();
  else
    insert into public.message_reactions values(message_id,auth.uid(),choice)
      on conflict on constraint message_reactions_pkey do update set emoji=excluded.emoji;
  end if;
end $$;

create function public.pin_conversation_message(target uuid, message_id bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.conversations where id=target for update;
  if not public.in_conversation(target) or not exists(
    select 1 from public.conversations c join public.conversation_members m on m.conversation_id=c.id
    where c.id=target and m.user_id=auth.uid() and (c.direct_key is not null or m.is_manager)
  ) then raise exception 'Only the group manager can change its pin'; end if;
  if message_id is not null and not exists(select 1 from public.messages where id=message_id and conversation_id=target)
    then raise exception 'Choose a message in this conversation'; end if;
  update public.conversations set pinned_message_id=message_id where id=target;
end $$;

revoke all on function public.set_message_reaction(uuid,bigint,text),public.pin_conversation_message(uuid,bigint) from public,anon,authenticated;
grant execute on function public.set_message_reaction(uuid,bigint,text),public.pin_conversation_message(uuid,bigint) to authenticated;

alter table public.announcement_recipients drop constraint announcement_recipients_user_id_fkey;
alter table public.announcement_recipients add foreign key(user_id) references public.profiles on delete cascade;

-- INSERT RETURNING evaluates the row before the AFTER INSERT release trigger.
alter policy announcements_read on public.announcements using (
  (author_id=auth.uid() and public.can('notices:manage')) or public.sees_announcement(id)
);
