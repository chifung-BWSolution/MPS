import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BadgeCheck,
  BookOpen,
  Building2,
  Clock3,
  CreditCard,
  Database,
  FileText,
  KeyRound,
  Layers,
  ListChecks,
  Mail,
  Plug,
  ScrollText,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';

/**
 * 「系統設定」的五大管理領域（設計書 v1.0 §3）。
 *
 * 這裡只管展示與導覽：領域、領域內的分類藥丸、頁面卡片文案與 KPI。
 * 路由與權限仍由 `settingsCatalog`（模組設定頁）與 AppContext 的
 * settings 二級選單決定，本檔只負責把它們按管理領域重新分組，
 * 因此不會產生新的網址。
 */

export type SettingsDomainId =
  | 'data-ops'
  | 'org-access'
  | 'automation'
  | 'commerce'
  | 'monitoring';

export interface SettingsDomainKpi {
  label: string;
  value: number;
  unit: string;
  foot: string;
  icon: LucideIcon;
}

export interface SettingsDomainPage {
  /** `#settings/<id>`，沿用原本的二級 id。 */
  id: string;
  label: string;
  /** 卡片右上角的類型標籤（等於所屬藥丸的短標籤）。 */
  typeLabel: string;
  /** 卡片右上角的狀態徽章；描述管理範疇，不是即時狀態。 */
  badge: string;
  description: string;
  /** 卡片頁腳的關鍵摘要。 */
  statusSummary: string;
  /** 主按鈕動詞。 */
  primaryLabel: string;
  /** 只有管理層或以上能進入。 */
  adminOnly?: boolean;
}

export interface SettingsDomainGroup {
  id: string;
  /** 分段標題（長標籤）。 */
  label: string;
  /** 藥丸文案（短標籤）。 */
  shortLabel: string;
  description: string;
  dotClass: string;
  pages: SettingsDomainPage[];
}

export interface SettingsDomain {
  id: SettingsDomainId;
  label: string;
  description: string;
  icon: LucideIcon;
  iconClass: string;
  /** 整個領域都只給管理層；單頁權限仍看 page.adminOnly。 */
  adminOnly: boolean;
  groups: SettingsDomainGroup[];
  kpis: SettingsDomainKpi[];
}

