-- Group inquiry forms as BW, FC, or WP, and align the name, phone, and company labels used in email subjects.

ALTER TABLE public.inquiry_forms
  ADD COLUMN IF NOT EXISTS department text;

UPDATE public.inquiry_forms
SET department = 'BW'
WHERE department IS NULL OR department NOT IN ('BW', 'FC', 'WP');

UPDATE public.inquiry_forms
SET department = 'WP'
WHERE name IN (
  '[WP] Wine Passions Services 網上報價',
  '[WP] 企業品酒會 + 活動策劃 Event Services 網上報價查詢',
  'Wine Partner 葡萄酒伙伴計劃 - 參加品酒 + 說明會表格',
  'Wine Passions - Contact Form'
);

UPDATE public.inquiry_forms
SET department = 'FC'
WHERE name IN (
  'Event + Catering 網上報價系統',
  'FC Catering + Lunch Box 餐飲到會+活動策劃網上查詢',
  'Food Channels 預約產品試食 / 訂購服務表格',
  'Food Channels 飲品物料 - 網上訂購快線',
  'Food Channels 餐廳開店策劃 - 預約與專業顧問會面',
  'Food Kitchen 工程 - 網上報價系統',
  '網上預約 - KOL Blogger 服務',
  '香港開餐廳工作坊 Food Channels Seminar'
);

ALTER TABLE public.inquiry_forms
  ALTER COLUMN department SET DEFAULT 'BW';

ALTER TABLE public.inquiry_forms
  ALTER COLUMN department SET NOT NULL;

ALTER TABLE public.inquiry_forms
  DROP CONSTRAINT IF EXISTS inquiry_forms_department_check;

ALTER TABLE public.inquiry_forms
  ADD CONSTRAINT inquiry_forms_department_check
  CHECK (department IN ('BW', 'FC', 'WP'));

COMMENT ON COLUMN public.inquiry_forms.department IS 'Form list group: BW, FC, or WP.';

UPDATE public.inquiry_form_fields AS field
SET label = '姓名',
    updated_at = now()
WHERE field.label IN ('姓名 Name', 'Name')
  AND NOT EXISTS (
    SELECT 1
    FROM public.inquiry_form_fields AS existing
    WHERE existing.form_id = field.form_id
      AND existing.label = '姓名'
      AND existing.id <> field.id
  );

UPDATE public.inquiry_form_fields AS field
SET label = '公司名稱',
    updated_at = now()
WHERE field.label IN (
    '公司/機構名稱',
    '品牌/公司名稱',
    '公司名稱 (如適用) Company',
    'Company Name'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.inquiry_form_fields AS existing
    WHERE existing.form_id = field.form_id
      AND existing.label = '公司名稱'
      AND existing.id <> field.id
  );

UPDATE public.inquiry_form_fields AS field
SET label = '聯絡電話',
    field_type = CASE WHEN field.field_type = 'text' THEN 'phone' ELSE field.field_type END,
    updated_at = now()
FROM (
  SELECT DISTINCT ON (candidate.form_id) candidate.id
  FROM public.inquiry_form_fields AS candidate
  WHERE candidate.label IN (
      '聯絡電話 Contact No.',
      '手提電話 (Whatsapp/SMS)',
      '手提電話 (WhatsApp)',
      '手提電話',
      'Telephone'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.inquiry_form_fields AS existing
      WHERE existing.form_id = candidate.form_id
        AND existing.label = '聯絡電話'
    )
  ORDER BY candidate.form_id,
    CASE candidate.label
      WHEN '聯絡電話 Contact No.' THEN 1
      WHEN '手提電話 (Whatsapp/SMS)' THEN 2
      WHEN '手提電話 (WhatsApp)' THEN 3
      WHEN '手提電話' THEN 4
      WHEN 'Telephone' THEN 5
      ELSE 9
    END,
    candidate.sort_order
) AS picked
WHERE field.id = picked.id;

UPDATE public.inquiry_forms
SET asana_task_name_template = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
      asana_task_name_template,
      '{{field:姓名 Name}}', '{{field:姓名}}'),
      '{{field:Name}}', '{{field:姓名}}'),
      '{{field:公司/機構名稱}}', '{{field:公司名稱}}'),
      '{{field:品牌/公司名稱}}', '{{field:公司名稱}}'),
      '{{field:公司名稱 (如適用) Company}}', '{{field:公司名稱}}'),
      '{{field:Company Name}}', '{{field:公司名稱}}'),
      '{{field:聯絡電話 Contact No.}}', '{{field:聯絡電話}}'),
      '{{field:手提電話 (Whatsapp/SMS)}}', '{{field:聯絡電話}}'),
      '{{field:手提電話 (WhatsApp)}}', '{{field:聯絡電話}}'),
      '{{field:Telephone}}', '{{field:聯絡電話}}')
WHERE asana_task_name_template ~ '\{\{field:(姓名 Name|Name|公司/機構名稱|品牌/公司名稱|公司名稱 \(如適用\) Company|Company Name|聯絡電話 Contact No\.|手提電話 \(Whatsapp/SMS\)|手提電話 \(WhatsApp\)|Telephone)\}\}';

UPDATE public.inquiry_forms
SET asana_task_name_template = replace(asana_task_name_template, '{{field:手提電話}}', '{{field:聯絡電話}}')
WHERE asana_task_name_template LIKE '%{{field:手提電話}}%';

UPDATE public.inquiry_form_fields AS field
SET label = '公司名稱',
    updated_at = now()
FROM (
  SELECT DISTINCT ON (candidate.form_id) candidate.id
  FROM public.inquiry_form_fields AS candidate
  WHERE candidate.label IN ('機構名稱', '學校名稱', '餐廳品牌 / 店名', '品牌名稱')
    AND NOT EXISTS (
      SELECT 1
      FROM public.inquiry_form_fields AS existing
      WHERE existing.form_id = candidate.form_id
        AND existing.label = '公司名稱'
    )
  ORDER BY candidate.form_id,
    CASE candidate.label
      WHEN '機構名稱' THEN 1
      WHEN '學校名稱' THEN 2
      WHEN '餐廳品牌 / 店名' THEN 3
      WHEN '品牌名稱' THEN 4
      ELSE 9
    END,
    candidate.sort_order
) AS picked
WHERE field.id = picked.id;

UPDATE public.inquiry_forms
SET asana_task_name_template = replace(replace(replace(replace(
      asana_task_name_template,
      '{{field:機構名稱}}', '{{field:公司名稱}}'),
      '{{field:學校名稱}}', '{{field:公司名稱}}'),
      '{{field:餐廳品牌 / 店名}}', '{{field:公司名稱}}'),
      '{{field:品牌名稱}}', '{{field:公司名稱}}')
WHERE asana_task_name_template ~ '\{\{field:(機構名稱|學校名稱|餐廳品牌 / 店名|品牌名稱)\}\}';
