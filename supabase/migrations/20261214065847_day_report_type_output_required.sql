-- When true, a day-report entry of this work type must fill
-- 成果類型, 成果數量, and 成果狀態 together. Proof files stay optional.

ALTER TABLE public.day_report_type
  ADD COLUMN IF NOT EXISTS output_required boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.day_report_type.output_required IS
  'When true, day report entries of this type must fill output type, quantity, and status.';

NOTIFY pgrst, 'reload schema';