const DATA_OPS: SettingsDomain = {
  id: 'data-ops',
  label: '數據與維運',
  description:
    '網站追蹤、廣告同步、帳號頻道與業務主檔。改追蹤 ID、調同步排程、換頻道歸屬，都在這一區的四類設定裡。',
  icon: Plug,
  iconClass: 'bg-blue-50 text-blue-600',
  adminOnly: false,
  groups: [
    {
      id: 'website-tracking',
      label: '網站分析與追蹤串接',
      shortLabel: '網站與追蹤',
      description:
        '表單轉換、來源歸因與 GA4、Search Console、廣告追蹤 ID 一起設定，一次完成網站上線與追蹤檢查。',
      dotClass: 'bg-blue-500',
      pages: [
        {
          id: 'analytics-connections',
          label: '分析工具連接',
          typeLabel: '網站追蹤',
          badge: '4 平台串接',
          description:
            '統一管理各網站的 GA4、Search Console、Google Ads 與 Facebook Ads 連線狀態與帳戶識別碼，確保成效數據正確回傳。',
          statusSummary: 'GA4 · Search Console · Google Ads · Facebook Ads',
          primaryLabel: '管理連接',
        },
        {
          id: 'form-settings',
          label: '表格設定',
          typeLabel: '網站追蹤',
          badge: '表單規則',
          description:
            '設定網站查詢表單的欄位結構、提交通知對象與轉換追蹤配置，影響名單收集與來源歸因記錄。',
          statusSummary: '查詢表單 · 提交通知 · 轉換追蹤',
          primaryLabel: '設定表單',
        },
      ],
    },
    {
      id: 'ads-ops',
      label: '廣告數據同步、標籤與預警',
      shortLabel: '廣告與同步',
      description:
        '廣告成效數據管線的完整流程：標籤分類歸因、排程同步抓數、異常預警通知。',
      dotClass: 'bg-rose-500',
      pages: [
        {
          id: 'ads-data-sync',
          label: '廣告數據同步',
          typeLabel: '廣告與同步',
          badge: '每日自動同步',
          description:
            '觸發並監控 Google Ads、Facebook Ads、GA4 與 Search Console 數據同步排程，確保報表與看板維持最新狀態。',
          statusSummary: 'Google Ads · Facebook Ads · GA4 · GSC',
          primaryLabel: '設定同步',
        },
        {
          id: 'ads-tags',
          label: '廣告標籤',
          typeLabel: '廣告與同步',
          badge: '標籤分類',
          description:
            '管理 Google Ads 與 Facebook Ads 廣告活動共用標籤及啟用狀態，方便後續進行跨平台成效篩選與分組統計。',
          statusSummary: '跨平台共用標籤與啟用狀態',
          primaryLabel: '管理標籤',
        },
        {
          id: 'ads-email-alert',
          label: '電郵預警通知',
          typeLabel: '廣告與同步',
          badge: '通知規則',
          description:
            '以品牌維度監控相對上一期的成效波動，當 CPC 或 CPA 異常上升時自動發送預警電郵通知相關人員。',
          statusSummary: 'CPC / CPA 閾值與收件人',
          primaryLabel: '設定預警',
        },
      ],
    },
    {
      id: 'channels-accounts',
      label: '帳號、頻道與登入驗證',
      shortLabel: '帳號與頻道',
      description:
        '集中管理身分識別、頻道歸屬與驗證安全；新增成員或排查帳號權限時毋須跨區查找。',
      dotClass: 'bg-violet-500',
      pages: [
        {
          id: 'channels',
          label: '頻道設定',
          typeLabel: '帳號與頻道',
          badge: '頻道管理',
          description:
            '管理 Vchannel 基本資訊與對應的外部發佈平台配置，協助區分不同頻道的內容與作業歸屬。',
          statusSummary: 'Vchannel 主檔與發佈平台',
          primaryLabel: '管理頻道',
        },
        {
          id: 'accounts',
          label: '平台帳號',
          typeLabel: '帳號與頻道',
          badge: '帳號綁定',
          description:
            '管理 Vchannel 對應的外部平台登入帳號（Login），支援多頻道共用並確保權限與帳號來源一致。',
          statusSummary: '多頻道共用平台 Login',
          primaryLabel: '管理帳號',
        },
        {
          id: 'login-methods',
          label: '登入方式',
          typeLabel: '帳號與頻道',
          badge: '安全驗證',
          description:
            '管理影片製作相關帳號的登入驗證方式、備援聯絡資料與雙重驗證（2FA），兼顧操作便利與帳號安全。',
          statusSummary: '帳密 · 2FA · 備援聯絡',
          primaryLabel: '設定登入',
        },
      ],
    },
    {
      id: 'master-data',
      label: '業務主檔與分類規則',
      shortLabel: '業務主檔',
      description:
        '系統底層的分類標準與表單必填規則；變動頻率較低，獨立成區避免干擾日常平台串接。',
      dotClass: 'bg-amber-500',
      pages: [
        {
          id: 'work-categories',
          label: '工作類型',
          typeLabel: '業務主檔',
          badge: '關聯規則',
          description:
            '管理工作匯報類別的關聯規則（必填、選填或不關聯），並設定可多選的網站系統、客戶項目或影片頻道。',
          statusSummary: '必填／選填／不關聯規則',
          primaryLabel: '編輯規則',
        },
        {
          id: 'output-types',
          label: '成果類型',
          typeLabel: '業務主檔',
          badge: '成果選項',
          description:
            '管理日報成果類型的名稱、啟用狀態與下拉順序。改名會同步已儲存的匯報，停用後不再出現在新的選擇。',
          statusSummary: '日報成果類型與顯示順序',
          primaryLabel: '編輯類型',
        },
        {
          id: 'doc-types',
          label: '文件類型',
          typeLabel: '業務主檔',
          badge: '分類主檔',
          description:
            '管理項目與報價流程中文件可選用的標準分類選項，讓團隊在歸檔與檢索文件時保持一致。',
          statusSummary: '報價與項目文件分類',
          primaryLabel: '編輯類型',
        },
        {
          id: 'project-types',
          label: '項目類型',
          typeLabel: '業務主檔',
          badge: '編號與分類',
          description:
            '管理專案所屬的類型分類以及對應的 Pitching 編號前綴規則，協助區分不同性質的專案追蹤維度。',
          statusSummary: '類型分類 · Pitching 編號前綴',
          primaryLabel: '編輯類型',
        },
      ],
    },
  ],
  kpis: [
    { label: '設定類型', value: 4, unit: '類', foot: '網站追蹤 · 廣告 · 帳號 · 主檔', icon: Layers },
    { label: '設定項目', value: 12, unit: '項', foot: '本領域全部設定頁', icon: Settings2 },
    { label: '平台串接', value: 4, unit: '項', foot: 'GA4 · GSC · Google Ads · Meta', icon: Plug },
    { label: '主檔規則', value: 4, unit: '項', foot: '工作 · 成果 · 文件 · 項目類型', icon: Database },
  ],
};

