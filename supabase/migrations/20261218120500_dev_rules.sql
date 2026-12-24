-- 志豐開發規則. The page at #system-dev/dev-rules reads and writes this table.
-- Seeded from src/lib/devRules. ON CONFLICT does not overwrite later edits.

CREATE TABLE public.dev_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  type text NOT NULL,
  scope text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  source_name text NOT NULL,
  source_url text NOT NULL,
  sort_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dev_rules_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,80}$'),
  CONSTRAINT dev_rules_type_known CHECK (type IN ('system', 'website', 'shopify', 'client-project', 'ads-seo', 'tools', 'security', 'training')),
  CONSTRAINT dev_rules_scope_known CHECK (scope IN ('process', 'layout', 'frontend', 'backend', 'api', 'tools', 'seo', 'security', 'accounts', 'training')),
  CONSTRAINT dev_rules_title_length CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 200),
  CONSTRAINT dev_rules_body_length CHECK (char_length(btrim(body)) > 20 AND char_length(body) <= 8000),
  CONSTRAINT dev_rules_source_name_length CHECK (char_length(btrim(source_name)) > 0 AND char_length(source_name) <= 200),
  CONSTRAINT dev_rules_source_url_https CHECK (source_url ~ '^https://' AND char_length(source_url) <= 2000)
);

CREATE INDEX dev_rules_type_sort_idx ON public.dev_rules (type, sort_index);

COMMENT ON TABLE public.dev_rules IS
  '志豐開發規則 shown at #system-dev/dev-rules. Do not store logins or keys.';

CREATE OR REPLACE FUNCTION public.dev_rules_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.dev_rules_touch_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dev_rules_touch_updated_at() TO authenticated, service_role;

DROP TRIGGER IF EXISTS dev_rules_touch_updated_at ON public.dev_rules;
CREATE TRIGGER dev_rules_touch_updated_at
BEFORE UPDATE ON public.dev_rules
FOR EACH ROW
EXECUTE FUNCTION public.dev_rules_touch_updated_at();

ALTER TABLE public.dev_rules ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.dev_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.dev_rules TO authenticated;
GRANT ALL ON TABLE public.dev_rules TO service_role;

DROP POLICY IF EXISTS "Allow select on dev_rules" ON public.dev_rules;
CREATE POLICY "Allow select on dev_rules"
  ON public.dev_rules FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow insert on dev_rules" ON public.dev_rules;
CREATE POLICY "Allow insert on dev_rules"
  ON public.dev_rules FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on dev_rules" ON public.dev_rules;
CREATE POLICY "Allow update on dev_rules"
  ON public.dev_rules FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on dev_rules" ON public.dev_rules;
CREATE POLICY "Allow delete on dev_rules"
  ON public.dev_rules FOR DELETE TO authenticated USING (true);

