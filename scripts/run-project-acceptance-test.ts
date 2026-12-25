import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_ACCEPTANCE_STATEMENT,
  acceptancePdfFileName,
  acceptanceTotals,
  buildAcceptanceFromProject,
  buildAcceptanceFromWebQuote,
  canOpenAcceptanceEntry,
  mergeResyncedAcceptance,
  normalizeAcceptanceForm,
  suggestAcceptanceNo,
} from '../src/lib/projectAcceptance.ts';
import {
  buildPublicQuoteDto,
  buildQuoteEsignEmail,
  findActiveArchiveDoc,
  isSystemDevProjectType,
  publicDtoHasInternalFields,
  stampedQuoteFileName,
  syncLineFromStoredQuote,
  syncQuoteBudget,
} from '../src/lib/quoteEsign.ts';
import {
  buildInboxRows,
  inboxRowFromAcceptance,
  quoteInboxGroup,
} from '../src/lib/quoteInbox.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const webQuote = {
  id: 'quote-1',
  no: 'QUO2612-001',
  quote_date: '2026-12-01',
  form: {
    title: '官方網站開發項目',
    client: '客戶甲有限公司',
    contact: '陳大文',
    pm: 'Page',
    brief: '全新企業官網，含 CMS 與多語系。',
    discountType: 'percent',
    discountValue: 10,
    monthly: 1800,
    payFinal: '驗收後 14 日內支付尾款',
    delivery: '技術交付與維護條款第一行\n第二行',
    type: 'framer',
    no: 'QUO2612-001',
    date: '2026-12-01',
    total: 3000,
    freeMonths: 0,
    years: 3,
    monthlyDesc: '',
    planIntro: '',
    devDesc: '',
    payDeposit: '',
    payMonthly: '',
    terms: '',
    appendix_image_ids: [],
    doc_type: 'quotation',
  },
  items: [
    {
      title: '首頁與品牌視覺',
      bullets: '響應式首頁\n品牌動效',
      price: 1000,
      cost: 400,
      internal_note: '內部 3 日',
      spec_note: 'Framer',
    },
    { title: '內容管理系統', bullets: '文章、案例、多語系', price: 2000 },
  ],
};

console.log('驗收單編號建議');
check('空清單從 001 開始，依 YYMM 前綴', () => {
  assert.equal(suggestAcceptanceNo([], '2026-12-25'), 'ACC-2612-001');
  assert.equal(suggestAcceptanceNo([], '2027-01-03'), 'ACC-2701-001');
});
check('同期取最大序號 +1，忽略其他月份與無效編號', () => {
  assert.equal(
    suggestAcceptanceNo(['ACC-2612-001', 'ACC-2612-007', 'ACC-2611-099', 'OTHER'], '2026-12-25'),
    'ACC-2612-008',
  );
});

console.log('主要報價 → 驗收單同步');
const synced = buildAcceptanceFromWebQuote(webQuote, {
  acceptanceNo: 'ACC-2612-001',
  deliveryDate: '2026-12-20',
  warrantyStartDate: '2026-12-21',
});

check('基本資料與來源報價單號同步', () => {
  assert.equal(synced.no, 'ACC-2612-001');
  assert.equal(synced.title, '官方網站開發項目');
  assert.equal(synced.client, '客戶甲有限公司');
  assert.equal(synced.contact, '陳大文');
  assert.equal(synced.pm, 'Page');
  assert.equal(synced.sourceQuoteNo, 'QUO2612-001');
  assert.equal(synced.brief, '全新企業官網，含 CMS 與多語系。');
  assert.equal(synced.deliveryDate, '2026-12-20');
  assert.equal(synced.warrantyStartDate, '2026-12-21');
  assert.equal(synced.delivery, '技術交付與維護條款第一行\n第二行');
  assert.equal(synced.acceptanceStatement, DEFAULT_ACCEPTANCE_STATEMENT);
  assert.equal(synced.showAmount, false);
  assert.equal(synced.monthly, 1800);
  assert.equal(synced.payFinal, '驗收後 14 日內支付尾款');
});
check('items[] 同步並預設為已驗收，不帶成本與內部備註', () => {
  assert.equal(synced.items.length, 2);
  assert.deepEqual(
    synced.items.map((item) => item.title),
    ['首頁與品牌視覺', '內容管理系統'],
  );
  assert.equal(synced.items[0].bullets, '響應式首頁\n品牌動效');
  assert.equal(synced.items[0].spec_note, 'Framer');
  assert.equal(synced.items[0].price, 1000);
  assert.equal(synced.items[0].accepted, true);
  assert.equal('cost' in synced.items[0], false);
  assert.equal('internal_note' in synced.items[0], false);
});
check('折扣後合約總額正確', () => {
  assert.equal(acceptanceTotals(synced).subtotal, 3000);
  assert.equal(acceptanceTotals(synced).discount, 300);
  assert.equal(acceptanceTotals(synced).total, 2700);
  assert.equal(synced.total, 2700);
});