const ORG_ACCESS: SettingsDomain = {
  id: 'org-access',
  label: '組織與權限',
  description:
    '員工資料、登入帳號、角色授權與公司品牌主檔。新增成員、查某個人為什麼看不到某頁，都從這六頁開始。',
  icon: Users,
  iconClass: 'bg-violet-50 text-violet-600',
  adminOnly: true,
  groups: [
    {
      id: 'people',
      label: '人員與登入帳號',
      shortLabel: '人員與帳號',
      description: '員工主檔與系統登入帳號；入職開通、離職停用都在這兩頁完成。',
      dotClass: 'bg-blue-500',
      pages: [
        {
          id: 'staff-directory',
          label: '員工列表',
          typeLabel: '人員與帳號',
          badge: '員工主檔',
          description:
            '查看所有員工資料；資料由 OTC2 的 staff_sync 同步至 staffs，在 MPS 內不直接修改。',
          statusSummary: '在職狀態與所屬部門',
          primaryLabel: '查看員工',
          adminOnly: true,
        },
        {
          id: 'users',
          label: '用戶管理',
          typeLabel: '人員與帳號',
          badge: '登入帳號',
          description:
            '從員工列表選擇員工加入系統，開通或停用 Google 電郵登入，控制誰能進入 MPS。',
          statusSummary: '帳號開通與停用',
          primaryLabel: '管理帳號',
          adminOnly: true,
        },
      ],
    },
    {
      id: 'roles',
      label: '角色定義與頁面授權',
      shortLabel: '角色與權限',
      description: '角色定義與逐頁授權；要改「誰能進哪一頁」，這兩頁是唯一入口。',
      dotClass: 'bg-violet-500',
      pages: [
        {
          id: 'roles',
          label: '角色權限',
          typeLabel: '角色與權限',
          badge: '身份標籤',
          description:
            '檢視各身份標籤目前的存取範圍；標籤本身在員工列表或用戶管理指派。',
          statusSummary: '角色定義與模組授權',
          primaryLabel: '檢視角色',
          adminOnly: true,
        },
        {
          id: 'permissions-matrix',
          label: '權限矩陣',
          typeLabel: '角色與權限',
          badge: '頁面權限',
          description:
            '全站角色 × 頁面權限總表，逐頁指定哪些角色可以進入；未設定的頁面沿用原本的預設規則。',
          statusSummary: '角色 × 頁面權限總表',
          primaryLabel: '開啟矩陣',
          adminOnly: true,
        },
      ],
    },
    {
      id: 'company-brand',
      label: '公司與品牌主檔',
      shortLabel: '公司與品牌',
      description: '公司與品牌兩層主檔；報價、項目的歸屬都掛在這兩層之下。',
      dotClass: 'bg-emerald-500',
      pages: [
        {
          id: 'companies',
          label: '公司管理',
          typeLabel: '公司與品牌',
          badge: '公司主檔',
          description: '管理多間公司資料及銀行帳戶，作為報價與收款的歸屬單位。',
          statusSummary: '集團與子公司主檔',
          primaryLabel: '管理公司',
          adminOnly: true,
        },
        {
          id: 'brands',
          label: '品牌管理',
          typeLabel: '公司與品牌',
          badge: '品牌主檔',
          description: '管理品牌，每個品牌歸屬於一間公司；廣告成效與內容排程都以品牌維度彙總。',
          statusSummary: '品牌歸屬與主檔',
          primaryLabel: '管理品牌',
          adminOnly: true,
        },
      ],
    },
  ],
  kpis: [
    { label: '權限模組', value: 6, unit: '項', foot: '本領域全部設定頁', icon: ShieldCheck },
    { label: '帳號與人員', value: 2, unit: '項', foot: '員工主檔 · 登入帳號', icon: Users },
    { label: '角色與矩陣', value: 2, unit: '項', foot: '角色定義 · 逐頁授權', icon: KeyRound },
    { label: '組織架構', value: 2, unit: '項', foot: '公司主檔 · 品牌主檔', icon: Building2 },
  ],
};

