-- Corporate wine-event quote form copied from EmailMeForm Qr22p96d3dm3wa.

INSERT INTO public.inquiry_forms (
  id, name, description, created_by_name, published, submit_button_text, confirmation_message
) VALUES (
  '00000000-0000-4000-8000-00000000f046',
  '企業品酒會 + 活動策劃 Event Services 網上報價查詢',
  'Your Vision, Our Expertise - Since 2009',
  '示範',
  true,
  'Submit',
  '已收到，多謝你的資料。我們會盡快跟進。'
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  submit_button_text = EXCLUDED.submit_button_text,
  updated_at = now();

DELETE FROM public.inquiry_form_fields
WHERE form_id = '00000000-0000-4000-8000-00000000f046';

INSERT INTO public.inquiry_form_fields (
  form_id, label, field_type, required, placeholder, options, sort_order
) VALUES
  ('00000000-0000-4000-8000-00000000f046', '公司名稱', 'text', true, '', '{}', 0),
  ('00000000-0000-4000-8000-00000000f046', '姓名', 'text', true, '', '{}', 1),
  ('00000000-0000-4000-8000-00000000f046', '稱謂', 'radio', true, '', ARRAY['先生','小姐','女士','太太'], 2),
  ('00000000-0000-4000-8000-00000000f046', '聯絡電話', 'phone', true, '', '{}', 3),
  ('00000000-0000-4000-8000-00000000f046', '電郵地址', 'email', true, '', '{}', 4),
  ('00000000-0000-4000-8000-00000000f046', '活動性質', 'checkboxes', false, '', ARRAY['聚會或聯誼活動 Biz Gathering','公司開幕禮 Opening','晚宴 Dinner','產品發佈會 Launch Event','私人聚會 Private Event','聚餐 Dining Gathering','工作坊 Workshop','企業葡萄酒禮品 Gift for VIP','企業葡萄酒課程 Class for Team','展覽會 Expo','線上企業品酒會 Online','葡萄酒到會/站臺服務','其他場合 Others'], 5),
  ('00000000-0000-4000-8000-00000000f046', '活動對象', 'checkboxes', false, '', ARRAY['同事','管理層','客戶','重要客戶','朋友','外藉人士'], 6),
  ('00000000-0000-4000-8000-00000000f046', '活動內容', 'checkboxes', false, '', ARRAY['葡萄酒 Wine Tasting','頂級葡萄酒 Fine Wine','酒與美食 Wine & Dine','威士忌 Whisky','啤酒 Beer','日本清酒 Sake','其他想法'], 7),
  ('00000000-0000-4000-8000-00000000f046', '活動形式', 'checkboxes', false, '', ARRAY['Casual 參加者開心為主','Formal 商務接待形式','One Class 一節課程','1+1 Classes 兩節課程 (1節理論+1節晚餐)','3-Days Class 三天課程','6-Days Class 六天課程','3mth Classes 3個月課程','6mth Classes 半年課程','Others 其他形式'], 8),
  ('00000000-0000-4000-8000-00000000f046', '可能的活動地點', 'checkboxes', false, '', ARRAY['自己公司 Company Room','餐廳 Restaurant','酒店 Hotels','戶外場地 Outdoor','荃灣品酒室 (最多20人) Tasting Room','其他場地 Others'], 9),
  ('00000000-0000-4000-8000-00000000f046', '預算活動人數', 'text', false, '', '{}', 10),
  ('00000000-0000-4000-8000-00000000f046', '預算活動日期', 'text', false, '指定日期 / 預算月份均可', '{}', 11),
  ('00000000-0000-4000-8000-00000000f046', '預算費用', 'text', false, '每人平均預算 或 此活動的總預算金額 eg $300-$400/head or total $10000', '{}', 12),
  ('00000000-0000-4000-8000-00000000f046', '預算活動時段', 'radio', false, '', ARRAY['下午(大約2-5PM)','黃昏(大約5-8PM)','晚上(大約7-10PM)'], 13),
  ('00000000-0000-4000-8000-00000000f046', '要求服務', 'checkboxes', false, '', ARRAY['專業品酒師 Sommelier (粵語)','專業品酒師 Sommelier (普通話)','英語品酒師 Sommelier (English Speaker)','1+1品酒師 (Sommelier (English+ Chinese Speakers)','活動場地選擇 Venue Advice','美食到會資料 Catering','同事專車接送 Transportation','VIP禮品(+logo)服務 Premium'], 14),
  ('00000000-0000-4000-8000-00000000f046', '人手安排', 'checkboxes', false, '', ARRAY['[已包括] 流程主任 Rundown Supervisor','侍應到場 Waiter on Site','自有人手 Self Manpower','活動助理 Helper','現場司儀 MC','遊戲節目主持 Game Host','不定時需要 Not Regular','未知 Not yet decided'], 15),
  ('00000000-0000-4000-8000-00000000f046', '美食到會 (由12人起訂)', 'checkboxes', false, '(美食到會由15人起訂)', ARRAY['自行安排 Self Arrangement','送酒小食盒 $50-80/head - Snacks','芝士拼盤 $80/head - Cheese Platter','到會下午茶 $150/head Happy Hour','燒味 $50/head - BBQ  Food','中式晚餐 $250/head - Chinese Food Dinner','西式晚餐 $200/head - Western Food Dinner','中西式晚餐 $220/head - Fusion Food'], 16),
  ('00000000-0000-4000-8000-00000000f046', '活動策劃', 'checkboxes', false, '', ARRAY['自行安排 Self Arrangement','影相背景牆 Backdrop','現場佈置裝飾 Decoration','化妝師 Makeup','博客或媒體到場 Blogger & Media','活動場地選擇 Venue Advice','專業品酒師 Sommelier','派對魔術表演 Party Magic Show','現場扭氣球 Balloon Twisting','面部 / 身體彩繪 Artist','VIP禮品 (+logo) Premium','不需要'], 17),
  ('00000000-0000-4000-8000-00000000f046', '預算活動日期', 'text', false, '指定日期 / 預算月份均可', '{}', 18),
  ('00000000-0000-4000-8000-00000000f046', '特別需要或留言', 'textarea', false, '', '{}', 19),
  ('00000000-0000-4000-8000-00000000f046', '了解條款及政策', 'section', false, '', '{}', 20),
  ('00000000-0000-4000-8000-00000000f046', '謹此聲明活動內所有參與的人士都年滿 18 歲或以上', 'terms', true, '', '{}', 21),
  ('00000000-0000-4000-8000-00000000f046', '本人確認已經細閱、明白及同意網上購物條款及細則及私隱政策，及個人資料的收集及使用', 'terms', true, '', '{}', 22);

INSERT INTO public.inquiry_form_links (
  id, form_id, url, website_id, sort_order, slug_prefix, slug_code
) VALUES (
  '00000000-0000-4000-8000-00000000f047',
  '00000000-0000-4000-8000-00000000f046',
  '/inquiry/wine-event_quote-k4p7',
  'ws44',
  0,
  'wine-event_quote-',
  'k4p7'
)
ON CONFLICT (id) DO UPDATE SET
  website_id = EXCLUDED.website_id,
  slug_prefix = EXCLUDED.slug_prefix,
  slug_code = EXCLUDED.slug_code,
  updated_at = now();
