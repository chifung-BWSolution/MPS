-- Tool-center feedback loop: stable module ids, micro ratings, developer replies,
-- and a staff-only read path. Existing rows and tables stay in place.

alter table public.mps_system_feedback
  add column if not exists module_id text,
  add column if not exists sub_module_id text,
  add column if not exists category text,
  add column if not exists sentiment text,
  add column if not exists context_meta jsonb,
  add column if not exists admin_reply text,
  add column if not exists replied_at timestamptz,
  add column if not exists replied_by_email text,
  add column if not exists status_updated_at timestamptz,
  add column if not exists staff_seen_at timestamptz;

update public.mps_system_feedback
set category = 'general'
where category is null;

alter table public.mps_system_feedback
  alter column category set default 'general';

alter table public.mps_system_feedback
  alter column category set not null;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'mps_system_feedback'
      and con.contype = 'c'
      and (
        con.conname in (
          'mps_system_feedback_module_id_check',
          'mps_system_feedback_sub_module_id_check',
          'mps_system_feedback_category_check',
          'mps_system_feedback_sentiment_check',
          'mps_system_feedback_admin_reply_check',
          'mps_system_feedback_content_check'
        )
        or pg_get_constraintdef(con.oid) ilike '%body ~%'
        or pg_get_constraintdef(con.oid) ilike '%char_length(module_id)%'
        or pg_get_constraintdef(con.oid) ilike '%char_length(sub_module_id)%'
        or pg_get_constraintdef(con.oid) ilike '%char_length(admin_reply)%'
        or pg_get_constraintdef(con.oid) ilike '%category in%'
        or pg_get_constraintdef(con.oid) ilike '%sentiment in%'
      )
  loop
    execute format('alter table public.mps_system_feedback drop constraint %I', constraint_name);
  end loop;
end $$;

alter table public.mps_system_feedback
  add constraint mps_system_feedback_module_id_check check (char_length(module_id) <= 64),
  add constraint mps_system_feedback_sub_module_id_check check (char_length(sub_module_id) <= 80),
  add constraint mps_system_feedback_category_check
    check (category in ('bug', 'ai_quality', 'ux', 'feature_wish', 'micro_rating', 'general')),
  add constraint mps_system_feedback_sentiment_check check (sentiment in ('up', 'down')),
  add constraint mps_system_feedback_admin_reply_check check (char_length(admin_reply) <= 2000),
  add constraint mps_system_feedback_content_check
    check (rating is not null or sentiment is not null or body ~ '[^[:space:]]');

create index if not exists mps_system_feedback_submitter_idx
  on public.mps_system_feedback (submitted_by, created_at desc);
create index if not exists mps_system_feedback_module_tool_idx
  on public.mps_system_feedback (module_id, sub_module_id, created_at desc);

grant update (admin_reply) on public.mps_system_feedback to authenticated;

drop function if exists public.mps_submit_system_feedback(uuid, text, smallint, text, smallint);
drop function if exists public.mps_submit_system_feedback(uuid, text, smallint, text);
drop function if exists mps_feedback_private.submit(uuid, text, smallint, text, smallint);
drop function if exists mps_feedback_private.submit(uuid, text, smallint, text);
drop function if exists public.mps_submit_system_feedback_with_images(uuid, text, smallint, text, text[]);
drop function if exists mps_feedback_private.submit_with_images(uuid, text, smallint, text, text[]);

create function mps_feedback_private.submit(
  p_request_id uuid,
  p_body text,
  p_urgency smallint,
  p_page_label text,
  p_rating smallint default null,
  p_module_id text default null,
  p_sub_module_id text default null,
  p_category text default null,
  p_sentiment text default null,
  p_context_meta jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  receipt uuid;
  message text := btrim(coalesce(p_body, ''));
  page_label_value text := nullif(btrim(coalesce(p_page_label, '')), '');
  module_value text := nullif(btrim(coalesce(p_module_id, '')), '');
  sub_value text := nullif(btrim(coalesce(p_sub_module_id, '')), '');
  category_value text := coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'general');