console.log('無線上報價單 → Pitching fallback');
const fromProject = buildAcceptanceFromProject(
  {
    pitchingCode: 'BWT-B26-004',
    customerName: '客戶乙',
    contactName: '李小明',
    phone: '91234567',
    email: 'lee@example.com',
    pmName: 'Ken',
    title: '會員系統',
    description: '會員註冊、登入與積分',
    eventDate: '2026-12-18',
    items: [
      { name: '會員註冊', description: '電郵驗證', quantity: 2, unit_price: 500 },
      { name: '積分系統', quantity: 1, unit_price: 1200 },
    ],
  },
  { acceptanceNo: 'ACC-2612-002' },
);

check('沒有 web_quotes 時由 Pitching 與客戶主檔帶入', () => {
  assert.equal(fromProject.no, 'ACC-2612-002');
  assert.equal(fromProject.client, '客戶乙');
  assert.equal(fromProject.title, '會員系統');
  assert.equal(fromProject.pm, 'Ken');
  assert.equal(fromProject.sourceQuoteNo, '');
  assert.match(fromProject.contact, /李小明/);
  assert.match(fromProject.contact, /91234567/);
  assert.match(fromProject.contact, /lee@example\.com/);
  assert.equal(fromProject.deliveryDate, '2026-12-18');
  assert.equal(fromProject.showAmount, false);
});
check('提案項目 quantity × unit_price 折算並計入總額', () => {
  assert.deepEqual(fromProject.items.map((item) => item.price), [1000, 1200]);
  assert.equal(fromProject.items[0].title, '會員註冊');
  assert.equal(fromProject.items[0].bullets, '電郵驗證');
  assert.equal(fromProject.total, 2200);
});

console.log('正規化 guard 與重新同步合併');
check('壞形狀 payload 回安全值、丟棄未知與成本欄位', () => {
  const normalized = normalizeAcceptanceForm({
    no: 123,
    title: '標題',
    showAmount: 'yes',
    items: [
      { title: 'A', price: '100', cost: 999, internal_note: 'x', accepted: false },
      { title: '', bullets: '' },
      'not-an-object',
    ],
    cost: 500,
  });
  assert.equal(normalized.no, '123');
  assert.equal(normalized.showAmount, false);
  assert.equal(normalized.items.length, 1);
  assert.equal(normalized.items[0].price, 100);
  assert.equal(normalized.items[0].accepted, false);
  assert.equal('cost' in normalized.items[0], false);
  assert.equal('internal_note' in normalized.items[0], false);
  assert.equal('cost' in normalized, false);
});
check('重新同步保留編號、日期、金額開關、印章與已編修聲明', () => {
  const current = {
    ...synced,
    no: 'ACC-2612-009',
    deliveryDate: '2026-12-22',
    warrantyStartDate: '2026-12-23',
    showAmount: true,
    stamp: true,
    acceptanceStatement: '自訂驗收聲明',
  };
  const merged = mergeResyncedAcceptance(
    current,
    buildAcceptanceFromWebQuote(
      { ...webQuote, form: { ...webQuote.form, title: '更新後標題', client: '新客戶' }, items: [{ title: '只保留一項', price: 500 }] },
      { acceptanceNo: 'ACC-0000-999' },
    ),
  );
  assert.equal(merged.no, 'ACC-2612-009');
  assert.equal(merged.deliveryDate, '2026-12-22');
  assert.equal(merged.warrantyStartDate, '2026-12-23');
  assert.equal(merged.showAmount, true);
  assert.equal(merged.stamp, true);
  assert.equal(merged.acceptanceStatement, '自訂驗收聲明');
  assert.equal(merged.title, '更新後標題');
  assert.equal(merged.client, '新客戶');
  assert.deepEqual(merged.items.map((item) => item.title), ['只保留一項']);
});