const AUTOMATION: SettingsDomain = {
  id: 'automation',
  label: '自動化與通知',
  description:
    '排程任務、通知規則、第三方憑證與發信服務。系統自己該做的事、以及它出問題時要通知誰，都在這裡設定。',
  icon: Clock3,
  iconClass: 'bg-amber-50 text-amber-600',
  adminOnly: true,
  groups: [
    {
      id: 'schedule-integrations',
      label: '排程任務與外部憑證',
      shortLabel: '排程與整合',
      description: '系統自己跑的排程、對外連接用的憑證；同步沒更新或 API 呼叫失敗，先查這兩頁。',
      dotClass: 'bg-amber-500',
      pages: [
        {
          id: 'scheduled-tasks',
          label: '定時任務中心',
          typeLabel: '排程與整合',
          badge: 'Cron Job',
          description:
            '系統自動化排程的執行監控，可看最近一次結果、耗時與失敗原因，必要時手動重跑。',
          statusSummary: '排程清單與執行紀錄',
          primaryLabel: '管理排程',
          adminOnly: true,
        },
        {
          id: 'integrations',
          label: '整合連接與憑證',
          typeLabel: '排程與整合',
          badge: 'API 憑證',
          description:
            '第三方 API Key 與 OAuth 憑證的集中管理，包含到期提醒與最後驗證時間。',
          statusSummary: 'API Key · OAuth 憑證',
          primaryLabel: '管理憑證',
          adminOnly: true,
        },
      ],
    },
    {
      id: 'notify-email',
      label: '通知規則、發信與紀錄',
      shortLabel: '通知與電郵',
      description: '事件觸發規則、發信服務與已寄出的通知紀錄，三頁串成一條通知鏈。',
      dotClass: 'bg-cyan-500',
      pages: [
        {
          id: 'notification-rules',
          label: '通知規則中心',
          typeLabel: '通知與電郵',
          badge: '事件規則',
          description:
            '設定系統事件觸發通知的規則：什麼事件、通知誰、走哪個渠道，避免重要異動沒人知道。',
          statusSummary: '事件 · 收件人 · 渠道',
          primaryLabel: '設定規則',
          adminOnly: true,
        },
        {
          id: 'email-connection',
          label: '電郵連接',
          typeLabel: '通知與電郵',
          badge: '發信服務',
          description: '以 Resend 寄出所有系統電郵，設定寄件人與 API key，驗證失敗時通知不會送出。',
          statusSummary: 'Resend API key 與寄件人',
          primaryLabel: '設定發信',
          adminOnly: true,
        },
        {
          id: 'system-notifications',
          label: '系統通知',
          typeLabel: '通知與電郵',
          badge: '通知範本',
          description: '記錄已設定的系統電郵，並可預覽正式 HTML 範本，確認寄出的樣子。',
          statusSummary: '已寄出的通知與範本',
          primaryLabel: '查看通知',
          adminOnly: true,
        },
      ],
    },
  ],
  kpis: [
    { label: '維運項目', value: 5, unit: '項', foot: '本領域全部設定頁', icon: Clock3 },
    { label: '自動化排程', value: 1, unit: '項', foot: 'Cron Job 執行監控', icon: Activity },
    { label: '通知機制', value: 2, unit: '項', foot: '事件規則 · 通知範本', icon: Mail },
    { label: '外部串接', value: 2, unit: '項', foot: 'API 憑證 · 發信服務', icon: Plug },
  ],
};

