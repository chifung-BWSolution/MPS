-- 分鏡提示詞與聲演提示詞：每次成功生成寫一筆歷史。
-- 參考圖不入庫。失敗與模型重試不寫。
-- 回滾：DROP TABLE public.film_prompt_generations;

CREATE TABLE IF NOT EXISTS public.film_prompt_generations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            text NOT NULL,
  title           text NOT NULL,
  input           jsonb NOT NULL,
  result          jsonb NOT NULL,
  llm_provider    text,
  llm_model       text,
  created_by      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_by_name text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT film_prompt_generations_kind_check
    CHECK (kind IN ('video', 'vo')),
  CONSTRAINT film_prompt_generations_provider_check
    CHECK (llm_provider IS NULL OR llm_provider IN ('grok', 'gemini'))
);

COMMENT ON TABLE public.film_prompt_generations IS
  '影片製作的生成歷史。video＝分鏡提示詞；vo＝聲演提示詞。';

CREATE INDEX IF NOT EXISTS film_prompt_generations_kind_created_at_idx
  ON public.film_prompt_generations (kind, created_at DESC);

ALTER TABLE public.film_prompt_generations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "film_prompt_generations_select_authenticated" ON public.film_prompt_generations;
CREATE POLICY "film_prompt_generations_select_authenticated"
  ON public.film_prompt_generations FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "film_prompt_generations_insert_authenticated" ON public.film_prompt_generations;
CREATE POLICY "film_prompt_generations_insert_authenticated"
  ON public.film_prompt_generations FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "film_prompt_generations_delete_authenticated" ON public.film_prompt_generations;
CREATE POLICY "film_prompt_generations_delete_authenticated"
  ON public.film_prompt_generations FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, DELETE ON public.film_prompt_generations TO authenticated;
GRANT ALL ON public.film_prompt_generations TO service_role;
REVOKE ALL ON public.film_prompt_generations FROM anon;

NOTIFY pgrst, 'reload schema';