console.log('入口可見性');
check('僅開發項目 system-dev 的 confirmed / closed 可見', () => {
  assert.equal(canOpenAcceptanceEntry('system-dev', { status: 'confirmed' }), true);
  assert.equal(canOpenAcceptanceEntry('system-dev', { status: 'closed' }), true);
  assert.equal(canOpenAcceptanceEntry('system-dev', { status: 'initial' }), false);
  assert.equal(canOpenAcceptanceEntry('system-dev', { status: 'following_up' }), false);
  assert.equal(canOpenAcceptanceEntry('quotation', { status: 'confirmed' }), false);
  assert.equal(canOpenAcceptanceEntry('quotation', { status: 'closed' }), false);
});
check('驗收單檔名規則', () => {
  assert.equal(acceptancePdfFileName('客戶甲', '官網/改版', false), 'BWTAcceptance-客戶甲-官網-改版.pdf');
  assert.equal(stampedQuoteFileName('acceptance', '客戶甲', '官網'), 'BWTAcceptance-客戶甲-官網 (stamped).pdf');
});

console.log('公開 DTO 白名單');
const rejectionKeys = ['price', 'total', 'discount_value', 'discount_type', 'monthly', 'pay_final', 'cost', 'internal_note'];
function collectKeys(node: unknown, keys: string[] = []): string[] {
  if (!node || typeof node !== 'object') return keys;
  if (Array.isArray(node)) {
    node.forEach((child) => collectKeys(child, keys));
    return keys;
  }
  for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
    keys.push(key);
    collectKeys(child, keys);
  }
  return keys;
}
const publicPayload = { ...synced, total: 2700, monthly: 1800, payFinal: '尾款說明', items: synced.items.map((item) => ({ ...item, cost: 400, internal_note: 'x' })) };

check('showAmount = false 時 DTO 不含任何價格、總額、折扣、月費與尾款欄位', () => {
  const dto = buildPublicQuoteDto({
    kind: 'acceptance',
    status: 'sent',
    version: 1,
    quoteNo: 'ACC-2612-001',
    expiresAt: '2027-01-08T00:00:00.000Z',
    currency: 'HKD',
    invoiceNo: null,
    receiptNo: null,
    payload: { ...publicPayload, showAmount: false },
  });
  assert.equal(dto.kind, 'acceptance');
  assert.ok(dto.acceptance);
  assert.equal(dto.acceptance?.show_amount, false);
  assert.equal(dto.quote_no, 'ACC-2612-001');
  assert.equal(dto.title, '官方網站開發項目');
  assert.equal(dto.customer_name, '客戶甲有限公司');
  assert.equal(dto.quote_date, '2026-12-20');
  const keys = collectKeys(dto.acceptance);
  for (const blocked of rejectionKeys) {
    assert.equal(keys.includes(blocked), false, `不應外洩 ${blocked}`);
  }
  assert.equal(publicDtoHasInternalFields(dto), false);
  assert.deepEqual(dto.acceptance?.items.map((item) => item.title), ['首頁與品牌視覺', '內容管理系統']);
  assert.equal(dto.acceptance?.items[0].accepted, true);
  assert.equal(dto.acceptance?.items[0].spec_note, 'Framer');
});

