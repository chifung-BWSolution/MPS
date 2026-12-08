-- 擴充 film_prompt_generations 支援腳本分鏡生成（kind = 'storyboard'）
-- 回滾：DELETE FROM public.film_prompt_generations WHERE kind = 'storyboard'; 並恢復原 CHECK (kind IN ('video', 'vo'))

ALTER TABLE public.film_prompt_generations
  DROP CONSTRAINT IF EXISTS film_prompt_generations_kind_check;

ALTER TABLE public.film_prompt_generations
  ADD CONSTRAINT film_prompt_generations_kind_check
  CHECK (kind IN ('storyboard', 'video', 'vo'));

COMMENT ON TABLE public.film_prompt_generations IS
  '影片製作的生成歷史。storyboard＝腳本分鏡生成；video＝分鏡提示詞生成；vo＝聲演提示詞生成。';

NOTIFY pgrst, 'reload schema';