begin
  if actor is null or not mps_feedback_private.is_staff() then
    raise exception 'feedback_permission_denied' using errcode = '42501';
  end if;
  if p_urgency is null or p_urgency not between 1 and 3
    or (p_rating is not null and p_rating not between 1 and 5)
    or char_length(message) > 4000
    or (page_label_value is not null and char_length(page_label_value) > 160)
    or (module_value is not null and char_length(module_value) > 64)
    or (sub_value is not null and char_length(sub_value) > 80)
    or category_value not in ('bug', 'ai_quality', 'ux', 'feature_wish', 'micro_rating', 'general')
    or (p_sentiment is not null and p_sentiment not in ('up', 'down'))
    or (p_rating is null and p_sentiment is null and message !~ '[^[:space:]]')
    or (
      p_context_meta is not null
      and (
        jsonb_typeof(p_context_meta) <> 'object'
        or octet_length(p_context_meta::text) > 8000
      )
    ) then
    raise exception 'feedback_invalid' using errcode = '22023';
  end if;

  insert into public.mps_system_feedback (
    request_id, submitted_by, submitter_email, body, urgency, page_label, rating,
    module_id, sub_module_id, category, sentiment, context_meta, staff_seen_at
  )
  values (
    p_request_id, actor, auth.jwt()->>'email', message, p_urgency, page_label_value, p_rating,
    module_value, sub_value, category_value, p_sentiment, p_context_meta, pg_catalog.now()
  )
  on conflict (submitted_by, request_id) do nothing
  returning id into receipt;

  if receipt is null then
    select id into receipt
    from public.mps_system_feedback
    where submitted_by = actor
      and request_id = p_request_id
      and body = message
      and urgency = p_urgency
      and rating is not distinct from p_rating
      and page_label is not distinct from page_label_value
      and module_id is not distinct from module_value
      and sub_module_id is not distinct from sub_value
      and category = category_value
      and sentiment is not distinct from p_sentiment
      and context_meta is not distinct from p_context_meta;
    if receipt is null then
      raise exception 'feedback_request_conflict' using errcode = '23505';
    end if;
  end if;
  return receipt;
end;
$$;

