-- Steps an AI follows for each dev rule.

ALTER TABLE public.dev_rules
  ADD COLUMN IF NOT EXISTS how_to text NOT NULL DEFAULT '';

UPDATE public.dev_rules SET how_to = '先交出網站地圖和主體功能清單，再做 mock。客戶系統要先列出他們現用的表格和電郵，畫出資料由誰交到誰。這三樣未寫下來之前，不要新增頁面或資料表。' WHERE slug = 'system-sitemap-first';
UPDATE public.dev_rules SET how_to = '開工前用四行列出：為什麼做、每個用家做什麼、現成資料在哪、最後要出什麼報告。任何一項是空的，就停在文件，不要寫畫面。' WHERE slug = 'system-requirements';
UPDATE public.dev_rules SET how_to = '示範資料加上可識別標記並集中登記。做一個只有 Super Admin 能按的清除，只處理有標記的列。沒有標記的正式資料不能被這個動作碰到。' WHERE slug = 'system-sample-data';
UPDATE public.dev_rules SET how_to = '把輸入拆成有序步驟，每步只收該步的欄位。結果放在最後一步完成後的獨立畫面。不要在同一步同時放表單和最終報告。' WHERE slug = 'system-steps-then-output';
UPDATE public.dev_rules SET how_to = '設定放在使用它的那一頁，用分頁，不要新開一個大設定中心。頂層導航維持約 12 項以內。新增設定前先找所屬頁面。' WHERE slug = 'system-settings-nearby';
UPDATE public.dev_rules SET how_to = '寫表單前先查用家、客戶或項目已有的欄位，能帶出的做成預設值或唯讀。只留下系統真的沒有的欄位給人填，標籤用日常用語。' WHERE slug = 'system-reuse-data';
UPDATE public.dev_rules SET how_to = '在右上角放「提供意見」，含評分。緊急意見即時寄給負責人，其餘進入每週彙總。每一則留下時間、頁面和處理紀錄。' WHERE slug = 'system-feedback';
UPDATE public.dev_rules SET how_to = '會發信的頁面在右上角寫明收件人、時機和頻率。信內放打開該筆資料的連結。改收件人或時間時，同時改這段說明和寄送程式。' WHERE slug = 'system-email-on-page';
UPDATE public.dev_rules SET how_to = '資料列用隱藏或停用，不要刪除整行。畫面上的刪除改成隱藏，列表預設不顯示已隱藏列，並保留還原。有外鍵的主列更不要刪掉。' WHERE slug = 'system-hide-not-delete';
UPDATE public.dev_rules SET how_to = '重要而且會改的欄位，每次修改新增一筆歷史，記下舊值、新值、誰、何時和原因。不要覆蓋唯一的舊值。畫面上要能看出先後。' WHERE slug = 'system-append-history';
UPDATE public.dev_rules SET how_to = '登入後的系統用 Vite、React 和 TypeScript。權限、金鑰和資料寫入留在後端，不要寫進畫面元件。要被搜尋的官網另開專案，不要塞進這個後台。' WHERE slug = 'system-stack';
UPDATE public.dev_rules SET how_to = '改完一頁，用香港中文更新該頁功能描述：用家怎麼操作、資料怎麼走、設定會改變什麼。描述和畫面不一致就先改描述再收工。' WHERE slug = 'system-prd';
UPDATE public.dev_rules SET how_to = '新系統要記下每日做了什麼、用了多少額度和時間，並能按每小時成本算出月費和總成本。不要在 MPS 把已移除的工時或開發成本頁建回來。' WHERE slug = 'system-standing-pages';
UPDATE public.dev_rules SET how_to = '為發信失敗、可疑登入和頁面打不開各做一個檢查。即時的立刻寄給管理員，早上再跑一輪彙總。信裡寫明哪一項失敗和相關連結。' WHERE slug = 'system-health-check';
UPDATE public.dev_rules SET how_to = '只有申請或批核、保安預警、異常行為、定期報告，以及有人寫入了該通知的資料，才發信。其他狀態變更留在畫面。' WHERE slug = 'system-notify-when';
UPDATE public.dev_rules SET how_to = '同一個檔案反覆改到很長時，先按職責拆開，再繼續加功能。不要把新邏輯繼續堆進已經很大的檔。' WHERE slug = 'system-split-files';
UPDATE public.dev_rules SET how_to = '系統之間的固定對接用該服務的 API。給 AI 用的能力做成 MCP，並寫明允許做什麼。沒有對應工具時，不要假裝已經能改到公司的資料。' WHERE slug = 'system-api-vs-mcp';
UPDATE public.dev_rules SET how_to = '同事名單只從公司的 staff API 同步入職和離職。同步之後才在這個系統設定使用者和權限。不要另外維護一套人事主檔。' WHERE slug = 'system-staff-sync';
UPDATE public.dev_rules SET how_to = '中文標籤在電腦畫成點陣圖再送印，數字和英文用印表機字型。換字體只改電腦端的繪圖，不要假設印表機有中文字型。' WHERE slug = 'system-label-printer';
UPDATE public.dev_rules SET how_to = '做版前先打開現行的 Google 文件、簡報或 Canva 設計指引，按那一份做。不要依一份舊 PDF。指引改了就改同一份連結。' WHERE slug = 'website-guideline-lives-in-docs';
UPDATE public.dev_rules SET how_to = '電腦和平板正文至少 16px、行距至少 1.6；手機正文至少 18px、行距至少 1.8。中文用 Noto Sans TC 或 Noto Sans HK，寫在共用樣式，不要每頁各寫一套。' WHERE slug = 'website-type-scale';
UPDATE public.dev_rules SET how_to = '放上頁面前把圖寬壓到 2000px 以內。從素材站下載時選小型或中尺寸，不要下原圖，也不要把原檔直接當頁面上的圖。' WHERE slug = 'website-image-size';
UPDATE public.dev_rules SET how_to = '上站的相片、產品圖和網誌圖用 WebP。要透明的 logo、圖示和截圖用 PNG。HEIC 先轉成通用格式。不要把 AVIF 當成每個站的預設。' WHERE slug = 'website-image-format';
UPDATE public.dev_rules SET how_to = '人物圖用亞洲人面孔。建築和工程圖不要用外國地標當背景。資訊圖先找術語正確的現成圖，找不到才用 AI 生圖，並核對圖裡的字。' WHERE slug = 'website-people-and-places';
UPDATE public.dev_rules SET how_to = '每張有意義的圖都寫中文 ALT 和英文 ALT，關鍵字對應該頁的服務。裝飾圖用空 ALT。不要每張圖都填同一個詞。' WHERE slug = 'website-alt';
UPDATE public.dev_rules SET how_to = '上線前跑 PageSpeed Insights，手機和電腦都看。先處理過大的圖、未限制的字體和會移位的版面。公開網站以載入快為完成條件。' WHERE slug = 'website-page-speed';
UPDATE public.dev_rules SET how_to = '改電話、電郵或地址時，同時改頁面文字、表格收件欄和轉寄規則。送出一筆測試查詢，確認負責的人收得到。' WHERE slug = 'website-contact';
UPDATE public.dev_rules SET how_to = '選單先做手機版，能點開也能收起。頁尾要有公司該有的聯絡和導覽，不要只留一行字。新區塊先對照現行主題的 demo。' WHERE slug = 'website-header-footer';
UPDATE public.dev_rules SET how_to = '要賣東西或用 Ella、GemPages 就用 Shopify。只做宣傳和搜尋的站才評估 Framer 或 Webflow。登入後的業務系統不要做在 Shopify 主題裡。' WHERE slug = 'shopify-which-tool';
UPDATE public.dev_rules SET how_to = '不確定區塊怎麼排時，先打開同一版 Ella 的電腦版和手機版 demo，對齊之後再改。不要從空白區塊開始畫。' WHERE slug = 'shopify-ella-demo';
UPDATE public.dev_rules SET how_to = '保留小於 5MB 的新版本，加入新主題，對照舊站，補上公司固定程式，逐種頁面檢查，發佈主題，再到 GemPages 把頁面重新發佈，最後檢查整站。同一版本的站用同一版主題。' WHERE slug = 'shopify-upgrade-steps';
UPDATE public.dev_rules SET how_to = '升級後核對：頁尾 ISO 圖寬 120、logo 最大寬 400、資訊站手機版隱藏購物車、近期文章隱藏發佈日期。GemPages 對不上時，空的分隔和按鈕用 inline-block，頁首客服文字上邊距 15px，然後逐頁再看。' WHERE slug = 'shopify-upgrade-code';
UPDATE public.dev_rules SET how_to = '在 GemPages 偏好設定勾選預載字體和樣式表，然後把現有頁面重新發佈。只改設定不算完成，線上頁要看到新設定。' WHERE slug = 'shopify-gempages-speed';
UPDATE public.dev_rules SET how_to = '公開商店檢查主題和頁面沒有 noindex，有就把排除拿掉並確認可以被收錄。不要把商店設成拒絕搜尋器的內部系統。' WHERE slug = 'shopify-noindex';
UPDATE public.dev_rules SET how_to = '改路徑或下架頁時，在 Shopify 加上舊網址到新網址的轉址。用舊連結點一次，確認不是 404。' WHERE slug = 'shopify-redirect';
UPDATE public.dev_rules SET how_to = '店要投 Facebook 或 Instagram 時，在 Shopify 設定 Pixel，並用測試事件確認有收到。沒有廣告計畫就不要裝一個無人看的 Pixel。' WHERE slug = 'shopify-pixel';
UPDATE public.dev_rules SET how_to = '主題、外掛和後台的登入只寫在 Asana 對應任務。程式、這本指南和匯出檔都不要出現帳號或密碼。交接時改 Asana，不要抄進新檔。' WHERE slug = 'shopify-accounts';
UPDATE public.dev_rules SET how_to = '開發前收集客戶的表格和電郵，畫出資料由誰交到誰，並寫下為什麼做、每個用家做什麼、現有資料和要出的報告。客戶確認流程之後才寫功能。' WHERE slug = 'client-discover';
UPDATE public.dev_rules SET how_to = '報價寫成可續約的階梯價。開發期兩個月、驗收一個月，三個月後不無限修改。範圍外的新功能按每小時另計，並在報價裡寫明。' WHERE slug = 'client-quote-shape';
UPDATE public.dev_rules SET how_to = '框架報價逐項列出：設計框架、登入頁、儀表板流程、使用者權限、自訂網域。輸入、編輯、表格、圖表、電郵、匯出、託管和登入人數分開計。資料遷移、第三方 API 和 AI 摘要標成進階另報。' WHERE slug = 'client-framework-items';
UPDATE public.dev_rules SET how_to = '簽收時做一份完成文件。發票寫明這次收的項目和下次收款日。正式使用前由 Super Admin 清掉有標記的示範資料。' WHERE slug = 'client-handover';
UPDATE public.dev_rules SET how_to = '示範資料要有標記和清單。正式啟用的清除只處理有標記的列。真實單據不能被標成示範，也不能被一次清掉。' WHERE slug = 'client-sample-separate';
UPDATE public.dev_rules SET how_to = '小眾、不急的字用文章做。公司真正要的客戶用廣告，關鍵字和目標先跟負責人定好再進廣告後台。不要用廣告去買文章就能覆蓋的流量。' WHERE slug = 'ads-seo-vs-sem';
UPDATE public.dev_rules SET how_to = '一個廣告群組只賣一個產品。先寫下主打產品、關鍵字、預算分法和廣告系列。不是收入重點的產品不要開組，也不要把整站塞進同一個廣告。' WHERE slug = 'ads-one-product';
UPDATE public.dev_rules SET how_to = '新目標就新建廣告系列，名稱含負責人和建立日期，並寫下以星期看的流量、互動和花費目標。設定完成後用預覽截圖留底。不要把舊系列改到無法對回上次目標。' WHERE slug = 'ads-new-campaign';
UPDATE public.dev_rules SET how_to = '預算大約一半給關鍵字搜尋、四分之一給關鍵字轉換、四分之一給 Performance Max，而且後者不超過總預算的兩到三成。購物站才把它當輔助；B2B 不要用它當主力。' WHERE slug = 'ads-budget-split';
UPDATE public.dev_rules SET how_to = '轉換只計購買。加入購物車和點 WhatsApp 不要設成轉換。非購物的新關鍵字廣告追點擊。購物站的轉換目標要先自己測過，再由另一位同事核對。' WHERE slug = 'ads-conversion-is-purchase';
UPDATE public.dev_rules SET how_to = '頭兩到三個月用較小預算，每一兩個星期加排除字。每加 1 個新關鍵字，至少先排除 10 個無關字。不要開自動加字。穩定後每個月仍檢查系統自己加進來的字。' WHERE slug = 'ads-negative-keywords';
UPDATE public.dev_rules SET how_to = '先做搜尋廣告。聯播網和多媒體版位預設關掉，要測才小量開。沿用已有排除字的舊系列。每兩週看來源、關鍵字和轉換，把非目標地區的流量關掉。' WHERE slug = 'ads-search-not-display';
UPDATE public.dev_rules SET how_to = '到達頁第一屏要回答價格、服務範圍和這個廣告在問的問題。不要把人送到首頁再自己找。' WHERE slug = 'ads-landing';
UPDATE public.dev_rules SET how_to = '匯報要有過去 7、14、30 日和近兩個月的走勢，並寫預算、關鍵字、文案和圖片怎麼調。列出這些週期的流量、點擊和轉換目標，以及對上一次目標的結果。沒有數字就不要只寫感覺。' WHERE slug = 'ads-report';
UPDATE public.dev_rules SET how_to = '要看來源的公開網站接上 GA4、Tag Manager 和對應廣告代碼。報告要能分出付費搜尋、自然搜尋、直接、推薦和未指定。未指定很多時先查追蹤。面向中國內地的站另加百度和站長代碼。' WHERE slug = 'ads-tracking-stack';
UPDATE public.dev_rules SET how_to = '一個站只做一個領域，用主題、子主題和長尾字組織。加上 Organization 結構化資料；有專家背景才加 Expert。標題、副標日期、網址和內文日期要一致，並用內部連結串起來。不要發沒有停留價值的拼湊文。' WHERE slug = 'seo-content-shape';
UPDATE public.dev_rules SET how_to = '先做手機版，再查載入速度和能不能被索引。公開站要可收錄，內部系統要拒絕搜尋器。上線前確認沒有設反。' WHERE slug = 'seo-mobile-speed';
UPDATE public.dev_rules SET how_to = '寫程式和與 AI 一起改程式用 Cursor。用量和訂閱只查已付款工具的 Asana 任務，不要把登入寫進專案。檔案變大就先拆再開工。' WHERE slug = 'tools-cursor';
UPDATE public.dev_rules SET how_to = '指南可以寫工具名稱和用途。登入、到期日和付款方式只放在已付款軟件的 Asana 任務。不要把那些資料抄進程式或這本指南。' WHERE slug = 'tools-paid-inventory';
UPDATE public.dev_rules SET how_to = '要 FTP 時用 FileZilla。主機帳號只放在該網站的 Asana 任務。主題程式和指南不要出現主機密碼。' WHERE slug = 'tools-ftp';
UPDATE public.dev_rules SET how_to = '改純文字和對程式片段用 Notepad++。不要用會自動改引號、編碼或格式的文書軟件去存原始檔。' WHERE slug = 'tools-notepad';
UPDATE public.dev_rules SET how_to = '紙本先掃描做文字辨識，再在文字上修改，並對過容易錯的字。不要叫人把整頁重打。' WHERE slug = 'tools-ocr';
UPDATE public.dev_rules SET how_to = '放進 WhatsApp 或需要知道有沒有人點的連結，用 Bitly 這類短網址。普通站內導覽不要為了縮短而改掉原本網址。' WHERE slug = 'tools-bitly';
UPDATE public.dev_rules SET how_to = '開發電腦每星期做一次磁碟整理，並用可靠的清理和驅動更新。不要安裝來路不明的加速器。這是同事的保養習慣，不是要在系統裡做一個清理功能。' WHERE slug = 'tools-pc-upkeep';
UPDATE public.dev_rules SET how_to = '可疑電郵不要點連結，直接刪。寫說明或教學時，登入網址只用已知的官方網址，不要複製信裡的連結。' WHERE slug = 'tools-phishing';
UPDATE public.dev_rules SET how_to = '內部匯報的 Excel 和 PowerPoint 沿用公司技巧筆記裡的版面。不要換一套不像公司的模板。筆記裡沒有的版面，先補進同一份筆記再使用。' WHERE slug = 'tools-excel-ppt';
UPDATE public.dev_rules SET how_to = '做功能時同時寫登入和權限，不要等上線再補。每週做一次只看入侵和資料外洩的檢查。沒有登入和權限的應用不要當成可以開放網址。' WHERE slug = 'security-built-in';
UPDATE public.dev_rules SET how_to = '新表先啟用資料列安全，預設不給未登入的人讀寫。每一種允許的讀寫都要有明確政策。不要用服務金鑰在前端繞過。' WHERE slug = 'security-rls';
UPDATE public.dev_rules SET how_to = '金鑰和密碼只放在伺服器或金鑰庫。檢查前端程式、會公開的環境變數和畫面，確認沒有把它們打出來。內部系統不要被搜尋器索引。' WHERE slug = 'security-no-keys-in-frontend';
UPDATE public.dev_rules SET how_to = '登入用 Google，並用公司電郵做雙重認證。資料變多後把兩步驗證改成強制。不要只靠密碼當作完成登入。' WHERE slug = 'security-login';
UPDATE public.dev_rules SET how_to = '偵測到不同 IP 就要求重新登入。工作階段最多 14 日。每星期寄出異常 IP 和登入次數。現職同事的檢查每月做一次，並留下紀錄。' WHERE slug = 'security-session-ip';
UPDATE public.dev_rules SET how_to = '金鑰每兩週或每月更換。有人離職就立刻更換，並使舊登入失效。不要把舊金鑰留在已部署的環境。' WHERE slug = 'security-rotate-keys';
UPDATE public.dev_rules SET how_to = '金鑰集中在 API 管理頁，並顯示登入 IP 預警。不要把金鑰寫進個人筆記或前端設定。新金鑰要能從這個頁面查到負責人。' WHERE slug = 'security-api-dashboard';
UPDATE public.dev_rules SET how_to = '報網絡工程時寫明需要的速度和線材等級。大約 1 Gbps 用 Cat5 或 Cat6，10 Gbps 用 Cat6a 或 Cat7。不要只寫網線。' WHERE slug = 'security-network-cable';
UPDATE public.dev_rules SET how_to = '房間、溫度、儲存設備、路由器和在線狀態收到同一個自動化平台。控制要能設定場景，監控要能看出異常。不要每種裝置各做一個獨立登入頁。' WHERE slug = 'security-smart-office';
UPDATE public.dev_rules SET how_to = 'Language 只寫這件事怎樣運作，不寫會過期的消息。一份簡報只講一個工具。寫筆記時把動態消息刪掉，留下步驟和規則。' WHERE slug = 'training-language-not-news';
UPDATE public.dev_rules SET how_to = '重複在用的做法和對 AI 的說法，寫進這本開發規則，不要只留在對話。寫的時候同時寫要做什麼，以及要怎樣做到。' WHERE slug = 'training-write-the-rule';
UPDATE public.dev_rules SET how_to = '星期一筆記至少五個點、200 字，寫做法、工具或可以教同事的事。AI 草稿只保留和這份工作有關的段落。不要把它寫成工作匯報。' WHERE slug = 'training-monday-note';
UPDATE public.dev_rules SET how_to = '標準和培訓放在可編輯的 Google 文件、簡報或同等連結。不要只交 PDF。工具筆記要寫它實際做什麼和怎麼用，不要只列名字。' WHERE slug = 'training-editable-link';
UPDATE public.dev_rules SET how_to = '培訓內容要包含：未授權的人不能進入、離職後舊登入失效、金鑰不出現在畫面。這幾項寫進開發練習，不要做成只有管理層看的附件。' WHERE slug = 'training-security-habit';

ALTER TABLE public.dev_rules
  DROP CONSTRAINT IF EXISTS dev_rules_how_to_length;
ALTER TABLE public.dev_rules
  ADD CONSTRAINT dev_rules_how_to_length
  CHECK (char_length(btrim(how_to)) > 20 AND char_length(how_to) <= 8000);

COMMENT ON COLUMN public.dev_rules.how_to IS
  'Steps an AI and a colleague follow to carry out the rule.';
