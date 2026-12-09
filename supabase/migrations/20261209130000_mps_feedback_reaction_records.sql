-- General flower reactions are real feedback records and should remain visible in
-- "My feedback". Only pure AI thumb-up micro votes stay hidden as non-actionable.
create or replace function public.mps_list_my_system_feedback()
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
      feedback.category = 'micro_rating'
      and feedback.sentiment = 'up'
      and coalesce(feedback.body, '') = ''
      and feedback.rating is null
      and feedback.admin_reply is null
      and feedback.status_updated_at is null
    )
  order by feedback.created_at desc
  limit 50;
$$;
