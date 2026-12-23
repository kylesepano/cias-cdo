-- Files are private and immutable after publication. Pending uploads are recoverable.
create table public.knowledge_files (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles,
  title text not null check(length(trim(title)) between 1 and 160),
  description text not null default '' check(length(description)<=4000),
  file_name text not null check(length(file_name) between 1 and 180 and file_name !~ '[/\\]'),
  file_size bigint not null check(file_size between 1 and 20971520),
  mime_type text not null,
  object_path text not null unique,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,
  check(archived_at is null or published_at is not null)
);
create index knowledge_files_published on public.knowledge_files(published_at desc,id);
create table public.knowledge_acknowledgements (
  file_id uuid not null references public.knowledge_files on delete cascade,
  user_id uuid not null references public.profiles,
  acknowledged_at timestamptz not null default now(),
  primary key(file_id,user_id)
);
alter table public.knowledge_files enable row level security;
alter table public.knowledge_acknowledgements enable row level security;
revoke all on public.knowledge_files,public.knowledge_acknowledgements from anon,authenticated;
grant select on public.knowledge_files,public.knowledge_acknowledgements to authenticated;
create policy knowledge_files_read on public.knowledge_files for select to authenticated
  using(public.ready() and (published_at is not null or author_id=auth.uid()));
create policy knowledge_acknowledgements_read on public.knowledge_acknowledgements for select to authenticated
  using(public.ready() and exists(select 1 from public.knowledge_files f where f.id=file_id and f.published_at is not null));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('cias-knowledge','cias-knowledge',false,20971520,array[
  'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain','text/csv','image/jpeg','image/png'
]);
create policy knowledge_object_read on storage.objects for select to authenticated
  using(bucket_id='cias-knowledge' and public.ready() and exists(
    select 1 from public.knowledge_files f where f.object_path=name and
      ((f.published_at is not null and f.archived_at is null) or f.author_id=auth.uid() and f.published_at is null)
  ));
