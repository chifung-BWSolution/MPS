-- 影片工具（腳本分鏡／分鏡提示詞／聲演提示詞）加入 DeepSeek 第三棒備援，
-- 放寬 llm_provider 列舉，讓備援結果可以正常寫入歷史。
-- 回滾：DELETE FROM public.film_prompt_generations WHERE llm_provider = 'deepseek';
--       並恢復 CHECK (llm_provider IN ('grok', 'gemini'))。

ALTER TABLE public.film_prompt_generations
  DROP CONSTRAINT IF EXISTS film_prompt_generations_provider_check;

ALTER TABLE public.film_prompt_generations
  ADD CONSTRAINT film_prompt_generations_provider_check
  CHECK (llm_provider IS NULL OR llm_provider IN ('grok', 'gemini', 'deepseek'));

NOTIFY pgrst, 'reload schema';