INSERT INTO public.dev_rules (slug, type, scope, title, body, source_name, source_url, sort_index)
VALUES
  ('system-sitemap-first', 'system', 'process', '先有網站地圖和主體功能', '系統的第一步是網站地圖和主體功能。第二步做 mock 介面，讓內部可以快速對齊想法。客戶系統還要先收集他們日常用的表格和電郵，看清資料怎樣流動，畫出流程，確定之後才開發。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 0),
  ('system-requirements', 'system', 'process', '定制系統先寫清楚四件事', '開工前要寫下：客戶為什麼要做這個系統、每個用家做什麼、有沒有現成資料、最後要輸出什麼報告。這四項不清楚就不要開始寫畫面。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 1),
  ('system-sample-data', 'system', 'process', '示範資料要能一次清掉', '客戶來看系統時放入測試用的 sample data，並把這些資料記下來。客人正式使用時，Super Admin 按一個鍵就可以刪除 sample data，避免混進真實紀錄。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 2),
  ('system-steps-then-output', 'system', 'layout', '輸入和結果不要擠在同一版', '輸入和輸出放在同一版會很難看懂。用 1、2、3、4、5 步做完，最後才輸出結果。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 3),
  ('system-settings-nearby', 'system', 'layout', '設定放在所屬頁面，不要集中成一個大設定', '相關設定放在對應的一級、二級或更深頁面。較深的頁面用分頁處理設定。二級頁面上方是輸入，下方是報告，設定用分頁。不要把所有設定或所有報告堆成一個超大頁。頂層項目控制在大約 12 個以內。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 4),
  ('system-reuse-data', 'system', 'layout', '已有的資料不要叫人再填一次', '可以共用或系統已經有的資料，在系統裡預先帶出，不要強迫用戶再手動輸入。介面要讓不同經驗的同事，包括從較傳統工具轉過來的人，都看得懂、用得明白。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 5),
  ('system-feedback', 'system', 'layout', '每個系統右上角都要有意見', '包括 PMS、MPS 在內，每個系統都要有「提供意見」，放在右上角，並可以打分。緊急意見即時電郵給相關的人；非緊急意見每週總結一次交給管理員。改善要留紀錄。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 6),
  ('system-email-on-page', 'system', 'layout', '有發信的頁面要寫明發信邏輯', '所有由系統發出的報告，在頁面右上角寫清楚傳給誰、什麼時候發。電郵要附上直接開啟相關資料的連結。即時、每日、每星期、每月的總結都適用。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 7),
  ('system-hide-not-delete', 'system', 'backend', '不要整行刪除資料', '不能刪除整行資料，只能隱藏。這樣才不會破壞資料庫的結構。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 8),
  ('system-append-history', 'system', 'backend', '重要欄位的修改要留下新紀錄', '同一個欄位如果是重要資訊、又會經常改，每次修改都新增一筆，不要覆蓋舊值。日後的人和 AI 才追得到曾經改過什麼、為什麼改。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 9),
  ('system-stack', 'system', 'frontend', '登入後的系統用 React、Vite 和 TypeScript', 'ERP、辦公室、POS、倉儲、管理後台和總控台用 React（Vite + TypeScript）。多平台、多資料、多用家、重互動時，安全邊界較單純，也不容易把伺服器邏輯和畫面邏輯寫混。要搶搜尋的對外官網才另外做，不要和登入後的系統混在同一個專案。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 10),
  ('system-prd', 'system', 'process', '每一頁都要有香港中文的功能描述', '每次修正一個版頁，都要用香港中文更新該頁的功能描述，寫清版頁邏輯和設定邏輯，讓下一位修改的人讀得懂。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 11),
  ('system-standing-pages', 'system', 'process', '新系統要能算工時和開發成本', '新的應用要能記錄每日指令、每次所用的額度和時間，並能按每小時成本算出一個月和整個應用的開發成本。MPS 本身已拿掉這兩個設定頁，這條是做新系統時的習慣，不是叫人在 MPS 把那兩頁重建回來。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 12),
  ('system-health-check', 'system', 'process', '早上和即時都要能自己報故障', '做檢查：客戶通知發不出、可疑人士登入、頁面載入故障，都要自己生成故障電郵給管理員。即時和早上各要能跑。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 13),
  ('system-notify-when', 'system', 'process', '電郵只用在這幾種情況', '申請或批核、保安預警、異常數據或使用者行為、定期主動報告，以及有人輸入了相關資料時通知相關的人。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 14),
  ('system-split-files', 'system', 'tools', '檔案變大就拆開', '同一個檔案改了很多次會佔掉大量 token。叫 AI 先分析，把大檔拆成幾個小檔，再繼續寫。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 15),
  ('system-api-vs-mcp', 'system', 'api', 'API 是專用插座，MCP 是給 AI 的萬用接頭', 'API 解決軟體和軟體怎麼對話，每家系統各有一套格式。MCP 讓 AI 用同一種方式和工具、檔案、API 溝通。沒有 MCP，AI 只能聊天；接上之後才進得了公司系統。能做什麼由你設定。MCP 背後仍然是各家 API。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 16),
  ('system-staff-sync', 'system', 'api', '同事名單從同一個 API 同步', '內部系統連接同一個 staff API，入職和離職才會一起更新。同步之後，再在該系統裡把人加為使用者並設定這個系統自己的權限。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 17),
  ('system-label-printer', 'system', 'tools', '標籤機的中文由電腦畫成圖片再印', '印表機預設只有繁體和英文字型。中文由電腦先畫成點陣圖再送去印；數字和英文繼續用印表機字型。日後換中文字體在電腦端改。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 18),
  ('website-guideline-lives-in-docs', 'website', 'training', '設計標準用可更新的文件，不要只留 PDF', '網站設計標準以 Google 文件、簡報或 Canva 連結保存，方便之後改同一份。PDF 只是某一刻的副本。做版前先看現行的設計指引。', 'BWT Website design language + ppt 網站設計標準 + 圖片運用標準', 'https://app.asana.com/1/6649488167653/task/1210853014630821', 19),
  ('website-type-scale', 'website', 'frontend', '正文字級有下限', '電腦和平板的正文不小於 16px，行距不小於 1.6em，建議 16–18px、行距 1.6–1.8em。手機正文不小於 18px，行距不小於 1.8em。中文用 Noto Sans TC 或 Noto Sans HK，讓 Windows、Android、iOS 和 macOS 看起來一致。Hero、輔助文字和 Global Styles 跟最新字體規範，不要每頁各寫一套。', 'BWT Website design language + ppt 網站設計標準 + 圖片運用標準', 'https://app.asana.com/1/6649488167653/task/1210853014630821', 20),
  ('website-image-size', 'website', 'frontend', '圖片寬度控制在 2000px 以內', '從素材網站下載時，先打開預覽，再選小型或中尺寸。不要在預覽頁直接下載原圖。解析度維持在 2000px 以內，頁面才載得快。', 'BWT Website design language + ppt 網站設計標準 + 圖片運用標準', 'https://app.asana.com/1/6649488167653/task/1210853014630821', 21),
  ('website-image-format', 'website', 'frontend', '網站圖用 WebP，透明圖才用 PNG', '相片用 JPG。Logo、圖示、截圖和需要透明的圖用 PNG。放上網站、landing page、網誌和產品圖時改用 WebP。iPhone 原相如果是 HEIC，交出去或放進後台前先轉成通用格式。AVIF 可以留意，但還不是每站的預設。', 'BWT Website design language + ppt 網站設計標準 + 圖片運用標準', 'https://app.asana.com/1/6649488167653/task/1210853014630821', 22),
  ('website-people-and-places', 'website', 'frontend', '人物用亞洲人面孔，場景不要用外國建築', '內容裡的人物圖片使用亞洲人面孔。建築和工程類圖片注意背景，避免外國風格。資訊圖和技術圖先在 Google 或 Pinterest 找現成、術語正確的圖，最後才用 AI 生圖。', 'BWT Website design language + ppt 網站設計標準 + 圖片運用標準', 'https://app.asana.com/1/6649488167653/task/1210853014630821', 23),
  ('website-alt', 'website', 'seo', '每張圖都寫中文和英文 ALT', '為網站圖片寫中文和英文 ALT，用來做搜尋流量。關鍵字要對應該頁在賣的服務，不要留空。', 'Website ATL 圖片關鍵字 - ai prompt', 'https://app.asana.com/1/6649488167653/project/1212718178502383/task/1212153817075420', 24),
  ('website-page-speed', 'website', 'seo', '上線前用 PageSpeed 看速度', '用 PageSpeed Insights 檢查。圖片、字體和版面是速度的主要來源。公開網站求載入快；慢一秒就少一批人留下。', 'OB website google SEO ranking skill article training - page speed', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1144528481128986', 25),
  ('website-contact', 'website', 'layout', '聯絡表格和電郵轉寄要一起改', '改聯絡方式時，表格、轉寄和頁面上的聯絡資料一起更新。訪客送出的查詢要到得了負責的人。', 'OB website - contact info + update emailmeform + email forwarding', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1155109275123608', 26),
  ('website-header-footer', 'website', 'layout', '選單先顧手機，頁尾要像一家公司', '頂部選單以手機版為先。頁尾要完整，像一家公司的頁尾，而不是空白或只有一行字。設計元素先對照現行主題的電腦版和手機版 demo，再自己發明區塊。', 'OB Site - Top menu shopify menu improvement (mobile focus)', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1201391693030403', 27),
  ('shopify-which-tool', 'shopify', 'tools', '商店用 Shopify，宣傳站可以另做', '要賣東西、用 Ella 和 GemPages 的店用 Shopify。只做宣傳、要搶搜尋的站可以評估 Framer 或 Webflow。登入後的業務系統不要建在 Shopify 主題裡。選工具時先看這次是商店、宣傳站，還是系統。', 'OB design tools - webflow vs shopify vs framer.com', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1201053574463015', 28),
  ('shopify-ella-demo', 'shopify', 'layout', '版面先對 Ella 的 demo', '不確定區塊怎麼排時，先看 Ella 主題的電腦版和手機版 demo，以及設計元素指引。同一版本的站互相比，比從零畫更快，也更容易看出差在哪。', '[OB website shopify] - Ella theme detailed guideline & design elements', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1153152539474946', 29),
  ('shopify-upgrade-steps', 'shopify', 'process', '升級 Ella 的順序', '收到新版本通知後，下載並保留每一版。匯入用小於 5MB 的 zip。順序是：加入新主題、對照舊站調版面、補上公司固定的程式、檢查每一種頁面、發佈、再到 GemPages 把頁面重新發佈一次、再檢查整站。同一版本的站最好用同一版主題，結構才對得上。', '[Shopify Ella Theme] themeforest.net upgrade CORE', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1159531748328041', 30),
  ('shopify-upgrade-code', 'shopify', 'frontend', '升級後要補回的版面修正', '對照舊站抄設定之後，檢查這些固定修正：頁尾 ISO 圖寬度改為 120；logo 最大寬度改為 400；手機版隱藏購物車圖示（資訊站）；近期文章隱藏發佈日期。GemPages 和 Ella 對不上時，空的 hr 用 inline-block，按鈕用 inline-block，頁首右側客服文字的上邊距改為 15px。改完再逐頁看 GemPages。', '[Shopify Ella Theme] themeforest.net upgrade CORE', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1159531748328041', 31),
  ('shopify-gempages-speed', 'shopify', 'seo', 'GemPages 要預載字體和樣式，然後整站重發', '要加快頁面時，在 GemPages 的偏好設定勾選預載字體和樣式表，然後把現有頁面重新發佈。只改設定而不重發，線上頁不會更新。', 'OB website google SEO ranking skill article training - page speed', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1144528481128986', 32),
  ('shopify-noindex', 'shopify', 'seo', '公開商店不要被 noindex 排除', '對外要被搜尋的 Shopify 站，檢查有沒有被 noindex 排除。這和內部系統相反：內部系統拒絕搜尋器，公開商店要能被收錄。', 'Shopify - SEO noindex', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1203652947600985', 33),
  ('shopify-redirect', 'shopify', 'seo', '改網址要做轉址', '改路徑或下架舊網址時做 URL redirect，並看對搜尋的影響。不要讓舊連結直接 404。', '[OB website shopify] - URL Redirect & SEO impact', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1155010160180387', 34),
  ('shopify-pixel', 'shopify', 'seo', '有廣告的店要裝 Facebook Pixel', '商店要投放 Facebook 或 Instagram 廣告時，在 Shopify 設定 Pixel。沒有 Pixel 就無法核對廣告帶來的行為。', 'OB Website Shopify Set up Facebook Pixel ID', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1195267920423811', 35),
  ('shopify-accounts', 'shopify', 'accounts', '主題、外掛和後台的登入只放在 Asana', 'Ella、Shopify 夥伴、GemPages 和各站後台的登入以 Asana 上的對應任務為準。這本指南不存放帳號或密碼。換人或交接時改那裡的任務，不要把登入抄進程式或文件庫。', '[Shopify Ella Theme] themeforest.net upgrade CORE', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1159531748328041', 36),
  ('client-discover', 'client-project', 'process', '先收表格和電郵，再畫流程', '客戶系統先收集他們內部常用的表格和電郵，弄清資料怎樣從一個人交到下一個人。畫成流程並得到確認，才開始開發。同時寫下為什麼要做、每個用家的功能、現有資料，以及要輸出的報告。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 37),
  ('client-quote-shape', 'client-project', 'process', '報價用階梯，並寫明開發期限', '網站和系統報價盡量設成可以持續的階梯價格，而不是做完就沒有收入。開發時間定為兩個月，之後再加一個月驗收；三個月後不再無限修改。沒有期限的開發只會一直改。額外新功能按每小時人工另計。', 'BWT system app pricing + service level logic', 'https://app.asana.com/1/6649488167653/task/1210900060954617', 38),
  ('client-framework-items', 'client-project', 'process', '系統框架報價要列明包含什麼', '框架要分開寫：設計框架、登入頁、儀表板流程、使用者權限、自訂網域的 DNS 連接。資料輸入、編輯、表格報告、圖表、電郵通知、Excel 匯出、託管和登入人數分開計。現有資料遷移、第三方 API 和 AI 摘要屬於進階，按需求另報。', 'BWT system app pricing + service level logic', 'https://app.asana.com/1/6649488167653/task/1210900060954617', 39),
  ('client-handover', 'client-project', 'process', '簽收要有完成紙，發票要寫下次收款日', '簽收完成後做一份簽收完成的文件。發票自動生成，寫明這次收什麼、下次收款日期。示範用的 sample data 在正式使用前由 Super Admin 一次清掉。', 'BWT system app pricing + service level logic', 'https://app.asana.com/1/6649488167653/task/1210900060954617', 40),
  ('client-sample-separate', 'client-project', 'backend', '示範資料和正式資料要分得開', '給客戶看的 sample data 要有紀錄。正式啟用時可以一次移除，不能和日後的真實單據混在一起。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 41),
  ('ads-seo-vs-sem', 'ads-seo', 'process', 'SEO 寫文章，SEM 買精準客戶', '不重要但能帶小眾流量的字，用文章解決。SEM 是廣告，用來買公司真正要的客戶。廣告重點先跟負責人定好，再進後台。', 'Google ads - online SEM setting language 網上廣告筆記', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1209113011238238', 42),
  ('ads-one-product', 'ads-seo', 'process', '一個廣告群組只講一件事', '開廣告前先定主打產品、關鍵字、預算怎麼分、用哪種廣告系列。一個群組只賣一個產品。三個都要推的產品就做三個廣告。不是收入重點的不要打。不要把整站內容搬進 Google。', 'SEO + SEM logic google ads language 做內容 + 落網上廣告筆記', 'https://app.asana.com/1/6649488167653/task/1209089221629392', 43),
  ('ads-new-campaign', 'ads-seo', 'process', '新廣告要有名字、日期和目標', '不要在舊 campaign 上直接改到認不出來。新建時寫上負責人名字和建立日期。每個新廣告都要有流量、互動和總花費目標，以星期來檢視。可以從舊廣告挪一部分預算過來。每次做完設定，用預覽並截圖留底。', 'Google ads - online SEM setting language 網上廣告筆記', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1209113011238238', 44),
  ('ads-budget-split', 'ads-seo', 'process', '預算大致分成搜尋、轉換和 PMax', '參考分布是約一半給關鍵字搜尋點擊、約四分之一給關鍵字轉換、約四分之一給 Performance Max。PMax 不超過整個廣告費的兩到三成。購物站可以用 PMax；B2B 站不要把 PMax 當主力。PMax 用來增加觸及和點擊、帶動 SEO，不是拿來取代搜尋廣告。', 'Google ads - online SEM setting language 網上廣告筆記', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1209113011238238', 45),
  ('ads-conversion-is-purchase', 'ads-seo', 'seo', '只有購買才算轉換', '加入購物車或點 WhatsApp 不再當作轉換。只有購買才是轉換。非購物網站的新關鍵字廣告追點擊，不追轉換率。購物網站要裝 Google 代碼，自己測過，並由另一位同事核對追蹤是對的，才可以把轉換當目標。', 'Google ads - online SEM setting language 網上廣告筆記', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1209113011238238', 46),
  ('ads-negative-keywords', 'ads-seo', 'seo', '頭三個月不停加排除關鍵字', '新網站或新 campaign 的頭兩到三個月，用較小預算讓 Google 學習，每一兩個星期加入排除關鍵字。加 1 個新關鍵字之前，至少先排除 10 個無關的字。不要開自動加字或把 AI 廣告當預設，多數時候不準。穩定之後每個月仍要檢查，因為系統會自己加進無關的字。', 'SEO + SEM logic google ads language 做內容 + 落網上廣告筆記', 'https://app.asana.com/1/6649488167653/task/1209089221629392', 47),
  ('ads-search-not-display', 'ads-seo', 'seo', '先做搜尋廣告，不要預設開聯播網', '學習階段壓低預算。優先沿用已有排除字和歷史的舊系列；新系列容易買到無效點擊。不熟悉的聯播網和多媒體版位先關掉或小量測試，避免廣告出現在非目標地區。每兩週檢討一次來源、關鍵字和轉換。', 'SEO + SEM logic google ads language 做內容 + 落網上廣告筆記', 'https://app.asana.com/1/6649488167653/task/1209089221629392', 48),
  ('ads-landing', 'ads-seo', 'frontend', '到達頁要回答客人會問的事', '每個廣告的到達頁要直接回答價格、服務範圍和其他常見問題，減少客人還要再問一次。', 'SEO + SEM logic google ads language 做內容 + 落網上廣告筆記', 'https://app.asana.com/1/6649488167653/task/1209089221629392', 49),
  ('ads-report', 'ads-seo', 'process', '匯報要用真實走勢，並對回上次的目標', '廣告匯報以數據為核心，至少包括過去 7 日、14 日、30 日和近兩個月的走勢；依走勢說明預算、關鍵字、文案和圖片怎麼調；寫明 7 日、14 日、30 日的流量、點擊和轉換目標；並對上一次定下的目標做階段成果。', 'Google ads - online SEM setting language 網上廣告筆記', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1209113011238238', 50),
  ('ads-tracking-stack', 'ads-seo', 'seo', '公開網站要接上 GA4、GTM 和廣告代碼', '要投放或要看來源的公開網站，接上 Google Analytics（GA4）、Tag Manager 和對應的廣告代碼。看來源時分清付費搜尋、自然搜尋、直接、推薦和未指定。未指定很多時是追蹤沒設好。面向中國內地的站另加百度統計和站長代碼。', 'OB Website Marketing Tracking - Google Analytics + GTM + Google Ads', 'https://app.asana.com/1/6649488167653/project/1143853431902943/task/1202889739700435', 51),
  ('seo-content-shape', 'ads-seo', 'seo', '內容要集中在一個主題，並標成公司網站', '一個站專注一個領域。用主題、子主題和長尾字組成內容，不要寫成個人網誌。加入 Organization schema，有作者專業背景時加 Expert schema。標題要讓人想點，內文用內部連結延長停留。日期在副標、網址和內文要一致。不要只靠 AI 拼出沒有停留價值的內容；反向連結、停留時間和結構會更重要。', 'SEO + SEM logic google ads language 做內容 + 落網上廣告筆記', 'https://app.asana.com/1/6649488167653/task/1209089221629392', 52),
  ('seo-mobile-speed', 'ads-seo', 'frontend', '搜尋以手機和速度為先', '版面手機優先，並檢查載入速度和索引。公開站要被收錄；內部系統則拒絕搜尋器，兩者不要設反。', 'SEO + SEM logic google ads language 做內容 + 落網上廣告筆記', 'https://app.asana.com/1/6649488167653/task/1209089221629392', 53),
  ('tools-cursor', 'tools', 'tools', '用 Cursor 做 vibe coding', '程式編輯和由 AI 一起寫的工作用 Cursor。用量和訂閱狀態以已付款工具的 Asana 任務為準。大檔先拆小再繼續，避免一次吃掉大量 token。', '[已訂閱 AI Coding] Cursor AI Vibe Coding', 'https://app.asana.com/1/6649488167653/project/1201655111760456/task/1211645378256187', 54),
  ('tools-paid-inventory', 'tools', 'accounts', '付費工具的登入只放在已付款清單', 'Cursor、Framer、主題市集、SEO 工具和其他已付款軟件，名稱和用途可以寫進指南。登入、訂閱到期和付款方式只放在已付款辦公室軟件的 Asana 任務。本頁不抄那些資料。', 'OB Business 已付款辦公室軟件 Paid App', 'https://app.asana.com/1/6649488167653/project/1201655111760456', 55),
  ('tools-ftp', 'tools', 'tools', '上傳檔案用 FileZilla', '需要 FTP 上檔時用 FileZilla。主機登入以該網站的 Asana 任務為準，不要寫進主題程式或這本指南。', 'OB FTP File upload - filezilla', 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1199699538118761', 56),
  ('tools-notepad', 'tools', 'tools', '純文字用 Notepad++', '改純文字、對程式片段和避免文書軟件改掉編碼時，用 Notepad++，不要用會自動改格式的編輯器。', '[All PC] Notepad++ Team', 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1156410115745643', 57),
  ('tools-ocr', 'tools', 'tools', '紙上的字先掃描再改，不要重打', '白紙上的中文或英文先用 OCR 轉成文字，再修改。不要整段重新打一次。', '中文 英文 online OCR', 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1160467483830196', 58),
  ('tools-bitly', 'tools', 'seo', '要計算點擊的連結用短網址', '放進 WhatsApp 或需要知道有沒有人點的連結，用 Bitly 這類短網址，才能看到點擊。', 'Bitly shorten link', 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1108747024226664', 59),
  ('tools-pc-upkeep', 'tools', 'tools', '電腦每星期做一次清理', '開發用的電腦要保持開得動。每星期做一次磁碟整理，並用清理工具和驅動更新保持速度。這是保養，不是裝一堆來路不明的加速器。', 'CF IT PC Skills + News Trend 科技潮流 網絡保安', 'https://app.asana.com/1/6649488167653/project/1200241774368186', 60),
  ('tools-phishing', 'tools', 'security', '可疑電郵不要點連結', '看起來像釣魚或詐騙的電郵，不要按裡面的連結，直接刪除。登入公司工具只用自己書籤或已知的網址。', '[Fake Spam Email] 小心網路釣魚', 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1199557871509097', 61),
  ('tools-excel-ppt', 'tools', 'training', '報表和簡報用公司既有的技巧筆記', 'Excel 報表和 PowerPoint 版面有現成的技巧任務。做內部匯報時沿用那些筆記，讓版面一致，不要每次換一套看起來不屬於公司的模板。', 'CF IT PC Skills + News Trend 科技潮流 網絡保安', 'https://app.asana.com/1/6649488167653/project/1200241774368186', 62),
  ('security-built-in', 'security', 'security', '保安在開發時一起做', '保安不是上線後才補。每週用 AI 做一次保安建議，專門看入侵和資料外洩。由 AI 寫出來的應用如果沒有登入和權限，網址洩出就等於資料洩出。', 'Ai 保安 coding system — 系統保安 security language', 'https://app.asana.com/1/6649488167653/task/1216646277321756', 63),
  ('security-rls', 'security', 'backend', 'Supabase 資料表預設拒絕', '打開 Row Level Security。它像每條查詢都帶上的條件：啟用後預設不能讀寫，要有明確政策才放行。', 'Ai 保安 coding system — 系統保安 security language', 'https://app.asana.com/1/6649488167653/task/1216646277321756', 64),
  ('security-no-keys-in-frontend', 'security', 'frontend', '金鑰和登入密碼不可以出現在前端程式', 'API 金鑰和登入密碼永遠不要放在前端程式，也不要顯示在畫面上。內部系統拒絕搜尋器收錄。', 'Ai 保安 coding system — 系統保安 security language', 'https://app.asana.com/1/6649488167653/task/1216646277321756', 65),
  ('security-login', 'security', 'security', '用公司電郵的雙重登入', '使用 Google 登入，並做雙重認證，其中一步要用公司電郵收驗證碼。資料變多之後，兩步驗證要變成強制。密碼本身不夠。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 66),
  ('security-session-ip', 'security', 'security', '換 IP 要重登，工作階段十四日結束', '發現從不同 IP 登入，就登出再登入。工作階段每 14 日結束一次。每星期用電郵匯出異常 IP 和登入次數。現職同事每個月做一次保安檢查。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 67),
  ('security-rotate-keys', 'security', 'accounts', '金鑰定期換，離職立刻換', 'API 金鑰大約每兩週或每月更換。同事離職時立刻更換。更換期間可以把機器可用時間縮到很短。離職的人不可以用抄走的舊登入再進來。', 'Ai 保安 coding system — 系統保安 security language', 'https://app.asana.com/1/6649488167653/task/1216646277321756', 68),
  ('security-api-dashboard', 'security', 'api', '金鑰集中在 API 管理頁', '系統要有 API 管理頁看金鑰，以及登入 IP 預警。不要把金鑰散落在各人的筆記或前端設定檔。', 'BWT Ai System App developer + vibe coding language', 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341', 69),
  ('security-network-cable', 'security', 'tools', '新佈線按需要的速度選線', 'Cat5 和 Cat6 大約到 1 Gbps，Cat6 的頻率較高。需要 10 Gbps 時用 Cat6a 或 Cat7。報網絡工程時寫明線材等級，不要只寫「網線」。', 'BWT Training ppt CORE - Network Cable language', 'https://app.asana.com/1/6649488167653/project/1201363497038493/task/1201363717575993', 70),
  ('security-smart-office', 'security', 'tools', '智能辦公室用一個自動化平台接裝置', '房間佔用、溫度、NAS、路由器和裝置是否在線，收到同一個自動化平台再看，不要每種裝置各做一個登入。控制類功能要能設定場景，監控類要能看出異常。', 'BWT Training ppt CORE - Smart Office language', 'https://app.asana.com/1/6649488167653/project/1201363497038493/task/1201363717576001', 71),
  ('training-language-not-news', 'training', 'training', 'Language 只寫運作方式', '培訓筆記裡的 Language 不放會過期的動態消息，只說明事情怎樣運作。一份簡報最好只講一個工具，工具過時才容易找回來改。', '[LMS2] Training class master file + ppt code', 'https://app.asana.com/1/6649488167653/task/1210483138679686', 72),
  ('training-write-the-rule', 'training', 'process', '平日用的規則要寫下來', '經常使用的規則和給 AI 的說法，寫進開發規則，不要只留在對話裡。這本指南就是給同事和 AI 讀的那一份。', 'System rule language 開發時的規則文件', 'https://app.asana.com/1/6649488167653/task/1209957491131428', 73),
  ('training-monday-note', 'training', 'training', '學習筆記要教得了別人', '星期一的學習筆記不是工作匯報。每星期至少五個點、不少於 200 字，寫你學到的做法、工具或可以教同事的事。用 AI 產生的內容，只留下和這份工作有關的，不要把無關的段落貼上來。', 'CFA + CFB 星期一學習筆記', 'https://app.asana.com/1/6649488167653/project/1210972046738109/task/1213694026132024', 74),
  ('training-editable-link', 'training', 'tools', '培訓檔要用會再更新的連結', '標準和培訓筆記放在 Google 文件、簡報或同等可編輯的連結。不要只上傳一份 PDF，否則下次修正沒有地方改。工具筆記要寫這個工具實際做什麼，不只是列出名字。', 'BWT Website design language + ppt', 'https://app.asana.com/1/6649488167653/task/1210853014630821', 75),
  ('training-security-habit', 'training', 'security', '新同事要先知道登入和金鑰的底線', 'IT 培訓要把保安放進內容：怎樣避免未授權的人進入、離職後舊登入不能再用、金鑰不出現在畫面上。這是開發訓練的一部分，不是只給管理層的附件。', 'Ai 保安 coding system — 系統保安 security language', 'https://app.asana.com/1/6649488167653/task/1216646277321756', 76)
ON CONFLICT (slug) DO NOTHING;
