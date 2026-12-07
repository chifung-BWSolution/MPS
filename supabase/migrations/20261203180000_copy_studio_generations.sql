-- AI文案工坊：每次成功產出記一筆，供頁首統計今日／7／14／30 天。
-- 只算使用者按下後成功的那一次；模型重試與失敗不在這張表。
-- 不改既有表。回滾：DROP TABLE public.copy_studio_generations;

CREATE TABLE IF NOT EXISTS public.copy_studio_generations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT copy_studio_generations_kind_check
    CHECK (kind IN ('ad', 'hk'))
);

COMMENT ON TABLE public.copy_studio_generations IS
  'AI文案工坊生成次數。ad＝多角度轉寫成功；hk＝港式一鍵改寫成功。';

CREATE INDEX IF NOT EXISTS copy_studio_generations_created_at_idx
  ON public.copy_studio_generations (created_at DESC);

ALTER TABLE public.copy_studio_generations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "copy_studio_generations_select_authenticated" ON public.copy_studio_generations;
CREATE POLICY "copy_studio_generations_select_authenticated"
  ON public.copy_studio_generations FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "copy_studio_generations_insert_authenticated" ON public.copy_studio_generations;
CREATE POLICY "copy_studio_generations_insert_authenticated"
  ON public.copy_studio_generations FOR INSERT TO authenticated WITH CHECK (true);

GRANT SELECT, INSERT ON public.copy_studio_generations TO authenticated;
GRANT ALL ON public.copy_studio_generations TO service_role;
REVOKE ALL ON public.copy_studio_generations FROM anon;

-- 既有的成功模型呼叫補進 ad。之後只靠頁面成功時寫入，避免和模型重試重複計算。
DO $$
BEGIN
  IF to_regclass('public.ai_call_usage') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.copy_studio_generations LIMIT 1)
  THEN
    INSERT INTO public.copy_studio_generations (kind, created_at)
    SELECT 'ad', created_at
    FROM public.ai_call_usage
    WHERE feature = 'ad-creative-writer'
      AND operation = 'generate_copy'
      AND status = 'ok';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
