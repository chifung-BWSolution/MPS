import {
  ADS_EMAIL_ALERT_THRESHOLD,
  DEFAULT_ADS_EMAIL_ALERT_STAFF_NAMES,
  alertMetricTone,
  buildAlertEmailHtml,
  buildAlertEmailSubject,
  percentChange,
  wrapAlertEmailHtml,
  type AdsEmailAlertBrandSnapshot,
  type AdsEmailAlertMetricCell,
} from './adsEmailAlert.ts';
import {
  ANNUAL_FEES_REMINDER_SUBJECT,
  buildAnnualFeeReminderEmails,
} from './annualFeeReminder.ts';
import type { AnnualFeeGroup } from './annualFeeIncomes.ts';
import {
  DEFAULT_RECEIVABLES_ALERT_RECIPIENTS,
  RECEIVABLES_ALERT_DUE_WITHIN_DAYS,
  buildReceivablesAlertEmail,
} from './receivablesAlert.ts';
import { buildFccAsanaDigestEmail, buildUnmatchedInquiryEmail, describeFccDigestSchedule, fccAsanaTaskUrl } from './fccAsanaDigest.ts';
import {
  PROJECT_PROGRESS_DIGEST_BCC,
  PROJECT_PROGRESS_DIGEST_TO,
  buildProjectProgressDigestEmail,
  toProjectProgressDigestRows,
  type ProjectProgressDigestSource,
} from './projectProgressDigest.ts';
import {
  KOL_NEW_APPLY_BCC,
  KOL_NEW_APPLY_TO,
  buildKolNewApplyEmail,
  type KolApplyDigestRow,
} from './kolNewApplyDigest.ts';
import { buildDayReportQuestionEmail } from './dayReportQuestionEmail.ts';
import {
  READDY_CONVERSION_RESULT_TO,
  buildReaddyConversionResultEmail,
} from './readdyConversionMail.ts';
import {
  buildInquiryAutoresponderEmail,
  buildInquirySubmissionEmail,
  type InquiryEmailAnswer,
} from './inquiryFormEmail.ts';
import { CANONICAL_SITE_URL, inquiryPublicUrl } from './siteUrl.ts';
import { SYSTEM_NOTIFICATION_BCC } from './systemNotificationSettings.ts';
import { buildQuoteEsignEmail } from './quoteEsign.ts';
import type { AdsClickTrendMetric } from '../types/adsCostTrend.ts';

/** Fixed date so the documented preview does not change with the calendar. */
const SAMPLE_AS_OF = '2026-11-09';

export type SystemNotificationKind = 'scheduled' | 'manual';

export type SystemNotificationRecipients = {
  /** Fixed addresses. Empty when there is no standing list. */
  addresses: readonly string[];
  /** Short To line shown when addresses is empty. */
  summary: string;
  note: string;
};

export type SystemNotificationDoc = {
  id: string;
  name: string;
  kind: SystemNotificationKind;
  subject: string;
  purpose: string;
  trigger: string;
  /** Human schedule. Manual notifications use a sentence instead of a clock time. */
  frequency: string;
  to: SystemNotificationRecipients;
  cc: readonly string[];
  bcc: readonly string[];
  previewHtml: string;
  previewSubject: string;
};