-- Serialize upload/discard against publication so a concurrent storage delete
-- cannot remove the object while its owner publishes the file.
create function public.writes_pending_knowledge_object(object_name text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not public.ready() then return false; end if;
  perform 1 from public.knowledge_files where object_path=object_name and author_id=auth.uid() and published_at is null for share;
  return found;
end $$;
revoke all on function public.writes_pending_knowledge_object(text) from public,anon,authenticated;
grant execute on function public.writes_pending_knowledge_object(text) to authenticated;
create policy knowledge_object_upload on storage.objects for insert to authenticated
  with check(bucket_id='cias-knowledge' and public.writes_pending_knowledge_object(name));
-- No UPDATE policy: upsert cannot replace a file after it has been acknowledged.
create policy knowledge_object_discard on storage.objects for delete to authenticated
  using(bucket_id='cias-knowledge' and public.writes_pending_knowledge_object(name));

create function public.prepare_knowledge_file(file_title text,file_description text,original_name text,byte_size bigint,content_type text)
returns public.knowledge_files language plpgsql security definer set search_path='' as $$
declare result public.knowledge_files; target uuid:=gen_random_uuid();
begin
  if not public.ready() then raise exception 'Permission denied.' using errcode='42501'; end if;
  if content_type not in ('application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain','text/csv','image/jpeg','image/png') then
    raise exception 'Choose a PDF, Word, Excel, PowerPoint, text, CSV, JPG or PNG file.';
  end if;
  if content_type is distinct from (case lower(substring(original_name from '[^.]+$'))
    when 'pdf' then 'application/pdf' when 'doc' then 'application/msword'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xls' then 'application/vnd.ms-excel' when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'ppt' then 'application/vnd.ms-powerpoint' when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    when 'txt' then 'text/plain' when 'csv' then 'text/csv' when 'jpg' then 'image/jpeg' when 'jpeg' then 'image/jpeg' when 'png' then 'image/png'
    else null end) then raise exception 'The file type and extension do not match.'; end if;
  insert into public.knowledge_files(id,author_id,title,description,file_name,file_size,mime_type,object_path)
    values(target,auth.uid(),trim(file_title),trim(coalesce(file_description,'')),original_name,byte_size,content_type,
      auth.uid()::text||'/'||target::text||'/file') returning * into result;
  return result;
end $$;

create function public.publish_knowledge_file(target uuid) returns void
language plpgsql security definer set search_path='' as $$
declare item public.knowledge_files;
begin
  if not public.ready() then raise exception 'Permission denied.' using errcode='42501'; end if;
  select * into item from public.knowledge_files where id=target and author_id=auth.uid() for update;
  if not found then raise exception 'Upload unavailable.'; end if;
  if item.published_at is not null then return; end if;
  if not exists(select 1 from storage.objects o where o.bucket_id='cias-knowledge' and o.name=item.object_path
      and (o.metadata->>'size')::bigint=item.file_size and o.metadata->>'mimetype'=item.mime_type) then
    raise exception 'The uploaded file is missing or incomplete. Discard this upload and try again.';
  end if;
  update public.knowledge_files set published_at=now() where id=target;
  insert into public.activity_logs(actor_id,entity,entity_id,action) values(auth.uid(),'knowledge_file',target,'published');
  insert into public.notifications(recipient_id,title,href,dedupe_key)
    select id,'New knowledge sharing file','/knowledge?file='||target::text,'knowledge:'||target::text
    from public.profiles where active and id<>auth.uid() on conflict(recipient_id,dedupe_key) do nothing;
end $$;

create function public.acknowledge_knowledge_file(target uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.ready() then raise exception 'Permission denied.' using errcode='42501'; end if;
  perform 1 from public.knowledge_files where id=target and published_at is not null and archived_at is null
    and author_id<>auth.uid() for share;
  if not found then raise exception 'This file is unavailable for acknowledgment.'; end if;
  insert into public.knowledge_acknowledgements(file_id,user_id) values(target,auth.uid()) on conflict do nothing;
end $$;

create function public.archive_knowledge_file(target uuid,archive boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.ready() then raise exception 'Permission denied.' using errcode='42501'; end if;
  perform 1 from public.knowledge_files where id=target and published_at is not null
    and (author_id=auth.uid() or public.can('notices:manage')) for update;
  if not found then raise exception 'Permission denied.' using errcode='42501'; end if;
  update public.knowledge_files set archived_at=case when archive then coalesce(archived_at,now()) else null end where id=target;
  insert into public.activity_logs(actor_id,entity,entity_id,action)
    values(auth.uid(),'knowledge_file',target,case when archive then 'archived' else 'restored' end);
end $$;

create function public.discard_knowledge_upload(target uuid) returns void
language plpgsql security definer set search_path='' as $$
declare item public.knowledge_files;
begin
  if not public.ready() then raise exception 'Permission denied.' using errcode='42501'; end if;
  select * into item from public.knowledge_files where id=target and author_id=auth.uid() and published_at is null for update;
  if not found then raise exception 'Only your unfinished uploads can be discarded.'; end if;
  if exists(select 1 from storage.objects where bucket_id='cias-knowledge' and name=item.object_path) then
    raise exception 'Remove the unfinished file before discarding its upload.';
  end if;
  delete from public.knowledge_files where id=target;
end $$;

revoke all on function public.prepare_knowledge_file(text,text,text,bigint,text),public.publish_knowledge_file(uuid),
  public.acknowledge_knowledge_file(uuid),public.archive_knowledge_file(uuid,boolean),public.discard_knowledge_upload(uuid) from public,anon,authenticated;
grant execute on function public.prepare_knowledge_file(text,text,text,bigint,text),public.publish_knowledge_file(uuid),
  public.acknowledge_knowledge_file(uuid),public.archive_knowledge_file(uuid,boolean),public.discard_knowledge_upload(uuid) to authenticated;