check('showAmount = true 時白名單帶金額，仍不帶成本與內部欄位', () => {
  const dto = buildPublicQuoteDto({
    kind: 'acceptance',
    status: 'sent',
    version: 1,
    quoteNo: 'ACC-2612-001',
    expiresAt: null,
    currency: 'HKD',
    invoiceNo: null,
    receiptNo: null,
    payload: { ...publicPayload, showAmount: true },
  });
  assert.equal(dto.acceptance?.show_amount, true);
  assert.equal(dto.acceptance?.total, 2700);
  assert.equal(dto.acceptance?.monthly, 1800);
  assert.equal(dto.acceptance?.pay_final, '尾款說明');
  assert.equal(dto.acceptance?.discount_value, 10);
  assert.equal(dto.acceptance?.items[0].price, 1000);
  const keys = collectKeys(dto.acceptance);
  assert.equal(keys.includes('cost'), false);
  assert.equal(keys.includes('internal_note'), false);
  assert.equal(keys.includes('total'), true);
  assert.equal(publicDtoHasInternalFields(dto), false);
});

console.log('財務隔離');
check('驗收單不計入 Pitching 財務彙總（即使 completed）', () => {
  const acceptanceLine = syncLineFromStoredQuote({
    id: 'acc-1',
    kind: 'acceptance',
    status: 'completed',
    version: 1,
    payload: publicPayload,
  });
  assert.equal(acceptanceLine.kind, 'acceptance');
  assert.equal(acceptanceLine.oneOff, 0);
  assert.equal(acceptanceLine.monthly, 0);
  assert.deepEqual(acceptanceLine.items, []);

  const eventLine = syncLineFromStoredQuote({
    id: 'event-1',
    kind: 'event',
    status: 'completed',
    version: 1,
    currency: 'HKD',
    quote_no: 'QUO-1',
    payload: { items: [{ name: '服務', price: 1000 }] },
  });
  const mixed = syncQuoteBudget({
    currentIncome: null,
    expenses: [],
    quotes: [acceptanceLine, eventLine],
  });
  assert.equal(mixed.quoteIncomeHkd, 1000);
  assert.equal(mixed.estimatedIncome, 1000);
  const onlyAcceptance = syncQuoteBudget({
    currentIncome: 0,
    expenses: [],
    quotes: [acceptanceLine],
  });
  assert.equal(onlyAcceptance.quoteIncomeHkd, 0);
  assert.equal(onlyAcceptance.estimatedIncome, 0);
});

