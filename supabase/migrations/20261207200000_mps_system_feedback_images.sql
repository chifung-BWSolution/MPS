create table public.mps_system_feedback_images (
  feedback_id uuid primary key references public.mps_system_feedback(id) on delete cascade,
  images text[] not null check (cardinality(images) between 1 and 3)
);

alter table public.mps_system_feedback_images enable row level security;
revoke all on public.mps_system_feedback_images from public, anon, authenticated;
grant select on public.mps_system_feedback_images to authenticated;

create policy mps_system_feedback_images_read
on public.mps_system_feedback_images for select to authenticated
using ((select mps_feedback_private.is_manager()));

create function mps_feedback_private.submit_with_images(
  p_request_id uuid, p_body text, p_urgency smallint, p_page_label text, p_images text[]
)
returns uuid language plpgsql security definer set search_path = '' as $$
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

  receipt := mps_feedback_private.submit(p_request_id, p_body, p_urgency, p_page_label, null::smallint);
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
  p_request_id uuid, p_body text, p_urgency smallint, p_page_label text, p_images text[]
)
returns uuid language sql security invoker set search_path = '' as $$
  select mps_feedback_private.submit_with_images(p_request_id, p_body, p_urgency, p_page_label, p_images);
$$;

revoke all on function mps_feedback_private.submit_with_images(uuid, text, smallint, text, text[]),
  public.mps_submit_system_feedback_with_images(uuid, text, smallint, text, text[]) from public, anon, authenticated;
grant execute on function mps_feedback_private.submit_with_images(uuid, text, smallint, text, text[]),
  public.mps_submit_system_feedback_with_images(uuid, text, smallint, text, text[]) to authenticated;