const COMMERCE: SettingsDomain = {
  id: 'commerce',
  label: '商務與財務',
  description:
    '報價範本、合約條款、付款卡與系統下拉字典。對外文件長什麼樣、系統裡能選什麼，由這四頁決定。',
  icon: CreditCard,
  iconClass: 'bg-emerald-50 text-emerald-600',
  adminOnly: true,
  groups: [
    {
      id: 'quotation-terms',
      label: '報價設定與合約條款',
      shortLabel: '報價與條款',
      description: '報價單的類型、預設項目與附帶條款，兩頁涵蓋對外文件的主要格式。',
      dotClass: 'bg-emerald-500',
      pages: [
        {
          id: 'quotation-settings',
          label: '客戶報價設定',
          typeLabel: '報價與條款',
          badge: '報價範本',
          description: '管理報價類型、預設服務項目及付款安排，新增報價時自動帶入。',
          statusSummary: '報價類型與付款安排',
          primaryLabel: '管理報價',
          adminOnly: true,
        },
        {
          id: 'terms-conditions',
          label: '條款及細則管理',
          typeLabel: '報價與條款',
          badge: '條款範本',
          description: '管理各報價類型的條款範本，報價時可選擇或即時編輯，不必每次重寫。',
          statusSummary: '各類型 T&C 範本',
          primaryLabel: '管理條款',
          adminOnly: true,
        },
      ],
    },
    {
      id: 'finance-options',
      label: '付款卡與系統選項',
      shortLabel: '財務與選項',
      description: '付款卡主檔與全站下拉選項；日常改動最少，但改錯會影響所有表單。',
      dotClass: 'bg-slate-500',
      pages: [
        {
          id: 'credit-cards',
          label: '信用卡管理',
          typeLabel: '財務與選項',
          badge: '付款卡',
          description: '管理公司付款信用卡，供廣告扣款與採購登記對照。',
          statusSummary: '公司付款卡主檔',
          primaryLabel: '管理卡片',
          adminOnly: true,
        },
        {
          id: 'options',
          label: '選項設定',
          typeLabel: '財務與選項',
          badge: '下拉字典',
          description: '管理網站／系統建立表單的開發平台選項，是全站下拉選單的來源。',
          statusSummary: '全站下拉選項',
          primaryLabel: '編輯選項',
          adminOnly: true,
        },
      ],
    },
  ],
  kpis: [
    { label: '商務設定', value: 4, unit: '項', foot: '本領域全部設定頁', icon: CreditCard },
    { label: '報價與條款', value: 2, unit: '項', foot: '報價類型 · 條款範本', icon: FileText },
    { label: '財務工具', value: 1, unit: '項', foot: '公司付款卡', icon: BadgeCheck },
    { label: '系統選項', value: 1, unit: '項', foot: '全站下拉字典', icon: ListChecks },
  ],
};

const MONITORING: SettingsDomain = {
  id: 'monitoring',
  label: '系統監控與開發',
  description:
    '登入稽核、團隊反饋、AI Token 成本與 PRD 文件庫。系統本身的帳、紀錄與規格都集中在這六頁。',
  icon: Activity,
  iconClass: 'bg-rose-50 text-rose-600',
  adminOnly: true,
  groups: [
    {
      id: 'audit-feedback',
      label: '登入稽核與意見反饋',
      shortLabel: '安全與反饋',
      description: '登入稽核與團隊回報；出問題時的第一手線索都在這兩頁。',
      dotClass: 'bg-rose-500',
      pages: [
        {
          id: 'login-logs',
          label: '登入紀錄',
          typeLabel: '安全與反饋',
          badge: '登入稽核',
          description: '查看用戶登入歷史記錄，含 IP、時間與異常登入，可作為帳號問題的排查依據。',
          statusSummary: '登入 IP 與時間',
          primaryLabel: '查看紀錄',
          adminOnly: true,
        },
        {
          id: 'system-feedback',
          label: '意見反饋',
          typeLabel: '安全與反饋',
          badge: '意見反饋',
          description:
            '按工具查看星級、AI 滿意率與待處理反饋，並直接回覆提交的同事。',
          statusSummary: '星級 · 滿意率 · 待處理',
          primaryLabel: '處理反饋',
          adminOnly: true,
        },
      ],
    },
    {
      id: 'ai-cost',
      label: 'AI 用量與開發成本',
      shortLabel: 'AI 與成本',
      description: 'AI 調用與開發成本的帳，按功能、供應商與模型拆開看。',
      dotClass: 'bg-violet-500',
      pages: [
        {
          id: 'ai-usage',
          label: 'AI 用量統計',
          typeLabel: 'AI 與成本',
          badge: 'Token 統計',
          description:
            '按功能、供應商及模型查看調用次數、Token 用量與估算成本，判斷哪個工具在燒錢。',
          statusSummary: '調用次數 · Token · 成本',
          primaryLabel: '查看用量',
          adminOnly: true,
        },
        {
          id: 'development-cost',
          label: '開發成本',
          typeLabel: 'AI 與成本',
          badge: '工時成本',
          description: '按生效時薪計算已完成指令的記錄工時，作為研發投入的參考。',
          statusSummary: '生效時薪與已完成指令',
          primaryLabel: '查看成本',
          adminOnly: true,
        },
      ],
    },
    {
      id: 'prd-commands',
      label: 'PRD 規格與每日指令',
      shortLabel: 'PRD 與指令',
      description: '需求規格與每日指令紀錄，交付與回溯的依據。',
      dotClass: 'bg-blue-500',
      pages: [
        {
          id: 'prd',
          label: 'PRD 功能描述',
          typeLabel: 'PRD 與指令',
          badge: '需求文件',
          description: '查閱 MPS 各頁面的規格與開發需求，實作前先確認這裡的定義。',
          statusSummary: '各模組需求規格',
          primaryLabel: '開啟 PRD',
          adminOnly: true,
        },
        {
          id: 'daily-command-logs',
          label: '每日指令記錄',
          typeLabel: 'PRD 與指令',
          badge: '指令日誌',
          description: '按香港日期查看開發指令、耗時及工具用量，回溯當天做了什麼。',
          statusSummary: '日期 · 指令 · 耗時',
          primaryLabel: '查看日誌',
          adminOnly: true,
        },
      ],
    },
  ],
  kpis: [
    { label: '監控與研發', value: 6, unit: '項', foot: '本領域全部設定頁', icon: Activity },
    { label: '安全與反饋', value: 2, unit: '項', foot: '登入稽核 · 意見反饋', icon: ShieldCheck },
    { label: 'AI 與成本', value: 2, unit: '項', foot: 'Token 用量 · 開發工時', icon: Sparkles },
    { label: 'PRD 與指令', value: 2, unit: '項', foot: '需求規格 · 每日日誌', icon: BookOpen },
  ],
};

