-- The pending queue is no longer read or written. Interview hours stay on
-- kol_apply.report_hours, and work reports are filled in directly.

DROP TABLE IF EXISTS public.pending_report_items CASCADE;

NOTIFY pgrst, 'reload schema';