console.log('簽署台聚合');
check('驗收單進入簽署台列表，completed 不再進「待轉發票」', () => {
  const rows = buildInboxRows({
    events: [],
    webs: [],
    acceptances: [
      {
        id: 'acc-1',
        acceptance_no: 'ACC-2612-001',
        client: '客戶甲有限公司',
        title: '官方網站開發項目',
        delivery_date: '2026-12-20',
        show_amount: true,
        payload: { total: 2700, monthly: 1800, deliveryDate: '2026-12-20' },
        status: 'completed',
        version: 1,
        project_id: 'proj-1',
        updated_at: '2026-12-25T02:00:00.000Z',
      },
    ],
    shares: [
      {
        quote_kind: 'acceptance',
        quote_id: 'acc-1',
        token: 'a'.repeat(32),
        expires_at: '2027-01-08T00:00:00.000Z',
        view_count: 2,
      },
    ],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'acceptance');
  assert.equal(rows[0].quoteNo, 'ACC-2612-001');
  assert.equal(rows[0].amount, 2700);
  assert.equal(rows[0].customerName, '客戶甲有限公司');
  assert.equal(rows[0].share?.token, 'a'.repeat(32));
  assert.equal(quoteInboxGroup(rows[0]), null);
  const signed = inboxRowFromAcceptance({ id: 'acc-2', status: 'customer_signed', version: 1 });
  assert.equal(quoteInboxGroup(signed), 'stamp');
  assert.equal(quoteInboxGroup({ status: 'completed', invoiceNo: null, receiptNo: null, share: null, kind: 'web' }), 'to_invoice');
});

console.log('後端 Edge Function 與 migration 契約');
const edge = read('supabase/functions/quote-public/index.ts');
const migration = read('supabase/migrations/20261225100000_project_acceptances.sql');
const hardeningMigration = read('supabase/migrations/20261225110000_project_acceptances_hardening.sql');

check('migration 建立獨立表、鎖定 trigger、RLS 並擴充 quote_kind 與文件類型', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.project_acceptances/);
  assert.match(migration, /acceptance_no text NOT NULL/);
  assert.match(migration, /source_quote_id uuid REFERENCES public\.web_quotes \(id\) ON DELETE SET NULL/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS project_acceptances_no_version_key/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS project_acceptances_project_id_idx/);
  assert.match(migration, /EXECUTE FUNCTION public\.quote_lock_issued_row\(\)/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /'acceptance'/);
  assert.match(migration, /b7a4e2c1-9d3f-4a6b-8c5e-1f2d3a4b5c6d/);
  assert.match(migration, /'驗收單'/);
});
check('edge 支援 project_acceptances、跳過財務與發票，並以驗收單類型歸檔', () => {
  assert.match(edge, /if \(kind === "acceptance"\) return "project_acceptances"/);
  assert.match(edge, /if \(kind === "acceptance"\) \{[\s\S]*?if \(row\.status !== "confirmed" && row\.status !== "closed"\) \{/);
  assert.match(edge, /doc_type: kind === "acceptance" \? ACCEPTANCE_DOC_TYPE_ID : SIGNED_DOC_TYPE/);
  assert.match(edge, /expiry_date: kind === "acceptance" \? null :/);
  assert.match(edge, /驗收單不支援開立發票或收據/);
  assert.match(edge, /驗收單不改 Pitching 階段、不改專案狀態、不觸發財務同步。/);
});
check('改版與作廢不觸發 Pitching 財務同步，補章後仍歸檔 PDF', () => {
  assert.match(edge, /if \(kind !== "acceptance" && countsTowardQuoteRevenue\(status\) && quote\.project_id\)/);
  assert.match(edge, /if \(kind !== "acceptance" && countsTowardQuoteRevenue\(normalizeQuoteStatus\(quote\.status\)\)\)/);
  assert.match(edge, /if \(kind !== "acceptance"\) \{\s*await syncPitchingStage\(admin, quote\.project_id, "completed"\);\s*await syncLinkedProject/);
  assert.match(edge, /await archivePdf\(admin, quote, kind, path, actor\.userId \|\| ""\)/);
});
check('前端生命週期對驗收單隱藏轉發票／轉收據且不自動開發票', () => {
  const panel = read('src/components/tools-center/quote-shared/QuoteLifecyclePanel.tsx');
  assert.match(panel, /const isAcceptance = kind === 'acceptance'/);
  assert.match(panel, /kind !== 'acceptance' && fresh\.quote\.invoice_trigger === 'on_completed'/);
  assert.equal((panel.match(/kind !== 'acceptance' && invoiceUnlocked\(status/g) || []).length >= 2, true);
});
check('PitchingModule 入口限 system-dev Project，Pitching 與市場項目不顯示', () => {
  const pitching = read('src/components/quotation/PitchingModule.tsx');
  assert.match(pitching, /const canUseAcceptance = canOpenAcceptanceEntry\(moduleId, \{ status: draft\.status \}\)/);
  assert.match(pitching, /\{canUseAcceptance && \(\s*<button[\s\S]*?開驗收單/);
  assert.match(pitching, /<ProjectAcceptanceSummaryCard/);
 assert.match(pitching, /<AcceptanceDraftDrawer/);
});

console.log('回歸缺陷修補契約');
check('歸檔失敗會回報並記錄，補章重試可補做歸檔', () => {
  assert.match(edge, /Promise<\{ archived: boolean; error\?: string \}>/);
  assert.match(edge, /error: `storage_upload_failed:/);
  assert.match(edge, /error: `doc_insert_failed:/);
  assert.match(edge, /archive_failed/);
  assert.match(edge, /skipIfActive: true/);
  assert.match(edge, /if \(!archived\.archived\) \{[\s\S]*?請重試補章/);
});
check('驗收單禁止改綁專案，且發送前檢查專案狀態', () => {
  assert.match(edge, /if \(kind === "acceptance"\) fail\(409, "invalid_state", "驗收單不可更改關聯專案"\)/);
  assert.match(edge, /驗收單只適用於已確認或已結案的開發項目/);
  const panel = read('src/components/tools-center/quote-shared/QuoteLifecyclePanel.tsx');
  assert.equal((panel.match(/\{!isAcceptance && \(/g) || []).length >= 2, true);
});
check('重新同步會更新 source_quote_id', () => {
  const hook = read('src/hooks/useProjectAcceptances.ts');
  const builder = read('src/components/tools-center/quote-acceptance/AcceptanceBuilder.tsx');
  const drawer = read('src/components/tools-center/quote-acceptance/AcceptanceDraftDrawer.tsx');
  assert.match(hook, /if \(options && 'sourceQuoteId' in options\) patch\.source_quote_id = options\.sourceQuoteId \?\? null/);
  assert.match(builder, /setSourceQuoteId\(source\.sourceQuoteId\)/);
  assert.match(builder, /onSave\(acceptance, payload, sourceQuoteId\)/);
  assert.match(drawer, /sourceQuoteId === undefined \? undefined : \{ sourceQuoteId \}/);
});
check('重新同步先確認；手動存檔同名文件原地更新；通知信與錯誤文案用驗收單字眼', () => {
  const builder = read('src/components/tools-center/quote-acceptance/AcceptanceBuilder.tsx');
  assert.match(builder, /const \[confirmResync, setConfirmResync\] = useState\(false\)/);
  assert.match(builder, /onClick=\{\(\) => setConfirmResync\(true\)\}/);
  assert.match(builder, /<QuoteConfirmDialog[\s\S]*?title="重新從報價單同步？"/);
  assert.match(builder, /docs\.rows\.find\(/);
  assert.match(builder, /docs\.updateDoc\(existing\.id,/);
  const mail = buildQuoteEsignEmail({
    event: 'customer_signed',
    quoteNo: 'ACC-2612-001',
    title: '官網',
    customerName: '客戶甲',
    linkUrl: 'https://example.test/quote/view/x',
    kind: 'acceptance',
  });
  assert.match(mail.subject, /驗收單/);
  assert.equal(mail.subject.includes('報價單'), false);
  assert.match(mail.html, /驗收單簽署流程/);
  const publicPage = read('src/components/tools-center/quote-public/QuotePublicPage.tsx');
  assert.match(publicPage, /link_expired: '文件已過期，請聯繫專員更新'/);
  assert.match(publicPage, /link_void: '此文件已作廢，請聯繫專員'/);
});
check('歸檔重試以版本時間判斷、supersede 失敗會回報、簽署台不靜默吞錯、發送檢查 system-dev', () => {
  assert.match(edge, /options: \{ skipIfActive\?: boolean; sinceIso\?: string \| null \}/);
  assert.match(edge, /select\("id, file_name, created_at, storage_path"\)/);
  assert.match(edge, /findActiveArchiveDoc\(relevantDocs, fileName, options\.sinceIso\)/);
  assert.match(edge, /supersede_failed:/);
  assert.match(edge, /sinceIso: completedAt/);
  assert.match(edge, /counter_sign_retry/);
  assert.match(edge, /驗收單只適用於開發項目（system-dev）/);
  assert.match(edge, /from\("quotation_project_types"\)/);
  assert.match(edge, /isSystemDevProjectType\(typeRow as/);
  const inbox = read('src/hooks/useQuoteInbox.ts');
  assert.match(inbox, /const acceptanceError =/);
  assert.match(inbox, /setError\(acceptanceError\)/);
  const builder = read('src/components/tools-center/quote-acceptance/AcceptanceBuilder.tsx');
  assert.match(builder, /if \(docs\.error\) \{/);
  // 同一專案不同驗收單以 storage_path 的 acceptance_no 目錄區分，避免檔名相同互相 supersede。
  assert.match(edge, /const acceptanceMarker = kind === "acceptance" \? `\/acceptance-esign\/\$\{acceptanceFolder\}\/` : ""/);
  assert.match(edge, /existingDocs\.filter\(\(doc\) => \(doc\.storage_path \|\| ""\)\.includes\(acceptanceMarker\)\)/);
  assert.match(edge, /\$\{projectId\}\/\$\{storageFolder\}\/\$\{acceptanceFolder\}\/\$\{crypto\.randomUUID\(\)\}\/\$\{fileName\}/);
  // 補章失敗時還原 overlay，不顯示未成功的公司章。
  const panel = read('src/components/tools-center/quote-shared/QuoteLifecyclePanel.tsx');
  assert.match(panel, /補章或歸檔失敗：還原成客戶已簽、未蓋公司章的預覽/);
  assert.match(panel, /companyStamped: false/);
});
check('版本化歸檔判斷與 system-dev 類型判斷的行為', () => {
  const fileName = 'BWTAcceptance-客戶-官網 (stamped).pdf';
  const v1Doc = { id: 'doc-v1', file_name: fileName, created_at: '2026-12-25T10:00:00.000Z' };
  const v2Doc = { id: 'doc-v2', file_name: fileName, created_at: '2026-12-25T11:00:00.000Z' };
  const v2CompletedAt = '2026-12-25T10:30:00.000Z';
  // v2 重試時只有 v1 的 active 文件：不可當成 v2 已歸檔。
  assert.equal(findActiveArchiveDoc([v1Doc], fileName, v2CompletedAt), null);
  // v2 已歸檔後重試：命中 v2 文件。
  assert.equal(findActiveArchiveDoc([v1Doc, v2Doc], fileName, v2CompletedAt)?.id, 'doc-v2');
  // 沒有版本時間時退回檔名比對。
  assert.equal(findActiveArchiveDoc([v1Doc], fileName, null)?.id, 'doc-v1');
  assert.equal(findActiveArchiveDoc([v1Doc], 'other.pdf', v2CompletedAt), null);
  assert.equal(isSystemDevProjectType({ section: 'system-dev', code: 'custom' }), true);
  assert.equal(isSystemDevProjectType({ section: 'quotation', code: 'bwt_web' }), true);
  assert.equal(isSystemDevProjectType({ section: 'quotation', code: 'bwl_event' }), false);
  assert.equal(isSystemDevProjectType(null), false);
});
check('資料完整性加固：已簽發驗收單禁止改身份欄位，RLS 只允許 authenticated 操作 draft', () => {
  assert.match(hardeningMigration, /CREATE OR REPLACE FUNCTION public\.project_acceptances_guard_issued\(\)/);
  assert.match(hardeningMigration, /NEW\.project_id IS DISTINCT FROM OLD\.project_id/);
  assert.match(hardeningMigration, /NEW\.acceptance_no IS DISTINCT FROM OLD\.acceptance_no/);
  assert.match(hardeningMigration, /NEW\.show_amount IS DISTINCT FROM OLD\.show_amount/);
  assert.match(hardeningMigration, /EXECUTE FUNCTION public\.project_acceptances_guard_issued\(\)/);
  assert.match(hardeningMigration, /WITH CHECK \(status = 'draft' AND version = 1 AND supersedes_id IS NULL\)/);
  assert.match(hardeningMigration, /USING \(status = 'draft'\)\s*WITH CHECK \(status = 'draft'\)/);
  assert.match(hardeningMigration, /FOR DELETE TO authenticated\s+USING \(status = 'draft'\)/);
  // Edge 的狀態流轉只改 status / declined_reason / updated_at，不會被新 trigger 擋住。
  assert.match(edge, /patchQuote\(admin, kind, quote\.id, \{ status: "sent" \}\)/);
  assert.match(edge, /patchQuote\(admin, kind, quote\.id, \{ status: "completed" \}\)/);
});

console.log(`\n全部 ${passed} 項通過`);