export const SETTINGS_DOMAINS: readonly SettingsDomain[] = [
  DATA_OPS,
  ORG_ACCESS,
  AUTOMATION,
  COMMERCE,
  MONITORING,
];

const DOMAIN_BY_ID = new Map(SETTINGS_DOMAINS.map((domain) => [domain.id, domain]));

export function isSettingsDomainId(value: string | undefined): value is SettingsDomainId {
  return Boolean(value) && DOMAIN_BY_ID.has(value as SettingsDomainId);
}

export function settingsDomainById(id: SettingsDomainId): SettingsDomain {
  return DOMAIN_BY_ID.get(id) ?? DATA_OPS;
}

export function settingsDomainPageCount(domain: SettingsDomain): number {
  return domain.groups.reduce((total, group) => total + group.pages.length, 0);
}

/** 全站設定頁總數（不含「設置總覽」本身）。 */
export const SETTINGS_PAGE_TOTAL = SETTINGS_DOMAINS.reduce(
  (total, domain) => total + settingsDomainPageCount(domain),
  0,
);

/** 含「設置總覽」本身的頁面總數（側欄與總覽頁的計數用這個）。 */
export const SETTINGS_TOTAL_WITH_HOME = SETTINGS_PAGE_TOTAL + 1;

export interface SettingsPageLocation {
  domain: SettingsDomain;
  group: SettingsDomainGroup;
  page: SettingsDomainPage;
}

const PAGE_LOCATION_BY_ID = new Map<string, SettingsPageLocation>(
  SETTINGS_DOMAINS.flatMap((domain) =>
    domain.groups.flatMap((group) =>
      group.pages.map((page) => [page.id, { domain, group, page }] as const),
    ),
  ),
);

export function settingsPageLocation(id: string | undefined): SettingsPageLocation | undefined {
  return id ? PAGE_LOCATION_BY_ID.get(id) : undefined;
}

/** 側欄「管理領域」清單：只列還有可見頁面的領域。 */
export function visibleSettingsDomains(canSeeAdmin: boolean): SettingsDomain[] {
  return SETTINGS_DOMAINS.filter((domain) => canSeeAdmin || !domain.adminOnly);
}

/** 目前這個身份在該領域看得到的卡片（依分段順序）。 */
export function visibleDomainGroups(
  domain: SettingsDomain,
  canSeeAdmin: boolean,
): SettingsDomainGroup[] {
  return domain.groups
    .map((group) => ({
      ...group,
      pages: group.pages.filter((page) => canSeeAdmin || !page.adminOnly),
    }))
    .filter((group) => group.pages.length > 0);
}