export function buildSystemNotificationCatalog(): SystemNotificationDoc[] {
  const annualPreview = buildAnnualFeePreview();
  const receivablesPreview = buildReceivablesPreview();
  const progressPreview = buildProjectProgressPreview();
  const kolPreview = buildKolNewApplyPreview();
  const questionPreview = buildDayReportQuestionPreview();
  const fccDigestPreview = buildFccDigestPreview();
  const unmatchedPreview = buildUnmatchedPreview();
  const inquirySubmissionPreview = buildInquirySubmissionPreview();
  const inquiryAutoresponderPreview = buildInquiryAutoresponderPreview();
  const adsPreview = buildAdsPreview();
  const readdyPreview = buildReaddyConversionPreview();

  return [
    {
      id: 'annual-fees-reminder',
      name: 'BWT月費/年費收費時間表',
      kind: 'scheduled',
      subject: ANNUAL_FEES_REMINDER_SUBJECT,
      purpose: '提醒年度收費頁上各項目的主負責 PM，跟進即將到期及已逾期未收的月費／年費。',
      trigger: '排程 annual-fees-reminder-weekly 按本頁儲存的香港時間呼叫 annual-fees-reminder。預設每週一 06:00。未啟用、頁面沒有年度收費項目，或沒有任何在職主負責 PM 的有效工作電郵時，不會寄出。',
      frequency: '預設每週一 06:00（香港時間）。可在本頁更改啟用、時間、節奏與額外收件人。',
      to: {
        addresses: [],
        summary: '各項目在職主負責 PM 的工作電郵（每人一封）',
        note: '沒有固定名單。收件人是年度收費頁每個項目的在職主負責 PM 工作電郵。每位 PM 各收一封，內容是頁面上的全部項目，自己負責的項目標示「請你跟進」。沒有主負責 PM、已離職，或沒有有效工作電郵的項目不會新增收件人，項目仍會出現在其他 PM 的郵件裡。本頁可另加固定收件人，他們會另收一封相同內容。Bcc 是 brandingworks.online@gmail.com。',
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: annualPreview.html,
      previewSubject: annualPreview.subject,
    },
    {
      id: 'receivables-alert',
      name: '應收未收日報',
      kind: 'scheduled',
      subject: '應收未收日報 {基準日} — 未收 {筆數} 筆（逾期 {逾期筆數}）',
      purpose: '把已逾期，以及未來 30 日內到期且未收金額大於 0 的收入，整理成一封日報，方便同事跟進未收款。',
      trigger: '排程 receivables-alert-daily 按本頁儲存的香港時間呼叫 receivables-alert。預設每週一 09:00。未啟用或當日沒有符合條件的未收款時不會寄出。更遠的到期日不會寫進郵件。',
      frequency: '預設每週一 09:00（香港時間）。可在本頁更改啟用、時間、節奏與收件人。',
      to: {
        addresses: DEFAULT_RECEIVABLES_ALERT_RECIPIENTS,
        summary: '固定收件人',
        note: `同一封信的 To 包含以上地址。本頁儲存後以設定名單為準。Bcc 是 brandingworks.online@gmail.com。超過 50 人時會分批寄出，每批最多 50 個 To。只列出已逾期或 ${RECEIVABLES_ALERT_DUE_WITHIN_DAYS} 日內到期的未收。`,
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: receivablesPreview.html,
      previewSubject: receivablesPreview.subject,
    },
    {
      id: 'project-progress-digest',
      name: 'MPS 項目進度',
      kind: 'scheduled',
      subject: 'MPS 項目進度（{涵蓋工時日期}）阻滯 {n} · 有問題 {n} · 一般 {n}',
      purpose: '把前一個香港日工時報告裡，進度被評為明顯阻滯、有問題或一般的項目整理成一封信，方便早上跟進。',
      trigger: '排程 project-progress-digest 按本頁儲存的香港時間呼叫 project-progress-digest。預設每個工作天 08:00。只列入評為 1、2 或 3 的項目。4 分、5 分、未連結工時，以及提案（初步或跟進中）不列。同一項目當日多過一次 1–3，只出現在最差分數那一節，表內列出每一次。未啟用或前一個香港日沒有符合的項目時不會寄出。',
      frequency: '預設每個工作天（星期一至五）08:00（香港時間）。可在本頁更改啟用、時間、節奏與收件人。',
      to: {
        addresses: PROJECT_PROGRESS_DIGEST_TO,
        summary: '固定收件人',
        note: '同一封信的 To 是以上地址，不廣播給在職員工。預設 Cc 不用。Bcc 是 brandingworks.online@gmail.com。本頁可改 To、Cc、Bcc。工時報告沒有「需要協助」欄，正式郵件這一格顯示「—」。',
      },
      cc: [],
      bcc: PROJECT_PROGRESS_DIGEST_BCC,
      previewHtml: progressPreview.html,
      previewSubject: progressPreview.subject,
    },
    {
      id: 'kol-new-apply',
      name: 'KOL 新申請',
      kind: 'scheduled',
      subject: 'KOL 新申請（{報告日}）共 {筆數} 筆',
      purpose: '把每個工作天早上之前新寫入 kol_apply 的申請整理成一封信，按申請來源分開。每筆列出姓名、電話、電郵、Instagram、範疇、審核狀態同建立時間，方便同事跟進新報名。不附登入碼。',
      trigger: '排程 kol-new-apply-digest 按本頁儲存的香港時間呼叫 kol-new-apply-digest。預設每個工作天 08:00。掃描 kol_apply，以資料建立時間計算，列入上一個工作天 08:00 至當日 08:00 新寫入的列，並按 source 分開。星期一由上星期五 08:00 起計。未啟用或該時段沒有新申請時不會寄出。',
      frequency: '預設每個工作天（星期一至五）08:00（香港時間）。可在本頁更改啟用、時間、節奏與收件人。星期一涵蓋上星期五 08:00 至當日 08:00，其餘工作天涵蓋前一日 08:00 至當日 08:00。',
      to: {
        addresses: KOL_NEW_APPLY_TO,
        summary: '固定收件人',
        note: '同一封信的 To 是以上地址，不廣播給在職員工。預設 Cc 不用。Bcc 是 brandingworks.online@gmail.com。本頁可改 To、Cc、Bcc。',
      },
      cc: [],
      bcc: KOL_NEW_APPLY_BCC,
      previewHtml: kolPreview.html,
      previewSubject: kolPreview.subject,
    },
    {
      id: 'day-report-question',
      name: '日報疑問提出',
      kind: 'manual',
      subject: '日報疑問 — {提問人}（{匯報日期}）',
      purpose: '同事在提交匯報時，把當筆任務上的疑問電郵給所選的在職員工。疑問只出現在電郵，不會寫入日報。',
      trigger: '同事在提交匯報的任務表單填了「疑問提出」，並選了一位有工作電郵的在職員工，然後按「新增任務」或「更新任務」時寄出。疑問或同事只填了一邊時不會送出該筆任務。兩邊都留空就只儲存任務，不寄信。',
      frequency: '無固定排程。由同事送出該筆任務時寄出。',
      to: {
        addresses: [],
        summary: '表單所選在職員工的工作電郵',
        note: '沒有固定名單。收件人是送出當下所選、狀態為在職、沒有離職日期，而且有工作電郵的同事，一人一封。Reply-to 是提問人的工作電郵；提問人沒有工作電郵時不設 Reply-to。本頁可另加固定收件人，並可設定 Cc、Bcc。未啟用時不寄。',
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: questionPreview.html,
      previewSubject: questionPreview.subject,
    },
    {
      id: 'fcc-asana-digest',
      name: '查詢 Asana 日報',
      kind: 'scheduled',
      subject: '查詢 Asana {日期} — 今日新開 {個數} 個 task',
      purpose: '把當日 BW、FC、WP 新開的查詢 Asana task 放在同一封電郵。包括讀 EmailMeForm 郵件開的 task、表格設定送出後開的 task，以及 BW 電郵查詢開的 task，並列出來源、Asana 連結和而家的狀態。',
      trigger: '排程 fcc-asana-digest 於本頁儲存的香港時間寄出。已啟用而且有至少一個收件人時才寄出。某個部門當日沒有新 task 仍會列出 0 個。同一日不會寄第二次。',
      frequency: describeFccDigestSchedule({
        enabled: false,
        sendTime: '18:00',
        cadence: 'daily',
        weekday: 1,
      }),
      to: {
        addresses: [],
        summary: '本頁設定儲存的收件人',
        note: '沒有固定名單。收件人、幾點寄、每日／星期一至五／每週哪一日，都在這張卡的設定儲存。Cc 不用。Bcc 是 brandingworks.online@gmail.com。未啟用或沒有有效電郵就不會寄。',
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: fccDigestPreview.html,
      previewSubject: fccDigestPreview.subject,
    },
    {
      id: 'asana-inquiry-unmatched',
      name: '查詢對不上規則',
      kind: 'manual',
      subject: 'Asana 查詢對不上規則 — {部門}',
      purpose: 'BW 或 FC 收到 EmailMeForm，或 BW 收到電郵查詢，但對不上現有規則、所以未有開 task 時，通知收件人去加一行，或者在錯誤頁略過。',
      trigger: 'BW 或 FC 的郵件同步第一次記低一封對不上規則的信時寄出。BW 的 EmailMeForm 和電郵查詢都適用。同一封信不會再寄。本頁可另存收件人；名單留空時沿用查詢 Asana 日報的名單。未啟用或兩份名單都是空的，就只記在錯誤頁，不寄信。',
      frequency: '無固定排程。對不上規則的新郵件出現時寄出。',
      to: {
        addresses: [],
        summary: '同查詢 Asana 日報的收件人',
        note: '本頁名單留空時，沿用查詢 Asana 日報的收件人。可另設 Cc、Bcc。未啟用就不寄。',
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: unmatchedPreview.html,
      previewSubject: unmatchedPreview.subject,
    },
    {
      id: 'inquiry-form-submission',
      name: '自訂表格新回覆通知',
      kind: 'manual',
      subject: '新表格回覆 — {表格名稱}',
      purpose: '客人送出由「表格設定」建立的自訂表格後，把欄位答案及上載檔案的限時下載連結寄給該表格設定的同事。',
      trigger: '客人成功送出公開表格，而且該表格已開啟「新回覆通知」及最少有一個收件人時寄出。同一份回覆重試不會重複寄。',
      frequency: '無固定排程。客人成功送出表格時寄出。',
      to: {
        addresses: [],
        summary: '每份表格「通知與回覆」內設定的收件人',
        note: '每份表格有自己的 To 名單。Reply-to 可選用該表格其中一個電郵欄位。Cc 不用。Bcc 是 brandingworks.online@gmail.com。主旨、是否包括空白欄位和訪客 IP 都由該表格設定。通知一定寫上連結所屬網站、完整表格連結，以及追蹤到的來源頁面；追蹤不到時來源頁面寫「沒有」。BW、FC、WP 的連結用表格設定入面該部門的公開網域。寄件地址用該部門的回覆電郵網域，格式係 noreply@該網域；未設定就用系統現有寄件地址。上載檔案以有效 7 日的私人下載連結附上。',
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: inquirySubmissionPreview.html,
      previewSubject: inquirySubmissionPreview.subject,
    },
    {
      id: 'inquiry-form-autoresponder',
      name: '自訂表格自動回覆',
      kind: 'manual',
      subject: '已收到你的 {表格名稱}',
      purpose: '客人送出自訂表格後，向表格內指定的電郵欄位寄出確認信和資料副本；副本內的上載檔案使用限時下載連結。',
      trigger: '客人成功送出公開表格，而且該表格已開啟「自動回覆客人」及選好有效電郵欄位時寄出。同一份回覆重試不會重複寄。',
      frequency: '無固定排程。客人成功送出表格時寄出。',
      to: {
        addresses: [],
        summary: '表格內指定的客人電郵欄位',
        note: '沒有固定收件人。每份表格可選擇一個電郵欄位作 To，並設定寄件人顯示名稱、Reply-to、主旨、內容及是否附上回覆副本。寄件地址用該表格部門在表格設定儲存的回覆電郵網域，格式係 noreply@該網域；未設定就用系統現有寄件地址。信內會寫明這是哪個網站的查詢。Cc 不用。Bcc 是 brandingworks.online@gmail.com。副本內的檔案下載連結有效 7 日。',
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: inquiryAutoresponderPreview.html,
      previewSubject: inquiryAutoresponderPreview.subject,
    },
    {
      id: 'ads-email-alert',
      name: '廣告成效預警',
      kind: 'manual',
      subject: `廣告成效預警（{本期} vs {上期}）— {品牌數} 個品牌 CPC/CPA 上升超過 ${ADS_EMAIL_ALERT_THRESHOLD}%`,
      purpose: '把 Google Ads／Facebook Ads 中 CPC 或 CPA 較上一期上升超過門檻的品牌整理成報告，寄給指定同事。',
      trigger: `同事在營銷管理「電郵預警通知」按「發送電郵預警」才會寄出。預設帶入 CPC 或 CPA 上升超過 ${ADS_EMAIL_ALERT_THRESHOLD}% 的品牌，寄出前可以改品牌、收件人、主旨與內文。`,
      frequency: '無固定排程。由同事手動發送。',
      to: {
        addresses: [],
        summary: '發送時勾選的同事工作電郵',
        note: `發送當下勾選的同事工作電郵，全部放在同一封信的 To。開啟對話框時，若員工名單有 ${DEFAULT_ADS_EMAIL_ALERT_STAFF_NAMES.join('、')}，會預先勾選這兩位。`,
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: adsPreview.html,
      previewSubject: adsPreview.subject,
    },
    {
      id: 'readdy-framer-conversion',
      name: 'Readdy → Framer 轉換結果',
      kind: 'manual',
      subject: '【MPS】{網站名稱}(Readdy-{編號})轉換結果 {日期}',
      purpose: '在頁面清單勾選後按「開始轉換」，後台跑完會把每個頁面的成功或失敗結果寄出，方便同事不用守在工作台前也能知道有沒有寫進 Framer。工作台開啟「自動 Publish」時，全部頁面處理完會再 Publish 一次，信裡多一行 Publish 結果。',
      trigger: '同事在 Readdy → Framer 轉換工作台按「選擇頁面」，清單預設全選，確認後按「開始轉換」，伺服器佇列跑完時寄出。佇列函式尚未部署時，改由瀏覽器在任務結束時寄出。全部頁面成功寄成功結果；有頁面失敗、任務中止或中途出錯寄失敗結果。自動 Publish 開啟時，成功寫入的頁面會在結束時 Publish，結果寫在同一封信。',
      frequency: '無固定排程。由同事手動開始轉換，任務結束時寄出。',
      to: {
        addresses: [READDY_CONVERSION_RESULT_TO],
        summary: '固定收件人',
        note: '成功與失敗都寄到本頁儲存的名單。預設是這個地址。可另設 Cc、Bcc。未啟用就不寄。',
      },
      cc: [],
      bcc: SYSTEM_NOTIFICATION_BCC,
      previewHtml: readdyPreview.html,
      previewSubject: readdyPreview.subject,
    },
    quoteNotice(
      'quote-customer-signed',
      '客戶已簽署報價',
      'customer_signed',
      '客戶在公開連結完成簽署後，通知這張報價的 PM 與建立連結的同事去補蓋公司章。',
      '客戶成功簽署，狀態變成客戶已簽署時寄出。',
      '報價單 PM 對應員工的工作電郵，以及建立分享連結的同事電郵',
    ),
    quoteNotice(
      'quote-declined',
      '客戶拒絕報價',
      'declined',
      '客戶在公開連結拒絕報價後，通知 PM 與建立連結的同事。',
      '客戶送出拒絕原因，狀態變成已拒絕時寄出。',
      '報價單 PM 對應員工的工作電郵，以及建立分享連結的同事電郵',
    ),
    quoteNotice(
      'quote-comment',
      '報價新留言',
      'comment',
      '客戶在公開連結留下新訊息後，通知 PM 與建立連結的同事。',
      '客戶送出留言時寄出。',
      '報價單 PM 對應員工的工作電郵，以及建立分享連結的同事電郵',
    ),
    quoteNotice(
      'quote-share-expiring',
      '報價連結即將到期',
      'expiring',
      '分享連結將在三天內到期時提醒 PM，方便在客戶簽署前延期或重發。',
      '連結尚未撤銷、尚未寄過這次提醒，而且到期時間落在未來三天內。',
      '報價單 PM 對應員工的工作電郵，以及建立分享連結的同事電郵',
      'scheduled',
      '預設每日 09:00（香港時間）。可在本頁更改啟用、時間與節奏。由 quote-public 的 remind_expiring 寄出，部署後才掛上排程。',
    ),
    quoteNotice(
      'quote-completed',
      '雙方已簽署報價',
      'completed',
      '同事補蓋公司章並產生雙方已簽署版後，用原來的連結通知客戶。',
      '狀態變成雙方已簽署時寄出。分享連結上沒有客戶電郵就不會寄。',
      '發送連結時填寫的客戶電郵',
    ),
    quoteNotice(
      'quote-voided',
      '報價已作廢',
      'voided',
      '同事作廢已發出的報價後通知客戶，說明連結已失效。',
      '狀態變成已作廢，而且分享連結上有客戶電郵時寄出。',
      '發送連結時填寫的客戶電郵',
    ),
  ];
}

function quoteNotice(
  id: string,
  name: string,
  event: 'customer_signed' | 'declined' | 'comment' | 'expiring' | 'completed' | 'voided',
  purpose: string,
  trigger: string,
  toSummary: string,
  kind: 'manual' | 'scheduled' = 'manual',
  frequency = '無固定排程。事件發生時寄出。',
): SystemNotificationDoc {
  const preview = buildQuoteEsignEmail({
    event,
    quoteNo: 'BWL-2612-001',
    title: '開幕酒會',
    customerName: '示例客戶',
    linkUrl: `${CANONICAL_SITE_URL}/quote/view/0123456789abcdef0123456789abcdef`,
    extra: event === 'declined' ? '預算超出' : event === 'comment' ? '請調整場地佈置' : undefined,
  });
  return {
    id,
    name,
    kind,
    subject: preview.subject,
    purpose,
    trigger,
    frequency,
    to: { addresses: [], summary: toSummary, note: '沒有符合的電郵時不寄，並在報價審計留下沒有收件人。本頁可另加固定收件人，並可設定 Cc、Bcc。未啟用時不寄。' },
    cc: [],
    bcc: SYSTEM_NOTIFICATION_BCC,
    previewHtml: preview.html,
    previewSubject: preview.subject,
  };
}

function buildAnnualFeePreview(): { html: string; subject: string } {
  const groups: AnnualFeeGroup[] = [
    {
      projectId: 'sample-web',
      projectName: '範例網頁保養',
      clientName: '範例客戶',
      projectTypeKey: 'bwt_web',
      projectStatus: 'confirmed',
      totalBilled: 24000,
      installmentCount: 12,
      nextDueDate: '2026-11-16',
      nextBilledAmount: 2000,
      expiredOutstanding: 2000,
      upcomingAmount: 4000,
      rows: [],
      defaultRows: [
        {
          id: 'sample-web-overdue',
          projectName: '範例網頁保養',
          clientName: '範例客戶',
          typeLabel: '主要收入',
          installmentNumber: 10,
          currency: 'HKD',
          billedAmount: 2000,
          paymentAmount: 0,
          outstanding: 2000,
          dueDate: '2026-10-16',
          paymentStatus: 'Not Received',
        },
        {
          id: 'sample-web-upcoming',
          projectName: '範例網頁保養',
          clientName: '範例客戶',
          typeLabel: '主要收入',
          installmentNumber: 11,
          currency: 'HKD',
          billedAmount: 2000,
          paymentAmount: 0,
          outstanding: 2000,
          dueDate: '2026-11-16',
          paymentStatus: 'Not Received',
        },
      ],
    },
    {
      projectId: 'sample-system',
      projectName: '範例系統保養',
      clientName: '另一客戶',
      projectTypeKey: 'bwt_system',
      projectStatus: 'confirmed',
      totalBilled: 36000,
      installmentCount: 12,
      nextDueDate: '2026-11-20',
      nextBilledAmount: 3000,
      expiredOutstanding: 0,
      upcomingAmount: 3000,
      rows: [],
      defaultRows: [
        {
          id: 'sample-system-upcoming',
          projectName: '範例系統保養',
          clientName: '另一客戶',
          typeLabel: '主要收入',
          installmentNumber: 8,
          currency: 'HKD',
          billedAmount: 3000,
          paymentAmount: 0,
          outstanding: 3000,
          dueDate: '2026-11-20',
          paymentStatus: 'Not Received',
        },
      ],
    },
  ];

  const built = buildAnnualFeeReminderEmails({
    asOf: SAMPLE_AS_OF,
    siteOrigin: CANONICAL_SITE_URL,
    groups,
    assignments: [
      {
        projectId: 'sample-web',
        projectName: '範例網頁保養',
        staffId: 'sample-pm',
        name: '主負責 PM（範例）',
        email: 'pm@example.com',
        active: true,
      },
      {
        projectId: 'sample-system',
        projectName: '範例系統保養',
        staffId: 'sample-other-pm',
        name: '另一位 PM（範例）',
        email: 'other-pm@example.com',
        active: true,
      },
    ],
  });
  const email = built.emails.find((item) => item.to === 'pm@example.com') ?? built.emails[0];
  return { html: email?.html ?? '', subject: email?.subject ?? ANNUAL_FEES_REMINDER_SUBJECT };
}

function buildReceivablesPreview(): { html: string; subject: string } {
  const email = buildReceivablesAlertEmail({
    asOf: SAMPLE_AS_OF,
    siteOrigin: CANONICAL_SITE_URL,
    projects: [
      {
        projectId: 'sample-project',
        projectName: '範例客戶項目',
        projectStatus: 'confirmed',
        clientName: '範例客戶',
        contactPerson: '陳先生',
        phone: '91234567',
        email: 'client@example.com',
        lines: [
          {
            id: 'sample-overdue',
            typeLabel: '主要收入',
            installmentNumber: 2,
            currency: 'HKD',
            billedAmount: 8000,
            paymentAmount: 0,
            outstanding: 8000,
            dueDate: '2026-10-20',
            paymentStatus: 'Not Received',
          },
          {
            id: 'sample-upcoming',
            typeLabel: '主要收入',
            installmentNumber: 3,
            currency: 'HKD',
            billedAmount: 8000,
            paymentAmount: 0,
            outstanding: 8000,
            dueDate: '2026-11-16',
            paymentStatus: 'Not Received',
          },
        ],
      },
    ],
  });
  return { html: email.html, subject: email.subject };
}

function metricCell(
  metric: AdsClickTrendMetric,
  current: number,
  previous: number,
): AdsEmailAlertMetricCell {
  const percent = percentChange(current, previous);
  return { metric, current, previous, percent, tone: alertMetricTone(metric, percent) };
}

function buildProjectProgressPreview(): { html: string; subject: string } {
  const sources: ProjectProgressDigestSource[] = [
    {
      progressLevel: 1,
      hours: 3.5,
      workLabel: '現場跟進',
      description: '物料未到，不能開工',
      reporterName: '李小明',
      helpNeeded: 'Franco傾下',
      hubId: 'sample-shop',
      hubName: '範例店鋪',
      relatedType: 'quotation_client',
      relatedRecordId: 'sample-shop',
      clientStatus: 'confirmed',
      clientName: '範例店鋪',
      mainPmName: '陳大文',
    },
    {
      progressLevel: 3,
      hours: 2,
      workLabel: '平面圖',
      description: '平面已出',
      reporterName: '王設計師',
      helpNeeded: '',
      hubId: 'sample-shop',
      hubName: '範例店鋪',
      relatedType: 'quotation_client',
      relatedRecordId: 'sample-shop',
      clientStatus: 'confirmed',
      clientName: '範例店鋪',
      mainPmName: '陳大文',
    },
    {
      progressLevel: 3,
      hours: 4,
      workLabel: '報價',
      description: '按計劃出報價',
      reporterName: '張同事',
      helpNeeded: '不需要',
      hubId: 'sample-furniture',
      hubName: '範例傢俬',
      relatedType: 'quotation_client',
      relatedRecordId: 'sample-furniture',
      clientStatus: 'confirmed',
      clientName: '範例傢俬',
      mainPmName: '林 PM',
    },
  ];
  const email = buildProjectProgressDigestEmail({
    reportDate: '2026-11-23',
    coveredDate: '2026-11-22',
    rows: toProjectProgressDigestRows(sources, CANONICAL_SITE_URL),
  });
  return { html: email.html, subject: email.subject };
}

function buildKolNewApplyPreview(): { html: string; subject: string } {
  const rows: KolApplyDigestRow[] = [
    {
      id: 'sample-manual',
      name: '陳小美',
      nameEn: null,
      email: 'mei@example.com',
      phone: '91234567',
      instagramAccount: 'mei.eats',
      instagramFollowers: 12800,
      specialty: '食評',
      blogThemes: ['美食 Food'],
      talentCategories: [],
      auditStatus: 'pending_review',
      source: '手動新增',
      createdAt: '2026-11-16T14:20:00.000Z',
    },
    {
      id: 'sample-artist',
      name: '林大文',
      nameEn: 'Lam Tai Man',
      email: 'taiman@example.com',
      phone: '61234567',
      instagramAccount: null,
      instagramFollowers: null,
      specialty: null,
      blogThemes: [],
      talentCategories: ['host', 'photo_model'],
      auditStatus: 'pending_review',
      source: 'artist_form',
      createdAt: '2026-11-16T02:05:00.000Z',
    },
  ];
  const email = buildKolNewApplyEmail({
    window: {
      startIso: '2026-11-16T00:00:00.000Z',
      endIso: '2026-11-17T00:00:00.000Z',
      startLabel: '2026-11-16 08:00',
      endLabel: '2026-11-17 08:00',
      reportDate: '2026-11-17',
    },
    rows,
    siteOrigin: CANONICAL_SITE_URL,
  });
  return { html: email.html, subject: email.subject };
}

function buildDayReportQuestionPreview(): { html: string; subject: string } {
  return buildDayReportQuestionEmail({
    askerName: '李小明',
    askerEmail: 'ming@example.com',
    reportDate: '2026-11-09',
    workTitle: '撰寫產品介紹',
    relatedName: '範例客戶項目',
    question: '這段文案的語氣是否要再正式一點？\n客戶想保留「手工」兩個字。',
  });
}

function buildFccDigestPreview(): { html: string; subject: string } {
  const email = buildFccAsanaDigestEmail({
    date: '2026-11-19',
    departments: [
      {
        label: 'BW',
        color: '#0369a1',
        tasks: [{
          title: '辦公室工程設計 - 範例客人 9123 4567 範例公司',
          url: fccAsanaTaskUrl('1000000000000001'),
          completed: false,
          assignee: '範例同事',
          projects: ['BWL Active 1 準備報價單 Quote Stage'],
          source: 'emailmeform',
        }],
      },
      {
        label: 'FC',
        color: '#0f766e',
        tasks: [{
          title: 'FC Catering - 另一客人 6123 4567 到會公司',
          url: fccAsanaTaskUrl('1000000000000002'),
          completed: true,
          assignee: '範例同事',
          projects: ['FCC Active 1 到會報價 Catering Follow Up'],
          source: 'form',
          site: 'Food Channels',
        }],
      },
      { label: 'WP', color: '#6d28d9', tasks: [] },
    ],
  });
  return { html: email.html, subject: email.subject };
}

function buildUnmatchedPreview(): { html: string; subject: string } {
  const email = buildUnmatchedInquiryEmail({
    department: 'BW',
    subjectLine: '寫字樓 Office工程查詢: 範例客人 9123 4567',
    receivedOn: '2026-11-26',
  });
  return { html: email.html, subject: email.subject };
}

const SAMPLE_INQUIRY_ANSWERS: InquiryEmailAnswer[] = [
  { label: '姓名', value: '陳大文' },
  { label: '電郵', value: 'customer@example.com' },
  { label: '查詢項目', value: ['報價', '參觀'] },
  { label: '其他資料', value: '希望下星期安排電話跟進。' },
  {
    label: '參考檔案',
    value: [],
    files: [{ name: 'office-plan.pdf', url: 'https://example.com/sample-signed-download' }],
  },
];

function buildInquirySubmissionPreview(): { html: string; subject: string } {
  return buildInquirySubmissionEmail({
    formName: '辦公室工程查詢',
    websiteName: 'Office Design 辦公室設計工程',
    websiteDomain: 'hkofficedesign.com',
    linkPath: inquiryPublicUrl('office-quote-k4p7', 'inquiry.example.com'),
    answers: SAMPLE_INQUIRY_ANSWERS,
    submittedAt: '2026/11/27 14:30:00',
    referrer: 'https://hkofficedesign.com/contact',
  });
}

function buildInquiryAutoresponderPreview(): { html: string; subject: string } {
  return buildInquiryAutoresponderEmail({
    formName: '辦公室工程查詢',
    websiteName: 'Office Design 辦公室設計工程',
    websiteDomain: 'hkofficedesign.com',
    answers: SAMPLE_INQUIRY_ANSWERS,
    senderName: 'Office Design',
    messageTemplate: '陳大文你好，多謝你的查詢。我們已收到資料，會盡快跟進。',
    includeCopy: true,
  });
}

function buildAdsPreview(): { html: string; subject: string } {
  const cells = {
    impr: metricCell('impr', 12000, 10000),
    clicks: metricCell('clicks', 480, 500),
    conv: metricCell('conv', 18, 20),
    cpc: metricCell('cpc', 6.5, 4.8),
    cpa: metricCell('cpa', 140, 100),
  } satisfies Record<AdsClickTrendMetric, AdsEmailAlertMetricCell>;
  const flagged: AdsEmailAlertBrandSnapshot[] = [
    {
      brandId: 'sample-brand',
      brandCode: 'BWT',
      displayName: '範例品牌',
      campaignCount: 3,
      cells,
      isCostAlert: true,
    },
  ];
  const period = {
    current: '近 30 日',
    previous: '上一個 30 日',
    currentRange: '2026/10/11–2026/11/09',
    previousRange: '2026/09/11–2026/10/10',
  };
  return {
    subject: buildAlertEmailSubject(flagged, period),
    html: wrapAlertEmailHtml(buildAlertEmailHtml({ flagged, period, asOf: SAMPLE_AS_OF })),
  };
}

function buildReaddyConversionPreview(): { html: string; subject: string } {
  const email = buildReaddyConversionResultEmail({
    siteName: '範例現場音樂',
    readdyCode: '16106125',
    date: SAMPLE_AS_OF,
    framerProjectUrl: 'https://framer.com/projects/example',
    kind: 'success',
    unstarted: 0,
    pages: [
      { path: '/', title: '首頁', status: 'migrated', sectionCount: 6 },
      { path: '/services', title: '服務', status: 'migrated', sectionCount: 4 },
    ],
    publishNote: '已 Publish 到正式站 https://example.com',
  });
  return { html: email.html, subject: email.subject };
}
