-- Broaden only the original shopping prompts. Keep editors' custom prompts intact.
UPDATE public.hotspot_boards
SET reader_question = '美妝產品、妝容、護膚或品牌活動有甚麼具體變化？香港讀者能從中了解或實際體驗甚麼？', updated_at = now()
WHERE slug = 'beauty' AND reader_question = '香港讀者想買這件美妝產品時，哪個色號、價位與試色渠道最值得？';

UPDATE public.hotspot_boards
SET reader_question = '新系列、設計、造型或品牌合作帶來甚麼變化？哪個細節值得香港讀者留意？', updated_at = now()
WHERE slug = 'fashion' AND reader_question = '這件單品在香港怎樣穿、哪裡買、值不值得這個價？';