create function public.mps_submit_system_feedback(
  p_request_id uuid,
  p_body text,
  p_urgency smallint,
  p_page_label text,
  p_rating smallint default null,
  p_module_id text default null,
  p_sub_module_id text default null,
  p_category text default null,
  p_sentiment text default null,
  p_context_meta jsonb default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select mps_feedback_private.submit(
    p_request_id, p_body, p_urgency, p_page_label, p_rating,
    p_module_id, p_sub_module_id, p_category, p_sentiment, p_context_meta
  );
$$;

create function mps_feedback_private.submit_with_images(
  p_request_id uuid,
  p_body text,
  p_urgency smallint,
  p_page_label text,
  p_images text[],
  p_rating smallint default null,
  p_module_id text default null,
  p_sub_module_id text default null,
  p_category text default null,
  p_sentiment text default null,
  p_context_meta jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  receipt uuid;
  image text;
  content bytea;
  mime text;
begin
  if auth.uid() is null or not mps_feedback_private.is_staff() then
    raise exception 'feedback_permission_denied' using errcode = '42501';
  end if;
  if p_images is null or cardinality(p_images) not between 1 and 3
    or array_ndims(p_images) <> 1 then
    raise exception 'feedback_invalid_images' using errcode = '22023';
  end if;

  foreach image in array p_images loop
    if image is null or octet_length(image) > 2796230 then
      raise exception 'feedback_invalid_image' using errcode = '22023';
    end if;
    mime := split_part(image, ',', 1);
    if mime not in ('data:image/png;base64', 'data:image/jpeg;base64', 'data:image/webp;base64', 'data:image/gif;base64')
      or split_part(image, ',', 3) <> '' then
      raise exception 'feedback_invalid_image' using errcode = '22023';
    end if;
    content := decode(split_part(image, ',', 2), 'base64');
    if octet_length(content) > 2097152 or not (case mime
      when 'data:image/png;base64' then substr(content, 1, 8) = decode('89504e470d0a1a0a', 'hex')
      when 'data:image/jpeg;base64' then substr(content, 1, 3) = decode('ffd8ff', 'hex')
      when 'data:image/webp;base64' then substr(content, 1, 4) = decode('52494646', 'hex')
        and substr(content, 9, 4) = decode('57454250', 'hex')
      when 'data:image/gif;base64' then substr(content, 1, 6) in (decode('474946383761', 'hex'), decode('474946383961', 'hex'))
      else false
    end) then
      raise exception 'feedback_invalid_image' using errcode = '22023';
    end if;
  end loop;

  receipt := mps_feedback_private.submit(
    p_request_id, p_body, p_urgency, p_page_label, p_rating,
    p_module_id, p_sub_module_id, p_category, p_sentiment, p_context_meta
  );
  insert into public.mps_system_feedback_images (feedback_id, images)
  values (receipt, p_images)
  on conflict (feedback_id) do nothing;

  if not found and not exists (
    select 1 from public.mps_system_feedback_images
    where feedback_id = receipt and images = p_images
  ) then
    raise exception 'feedback_request_conflict' using errcode = '23505';
  end if;
  return receipt;
end;
$$;

create function public.mps_submit_system_feedback_with_images(
  p_request_id uuid,
  p_body text,
  p_urgency smallint,
  p_page_label text,
  p_images text[],
  p_rating smallint default null,
  p_module_id text default null,
  p_sub_module_id text default null,
  p_category text default null,
  p_sentiment text default null,
  p_context_meta jsonb default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select mps_feedback_private.submit_with_images(
    p_request_id, p_body, p_urgency, p_page_label, p_images, p_rating,
    p_module_id, p_sub_module_id, p_category, p_sentiment, p_context_meta
  );
$$;

revoke all on function
  mps_feedback_private.submit(uuid, text, smallint, text, smallint, text, text, text, text, jsonb),
  public.mps_submit_system_feedback(uuid, text, smallint, text, smallint, text, text, text, text, jsonb),
  mps_feedback_private.submit_with_images(uuid, text, smallint, text, text[], smallint, text, text, text, text, jsonb),
  public.mps_submit_system_feedback_with_images(uuid, text, smallint, text, text[], smallint, text, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function
  mps_feedback_private.submit(uuid, text, smallint, text, smallint, text, text, text, text, jsonb),
  public.mps_submit_system_feedback(uuid, text, smallint, text, smallint, text, text, text, text, jsonb),
  mps_feedback_private.submit_with_images(uuid, text, smallint, text, text[], smallint, text, text, text, text, jsonb),
  public.mps_submit_system_feedback_with_images(uuid, text, smallint, text, text[], smallint, text, text, text, text, jsonb)
  to authenticated;

drop trigger if exists mps_system_feedback_status_history on public.mps_system_feedback;

create or replace function mps_feedback_private.record_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  status_changed boolean := new.status is distinct from old.status;
  old_reply text := nullif(btrim(coalesce(old.admin_reply, '')), '');
  new_reply text := nullif(btrim(coalesce(new.admin_reply, '')), '');
  reply_changed boolean := new_reply is distinct from old_reply;
begin
  new.admin_reply := new_reply;
  if status_changed then
    new.revision := old.revision + 1;
    new.status_updated_at := pg_catalog.now();
    insert into public.mps_system_feedback_history (
      feedback_id, revision, actor_id, actor_email, previous_status, status
    )
    values (old.id, new.revision, auth.uid(), auth.jwt()->>'email', old.status, new.status);
  end if;
  if reply_changed then
    new.replied_at := pg_catalog.now();
    new.replied_by_email := auth.jwt()->>'email';
    if not status_changed then
      new.revision := old.revision + 1;
    end if;
  end if;
  return new;
end;
$$;

create trigger mps_system_feedback_status_history
before update of status, admin_reply on public.mps_system_feedback
for each row execute function mps_feedback_private.record_status();

create function public.mps_list_my_system_feedback()
returns table (
  id uuid,
  module_id text,
  sub_module_id text,
  page_label text,
  category text,
  rating smallint,
  sentiment text,
  body text,
  status text,
  admin_reply text,
  replied_at timestamptz,
  status_updated_at timestamptz,
  staff_seen_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    feedback.id,
    feedback.module_id,
    feedback.sub_module_id,
    feedback.page_label,
    feedback.category,
    feedback.rating,
    feedback.sentiment,
    feedback.body,
    feedback.status,
    feedback.admin_reply,
    feedback.replied_at,
    feedback.status_updated_at,
    feedback.staff_seen_at,
    feedback.created_at
  from public.mps_system_feedback feedback
  where feedback.submitted_by = auth.uid()
    and mps_feedback_private.is_staff()
    and not (
      feedback.sentiment = 'up'
      and coalesce(feedback.body, '') = ''
      and feedback.rating is null
      and feedback.admin_reply is null
      and feedback.status_updated_at is null
    )
  order by feedback.created_at desc
  limit 50;
$$;

create function public.mps_count_my_feedback_updates()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.mps_system_feedback feedback
  where feedback.submitted_by = auth.uid()
    and mps_feedback_private.is_staff()
    and (feedback.status_updated_at is not null or feedback.replied_at is not null)
    and greatest(
      coalesce(feedback.status_updated_at, '-infinity'::timestamptz),
      coalesce(feedback.replied_at, '-infinity'::timestamptz)
    ) > coalesce(feedback.staff_seen_at, feedback.created_at);
$$;

create function public.mps_mark_my_feedback_seen()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_count integer;
begin
  if auth.uid() is null or not mps_feedback_private.is_staff() then
    return 0;
  end if;
  update public.mps_system_feedback
  set staff_seen_at = pg_catalog.now()
  where submitted_by = auth.uid()
    and (status_updated_at is not null or replied_at is not null)
    and greatest(
      coalesce(status_updated_at, '-infinity'::timestamptz),
      coalesce(replied_at, '-infinity'::timestamptz)
    ) > coalesce(staff_seen_at, created_at);
  get diagnostics updated_count = row_count;
  return updated_count;
end;
$$;

revoke all on function
  public.mps_list_my_system_feedback(),
  public.mps_count_my_feedback_updates(),
  public.mps_mark_my_feedback_seen()
  from public, anon, authenticated;
grant execute on function
  public.mps_list_my_system_feedback(),
  public.mps_count_my_feedback_updates(),
  public.mps_mark_my_feedback_seen()
  to authenticated;
