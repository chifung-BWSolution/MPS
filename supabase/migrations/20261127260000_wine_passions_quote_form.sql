-- Sample form copied from the live Wine Passions EmailMeForm quote form.

INSERT INTO public.inquiry_forms (
  id, name, description, created_by_name, published, submit_button_text, confirmation_message
) VALUES (
  '00000000-0000-4000-8000-00000000f044',
  'Wine Passions Services 網上報價',
  '為個人/公司找最適合的好酒及品酒服務, 直送香港及國內',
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
WHERE form_id = '00000000-0000-4000-8000-00000000f044';

INSERT INTO public.inquiry_form_fields (
  form_id, label, field_type, required, placeholder, options, sort_order
) VALUES
  ('00000000-0000-4000-8000-00000000f044', '姓名', 'text', true, '', '{}', 0),
  ('00000000-0000-4000-8000-00000000f044', '稱謂', 'radio', true, '', ARRAY['先生','小姐','女士','太太'], 1),
  ('00000000-0000-4000-8000-00000000f044', '電郵地址', 'email', true, '', '{}', 2),
  ('00000000-0000-4000-8000-00000000f044', '聯絡電話', 'phone', true, '', '{}', 3),
  ('00000000-0000-4000-8000-00000000f044', '現有客戶', 'radio', false, '', ARRAY['是','否'], 4),
  ('00000000-0000-4000-8000-00000000f044', '服務地區', 'radio', true, '', ARRAY['香港','大灣區城市','其他內地城市','澳門'], 5),
  ('00000000-0000-4000-8000-00000000f044', '需要服務日期', 'radio', true, '', ARRAY['即日需要','2-3天內','一個星期內','兩星期內','一個月內','2-3個月內','3-6個月內','未有規劃時間'], 6),
  ('00000000-0000-4000-8000-00000000f044', '預算需要酒的總數量', 'radio', true, '', ARRAY['1-2支','3-6支','12支','12-24支','24-48支','48-72支','100-150支','200-300支','500-600支','未決定'], 7),
  ('00000000-0000-4000-8000-00000000f044', '酒的價錢', 'checkboxes', true, '', ARRAY['$60-$80','$80-100','$100-150','$150-$200','$200-300','$300-500','$500-800','$800-$2000','$2000以上'], 8),
  ('00000000-0000-4000-8000-00000000f044', '使用場合', 'checkboxes', true, '', ARRAY['VIP送禮','商業酒會','婚宴酒會','餐廳用酒','團購報價','酒店/會所','行業分銷商','私人Party','個人飲用/收藏','員工獎勵','其他用途'], 9),
  ('00000000-0000-4000-8000-00000000f044', '飲葡萄酒目標- 飲酒經驗', 'radio', false, '', ARRAY['經驗豐富','應該識飲','大部份很少飲','不知道'], 10),
  ('00000000-0000-4000-8000-00000000f044', '現場品酒師講解服務', 'radio', false, '', ARRAY['需要','不需要','未確定'], 11),
  ('00000000-0000-4000-8000-00000000f044', '需要的酒款式', 'checkboxes', false, '', ARRAY['紅酒 Red Wine','白酒 White Wine','氣酒 Sparkling','甜酒 Sweet/Dessert','高級酒 (每支$400以上)','名莊酒 (每支$800以上)','威士忌','啤酒','中國白酒','日本清酒','酒禮品包裝','其他酒款'], 12),
  ('00000000-0000-4000-8000-00000000f044', '那裡認識Wine Passions', 'checkboxes', false, '', ARRAY['Google廣告','Facebook廣告','網頁瀏覽','電台節目','雜誌廣告','朋友介紹','品酒活動','展覽會','其他'], 13),
  ('00000000-0000-4000-8000-00000000f044', '特別需要或留言', 'textarea', false, '', '{}', 14),
  ('00000000-0000-4000-8000-00000000f044', '謹此聲明本人已年滿 18 歲', 'terms', true, '', '{}', 15),
  ('00000000-0000-4000-8000-00000000f044', '本人確認已經細閱、明白及同意網上購物條款及細則及私隱政策，及個人資料的收集及使用', 'terms', true, '', '{}', 16);

INSERT INTO public.inquiry_form_links (
  id, form_id, url, website_id, sort_order
) VALUES (
  '00000000-0000-4000-8000-00000000f045',
  '00000000-0000-4000-8000-00000000f044',
  '/inquiry/00000000-0000-4000-8000-00000000f045',
  'ws44',
  0
)
ON CONFLICT (id) DO UPDATE SET
  website_id = EXCLUDED.website_id,
  url = EXCLUDED.url,
  updated_at = now();
