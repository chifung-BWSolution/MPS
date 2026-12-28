import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACCEPTANCE_PLATFORM_BY_TYPE,
  DEFAULT_ACCEPTANCE_PROVIDER,
  LEGACY_ACCEPTANCE_STATEMENT,
  acceptanceBillingStartDate,
  acceptanceFinalAmount,
  acceptanceFreeEndDate,
  acceptanceFreeValue,
  acceptancePdfFileName,
  acceptancePlatformForType,
  acceptanceTotals,
  acceptanceWarrantyEndDate,
  addMonths,
  addMonthsMinusOneDay,
  buildAcceptanceFromProject,
  buildAcceptanceFromWebQuote,
  buildAcceptanceIntroText,
  buildAcceptanceMaintenanceSections,
  buildAcceptanceStatement,
  buildFinalPaymentText,
  buildFinalTestDeliveryItem,
  buildMonthlyPlanBullets,
  buildMonthlyPlanTitle,
  canOpenAcceptanceEntry,
  composeAcceptanceClient,
  emptyAcceptanceForm,
  formatAcceptanceAmount,
  formatDateZh,
  mergeResyncedAcceptance,
  normalizeAcceptanceForm,
  normalizeAcceptanceRow,
  resolveAcceptanceStatement,
  shouldShowAcceptanceFinalPayment,
  splitClientCompanyAndContact,
  suggestAcceptanceNo,
  validateAcceptanceForIssue,
  withRecalculatedTotal,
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
import { acceptanceFromPublic } from '../src/lib/quotePublicView.ts';
import {
  ACCEPTANCE_UPLOAD_MAX_IMAGES,
  A4_MM,
  acceptanceUploadFileKind,
  calculateA4ImageRect,
  calculateScaledImageSize,
  mergedAcceptancePdfName,
  needsImagePdfMerge,
  validateAcceptanceUploadFiles,
} from '../src/lib/acceptanceUploadPdf.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const richQuote = {
  id: 'quote-1',
  no: 'QUO2611',
  quote_date: '2026-12-01',
  form: {
    title: '進銷存系統開發（ERP 系統）書面報價單',
    client: '富興行 - Bobo Lui',
    contact: '6605 6805',
    pm: 'Page',
    brief: '進銷存系統開發，含採購、庫存、銷售與報表。',
    discountType: 'percent',
    discountValue: 0,
    monthly: 1880,
    freeMonths: 6,
    years: 3,
    monthlyDesc: '雲端托管、數據每日備份、系統更新、4 小時內回應。',
    payMonthly: '每年預繳',
    payFinal: '舊報價尾款條款（驗收單不沿用）',
    delivery: '舊交付條款第一行\n第二行',
    type: 'erp',
    no: 'QUO2611',
    date: '2026-12-01',
    total: 38800,
    planIntro: '',
    devDesc: '',
    payDeposit: '',
    terms: '',
    appendix_image_ids: [],
    doc_type: 'quotation',
  },
  items: [
    {
      title: '首頁與品牌視覺',
      bullets: '響應式首頁\n品牌動效',
      price: 10000,
      cost: 4000,
      internal_note: '內部 3 日',
      spec_note: 'RWD',
    },
    { title: '內容管理系統', bullets: '文章、案例、多語系', price: 28800 },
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

console.log('v2.0 日期推算引擎');
check('2027-01-01 + 1 個月：結束日 2027-01-31、次期起算 2027-02-01', () => {
  assert.equal(addMonths('2027-01-01', 1), '2027-02-01');
  assert.equal(addMonthsMinusOneDay('2027-01-01', 1), '2027-01-31');
  assert.equal(formatDateZh('2027-01-31'), '2027年1月31日');
});
check('2027-01-01 + 6 個月：結束日 2027-06-30、次期起算 2027-07-01', () => {
  assert.equal(addMonths('2027-01-01', 6), '2027-07-01');
  assert.equal(addMonthsMinusOneDay('2027-01-01', 6), '2027-06-30');
  assert.equal(formatDateZh('2027-06-30'), '2027年6月30日');
});
check('月末 clamp：平年與閏年 1/31 + 1 個月', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonthsMinusOneDay('2027-01-31', 1), '2027-02-27');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonthsMinusOneDay('2028-01-31', 1), '2028-02-28');
});
check('跨年與閏年：2027-08-31 + 6 個月', () => {
  assert.equal(addMonths('2027-08-31', 6), '2028-02-29');
  assert.equal(addMonthsMinusOneDay('2027-08-31', 6), '2028-02-28');
  assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
});
check('中文日期不補前導零；無效輸入回空字串', () => {
  assert.equal(formatDateZh('2027-01-01'), '2027年1月1日');
  assert.equal(formatDateZh('2027-12-05'), '2027年12月5日');
  assert.equal(formatDateZh('2027-02-30'), '');
  assert.equal(formatDateZh('not-a-date'), '');
  assert.equal(addMonths('2027-02-30', 1), '');
  assert.equal(addMonthsMinusOneDay('', 1), '');
});

console.log('平台映射表（web_quotes.form.type）');
check('六種系統類型的平台說明與預設保用月數', () => {
  assert.deepEqual(Object.keys(ACCEPTANCE_PLATFORM_BY_TYPE).sort(), ['booking', 'custom', 'erp', 'framer', 'pos', 'shopify']);
  assert.equal(acceptancePlatformForType('erp').platformDesc, '雲端網頁系統，支援電腦及手機瀏覽器');
  assert.equal(acceptancePlatformForType('erp').warrantyMonths, 1);
  assert.equal(acceptancePlatformForType('pos').platformDesc, '雲端 SaaS 系統，支援電腦、平板及手機瀏覽器');
  assert.equal(acceptancePlatformForType('custom').platformDesc, '雲端網頁系統，電腦及手機瀏覽器可用');
  assert.equal(acceptancePlatformForType('framer').platformDesc, '基於 Framer 之響應式網頁，優化桌面及手機瀏覽體驗');
  assert.equal(acceptancePlatformForType('framer').warrantyMonths, 3);
  assert.equal(acceptancePlatformForType('shopify').warrantyMonths, 3);
  assert.equal(acceptancePlatformForType('booking').platformDesc, '響應式線上預約系統，支援桌面及手機裝置');
  assert.equal(acceptancePlatformForType('booking').warrantyMonths, 12);
  assert.equal(acceptancePlatformForType('unknown').warrantyMonths, 1);
});

console.log('客戶公司名、聯絡人與聯絡方式拆分');
check('主檔優先：純公司名、聯絡人、電話', () => {
  const split = splitClientCompanyAndContact({
    clientRecord: { company_name_zh: '富興行', company_name_en: 'Fu Hing', contact_person: 'Bobo Lui', phone: '6605 6805', email: 'bobo@example.com' },
    formClient: '舊客戶名稱 - 舊聯絡人',
    formContact: '0000 0000',
  });
  assert.equal(split.clientCompany, '富興行');
  assert.equal(split.contactPerson, 'Bobo Lui');
  assert.equal(split.contact, '6605 6805');
  assert.equal(split.client, '富興行 - Bobo Lui');
});
check('主檔沒有電話時改用電郵；公司名可用英文名', () => {
  const split = splitClientCompanyAndContact({
    clientRecord: { company_name_zh: '', company_name_en: 'Fu Hing Co', contact_person: 'Bob', phone: '', email: 'bob@example.com' },
  });
  assert.equal(split.clientCompany, 'Fu Hing Co');
  assert.equal(split.contactPerson, 'Bob');
  assert.equal(split.contact, 'bob@example.com');
});
check('無主檔退回 form.client 與 form.contact：支援 - / · 分隔與電話抽取', () => {
  const withDash = splitClientCompanyAndContact({ formClient: '富興行 - Bobo Lui', formContact: '+852 6605 6805' });
  assert.equal(withDash.clientCompany, '富興行');
  assert.equal(withDash.contactPerson, 'Bobo Lui');
  assert.equal(withDash.contact, '+852 6605 6805');
  const withSlash = splitClientCompanyAndContact({ formClient: '客戶甲 / 陳大文', formContact: 'bobo@example.com' });
  assert.equal(withSlash.clientCompany, '客戶甲');
  assert.equal(withSlash.contactPerson, '陳大文');
  assert.equal(withSlash.contact, 'bobo@example.com');
  const withDot = splitClientCompanyAndContact({ formClient: '客戶乙 · 王小明', formContact: '王小明 9123 4567' });
  assert.equal(withDot.clientCompany, '客戶乙');
  assert.equal(withDot.contactPerson, '王小明');
  assert.equal(withDot.contact, '9123 4567');
});
check('簽署抬頭只用純公司名，不重複聯絡人', () => {
  const split = splitClientCompanyAndContact({ formClient: '富興行 - Bobo Lui', formContact: '6605 6805' });
  assert.equal(`For and on behalf of ${split.clientCompany}`, 'For and on behalf of 富興行');
  assert.equal(split.client.includes('Bobo Lui'), true);
  assert.equal(composeAcceptanceClient('富興行', 'Bobo Lui'), '富興行 - Bobo Lui');
  assert.equal(composeAcceptanceClient('富興行', ''), '富興行');
});

console.log('主要報價 → 驗收單 v2.0 完整同步');
const synced = buildAcceptanceFromWebQuote(richQuote, {
  acceptanceNo: 'ACC-2611-001',
  deliveryDate: '2027-01-01',
});
check('完整同步 freeMonths / years / monthlyDesc / payMonthly / type / platformDesc / warrantyMonths', () => {
  assert.equal(synced.no, 'ACC-2611-001');
  assert.equal(synced.providerName, DEFAULT_ACCEPTANCE_PROVIDER);
  assert.equal(synced.title, '進銷存系統開發（ERP 系統）');
  assert.equal(synced.clientCompany, '富興行');
  assert.equal(synced.contactPerson, 'Bobo Lui');
  assert.equal(synced.client, '富興行 - Bobo Lui');
  assert.equal(synced.contact, '6605 6805');
  assert.equal(synced.pm, 'Page');
  assert.equal(synced.sourceQuoteNo, 'QUO2611');
  assert.equal(synced.projectType, 'erp');
  assert.equal(synced.platformDesc, '雲端網頁系統，支援電腦及手機瀏覽器');
  assert.equal(synced.warrantyMonths, 1);
  assert.equal(synced.deliveryDate, '2027-01-01');
  assert.equal(synced.warrantyStartDate, '2027-01-01');
  assert.equal(synced.monthly, 1880);
  assert.equal(synced.freeMonths, 6);
  assert.equal(synced.years, 3);
  assert.equal(synced.payMonthly, '每年預繳');
  assert.equal(synced.monthlyDesc, '雲端托管、數據每日備份、系統更新、4 小時內回應。');
  assert.equal(synced.showFinalPayment, true);
  assert.equal(synced.finalPercent, 30);
  assert.equal(synced.finalAmountOverride, 0);
  assert.equal(synced.showAmount, false);
  assert.equal(synced.payFinal, '');
  assert.equal(synced.acceptanceStatement, '');
});
check('items[] 同步、預設 accepted = false，不帶成本與內部備註', () => {
  assert.deepEqual(synced.items.map((item) => item.title), ['首頁與品牌視覺', '內容管理系統']);
  assert.equal(synced.items[0].bullets, '響應式首頁\n品牌動效');
  assert.equal(synced.items[0].spec_note, 'RWD');
  assert.equal(synced.items[0].price, 10000);
  assert.equal(synced.items.every((item) => item.accepted === false), true);
  assert.equal('cost' in synced.items[0], false);
  assert.equal('internal_note' in synced.items[0], false);
});
check('折扣後合約總額正確（38800）', () => {
  assert.equal(acceptanceTotals(synced).subtotal, 38800);
  assert.equal(acceptanceTotals(synced).discount, 0);
  assert.equal(synced.total, 38800);
});
check('帶入客戶主檔時主檔優先於報價自由文字', () => {
  const withMaster = buildAcceptanceFromWebQuote(richQuote, {
    acceptanceNo: 'ACC-2611-002',
    deliveryDate: '2027-01-01',
    clientRecord: { company_name_zh: '富興行有限公司', contact_person: 'Bobo Lui', phone: '6605 6805', email: '' },
  });
  assert.equal(withMaster.clientCompany, '富興行有限公司');
  assert.equal(withMaster.contactPerson, 'Bobo Lui');
  assert.equal(withMaster.contact, '6605 6805');
  assert.equal(withMaster.platformDesc, '雲端網頁系統，支援電腦及手機瀏覽器');
});
check('framer 與 booking 類型自動給 3 個月／12 個月保用期', () => {
  const framer = buildAcceptanceFromWebQuote({ ...richQuote, form: { ...richQuote.form, type: 'framer', monthly: 0 } }, { acceptanceNo: 'ACC-2611-003', deliveryDate: '2027-01-01' });
  assert.equal(framer.warrantyMonths, 3);
  assert.equal(framer.platformDesc, ACCEPTANCE_PLATFORM_BY_TYPE.framer.platformDesc);
  const booking = buildAcceptanceFromWebQuote({ ...richQuote, form: { ...richQuote.form, type: 'booking' } }, { acceptanceNo: 'ACC-2611-004', deliveryDate: '2027-01-01' });
  assert.equal(booking.warrantyMonths, 12);
});

console.log('無線上報價單 → Pitching fallback');
const fromProject = buildAcceptanceFromProject(
  {
    pitchingCode: 'BWT-B26-004',
    customerName: '客戶乙',
    companyName: '客戶乙',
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
check('沒有 web_quotes 時由 Pitching 與客戶主檔帶入（主檔欄位）', () => {
  assert.equal(fromProject.no, 'ACC-2612-002');
  assert.equal(fromProject.clientCompany, '客戶乙');
  assert.equal(fromProject.contactPerson, '李小明');
  assert.equal(fromProject.client, '客戶乙 - 李小明');
  assert.equal(fromProject.contact, '91234567');
  assert.equal(fromProject.title, '會員系統');
  assert.equal(fromProject.pm, 'Ken');
  assert.equal(fromProject.sourceQuoteNo, '');
  assert.equal(fromProject.deliveryDate, '2026-12-18');
  assert.equal(fromProject.showAmount, false);
  assert.equal(fromProject.warrantyMonths, 1);
});
check('提案項目 quantity × unit_price 折算並計入總額；accepted 預設 false', () => {
  assert.deepEqual(fromProject.items.map((item) => item.price), [1000, 1200]);
  assert.equal(fromProject.items[0].title, '會員註冊');
  assert.equal(fromProject.items[0].bullets, '電郵驗證');
  assert.equal(fromProject.items.every((item) => item.accepted === false), true);
  assert.equal(fromProject.total, 2200);
});

console.log('金額與日期自動推算');
check('免費贈送價值 = freeMonths × monthly（6 × 1880 = 11280）', () => {
  assert.equal(acceptanceFreeValue(synced), 11280);
  assert.equal(formatAcceptanceAmount(acceptanceFreeValue(synced)), '11,280');
});
check('尾款預設 30%、可覆寫比例或自訂金額（38800 → 11640 / 7760 / 5000）', () => {
  assert.equal(acceptanceFinalAmount(synced), 11640);
  assert.equal(acceptanceFinalAmount({ ...synced, finalPercent: 20 }), 7760);
  assert.equal(acceptanceFinalAmount({ ...synced, finalPercent: 50 }), 19400);
  assert.equal(acceptanceFinalAmount({ ...synced, finalPercent: 20, finalAmountOverride: 5000 }), 5000);
  assert.equal(shouldShowAcceptanceFinalPayment(synced), false);
  assert.equal(shouldShowAcceptanceFinalPayment({ ...synced, showAmount: true }), true);
  assert.equal(shouldShowAcceptanceFinalPayment({ ...synced, showAmount: true, showFinalPayment: false }), false);
});
check('保用結束日／免費贈送結束日／定期月費起收日', () => {
  assert.equal(acceptanceWarrantyEndDate(synced), '2027-01-31');
  assert.equal(formatDateZh(acceptanceWarrantyEndDate(synced)), '2027年1月31日');
  assert.equal(acceptanceFreeEndDate(synced), '2027-06-30');
  assert.equal(formatDateZh(acceptanceFreeEndDate(synced)), '2027年6月30日');
  assert.equal(acceptanceBillingStartDate(synced), '2027-07-01');
  assert.equal(formatDateZh(acceptanceBillingStartDate(synced)), '2027年7月1日');
  assert.equal(acceptanceWarrantyEndDate({ ...synced, warrantyMonths: 0 }), '');
  assert.equal(acceptanceWarrantyEndDate({ ...synced, warrantyStartDate: '2027-01-31', warrantyMonths: 1 }), '2027-02-27');
});

console.log('動態文案生成');
check('引言句：有合約單號／無合約單號／無平台說明', () => {
  assert.equal(
    buildAcceptanceIntroText(synced),
    '本系統已依據合約（報價單號：QUO2611）完成開發並完整交付（雲端網頁系統，支援電腦及手機瀏覽器），主要包含以下核心功能與服務：',
  );
  assert.equal(
    buildAcceptanceIntroText({ sourceQuoteNo: '', platformDesc: '雲端網頁系統，支援電腦及手機瀏覽器' }),
    '本系統已完成開發並完整交付（雲端網頁系統，支援電腦及手機瀏覽器），主要包含以下核心功能與服務：',
  );
  assert.equal(
    buildAcceptanceIntroText({ sourceQuoteNo: 'QUO1', platformDesc: '' }),
    '本系統已依據合約（報價單號：QUO1）完成開發並完整交付，主要包含以下核心功能與服務：',
  );
});
check('交付保用期與維護說明：全開三段、日期與金額正確', () => {
  const sections = buildAcceptanceMaintenanceSections({ ...synced, showAmount: true });
  assert.equal(sections.length, 3);
  assert.equal(sections[0].title, '系統保用期（約 1 個月）');
  assert.match(sections[0].paragraphs?.[0] || '', /系統自 2027年1月1日 正式交付上線起/);
  assert.match(sections[0].paragraphs?.[0] || '', /至 2027年1月31日 止/);
  assert.equal(sections[1].title, '月費服務方案與免費贈送期（合約期 3 年）');
  assert.equal(
    sections[1].bullets?.[0],
    '依合約規定，首 6 個月系統月費服務為免費贈送（2027年1月1日至2027年6月30日 止，價值 HKD $11,280）。',
  );
  assert.equal(
    sections[1].bullets?.[1],
    '定期月費（HKD $1,880/月）將自系統交付後第 7 個月起開始收取，即 2027年7月1日 起按合約條款每年預繳，直至 3 年合約期滿。',
  );
  assert.equal(sections[2].title, '月費包含服務與技術支援');
  assert.equal(sections[2].paragraphs?.[0], synced.monthlyDesc);
});
check('showAmount = false 時條款文字完全不帶 HKD 金額', () => {
  const sections = buildAcceptanceMaintenanceSections(synced, false);
  const text = JSON.stringify(sections);
  assert.equal(text.includes('HKD'), false);
  assert.equal(text.includes('11,280'), false);
  assert.equal(text.includes('1,880'), false);
  assert.equal(text.includes('價值'), false);
  assert.equal(sections[1].bullets?.length, 2);
});
check('freeMonths = 0：標題簡化並切換為交付上線日起收文案', () => {
  const noFree = { ...synced, freeMonths: 0, showAmount: true };
  assert.equal(buildMonthlyPlanTitle(noFree), '月費服務方案（合約期 3 年）');
  const bullets = buildMonthlyPlanBullets(noFree, true);
  assert.equal(bullets.length, 1);
  assert.equal(
    bullets[0],
    '定期月費（HKD $1,880/月）將自系統交付上線日（2027年1月1日）起開始收取，按合約條款每年預繳，直至 3 年合約期滿。',
  );
  assert.equal(bullets[0].includes('免費贈送'), false);
  assert.equal(buildMonthlyPlanBullets({ ...noFree, showAmount: false }, false)[0].includes('HKD'), false);
});
check('warrantyMonths = 0 與 monthly = 0 動態隱藏並重編', () => {
  const noWarranty = buildAcceptanceMaintenanceSections({ ...synced, warrantyMonths: 0 });
  assert.equal(noWarranty.length, 2);
  assert.equal(noWarranty[0].title.startsWith('月費服務方案'), true);
  assert.equal(noWarranty[1].title, '月費包含服務與技術支援');
  const none = buildAcceptanceMaintenanceSections({ ...synced, warrantyMonths: 0, monthly: 0 });
  assert.deepEqual(none, []);
  const noDesc = buildAcceptanceMaintenanceSections({ ...synced, monthlyDesc: '' });
  assert.equal(noDesc.length, 2);
});
check('開發尾款預設模板精準對齊實拍（HKD $11,640 / 總額 38,800 之 30%）', () => {
  const text = buildFinalPaymentText({ ...synced, showAmount: true });
  assert.equal(
    text,
    '請貴公司在確認並簽署本驗收單後，安排支付一次性系統開發尾款 HKD $11,640（總開發費用 HKD $38,800 之 30%），具體付款金額、截止日期及轉帳詳情請參閱隨附之發票（Invoice）。',
  );
  assert.equal(buildFinalPaymentText({ ...synced, showAmount: true, payFinal: '請於 7 日內付款。' }), '請於 7 日內付款。');
  assert.equal(buildFinalPaymentText({ ...synced, showAmount: true, finalPercent: 20 }), text.replace('11,640', '7,760').replace('之 30%', '之 20%'));
  assert.equal(buildFinalPaymentText({ ...synced, showAmount: false }), '');
  assert.equal(buildFinalPaymentText({ ...synced, showAmount: true, showFinalPayment: false }), '');
});
check('確認聲明動態拼接：全開／只保用期／全隱藏／手動覆寫', () => {
  assert.equal(
    buildAcceptanceStatement({ ...synced, showAmount: true }),
    '本公司確認上述系統項目均已完成測試、驗收、培訓並正式交付使用，且知悉上述保用期、後續月費預繳安排及尾款支付事宜。',
  );
  assert.equal(
    buildAcceptanceStatement({ ...synced, showAmount: true, monthly: 0, showFinalPayment: false }),
    '本公司確認上述系統項目均已完成測試、驗收、培訓並正式交付使用，且知悉上述保用期。',
  );
  assert.equal(
    buildAcceptanceStatement({ ...synced, warrantyMonths: 0, monthly: 0 }),
    '本公司確認上述系統項目均已完成測試、驗收、培訓並正式交付使用。',
  );
  assert.equal(
    buildAcceptanceStatement({ ...synced, warrantyMonths: 0, showAmount: true }),
    '本公司確認上述系統項目均已完成測試、驗收、培訓並正式交付使用，且知悉上述後續月費預繳安排及尾款支付事宜。',
  );
  assert.equal(resolveAcceptanceStatement({ ...synced, acceptanceStatement: '自訂聲明。' }), '自訂聲明。');
  assert.equal(resolveAcceptanceStatement(synced), buildAcceptanceStatement(synced));
});
check('一鍵追加標準收尾條目（預設未驗收、價格 0）', () => {
  const item = buildFinalTestDeliveryItem();
  assert.equal(item.title, '系統測試、教育訓練與交付文件');
  assert.equal(item.bullets, '已完成系統功能單元測試與負載壓力檢測。\n已提供集中培訓會議、操作疑問解答。');
  assert.equal(item.accepted, false);
  assert.equal(item.price, 0);
});

console.log('兩層必填校驗');
check('草稿階段只檢查驗收單編號與關聯項目，允許空白交付清單', () => {
  const draft = validateAcceptanceForIssue({ ...emptyAcceptanceForm('2026-12-25'), no: '' }, { stage: 'draft', projectId: '' });
  assert.equal(draft.errors.some((e) => e.includes('驗收單編號')), true);
  assert.equal(draft.errors.some((e) => e.includes('關聯客戶項目')), true);
  const ok = validateAcceptanceForIssue(emptyAcceptanceForm('2026-12-25', 'ACC-2612-001'), { stage: 'draft', projectId: 'proj-1' });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.warnings, []);
  const issue = validateAcceptanceForIssue(emptyAcceptanceForm('2026-12-25', 'ACC-2612-001'));
  assert.equal(issue.errors.length >= 3, true);
});
check('正式階段：完整表單通過；逐項缺漏都會被硬攔截', () => {
  assert.deepEqual(validateAcceptanceForIssue(synced).errors, []);
  assert.equal(validateAcceptanceForIssue({ ...synced, providerName: '' }).errors.some((e) => e.includes('服務提供方')), true);
  assert.equal(validateAcceptanceForIssue({ ...synced, clientCompany: '' }).errors.some((e) => e.includes('客戶公司名稱')), true);
  assert.equal(validateAcceptanceForIssue({ ...synced, title: '' }).errors.some((e) => e.includes('項目名稱')), true);
  assert.equal(validateAcceptanceForIssue({ ...synced, deliveryDate: '2027-2-30' }).errors.some((e) => e.includes('完整交付日期')), true);
  assert.equal(validateAcceptanceForIssue({ ...synced, items: [] }).errors.some((e) => e.includes('至少需要 1 個交付項目')), true);
  assert.equal(validateAcceptanceForIssue({ ...synced, items: [{ ...synced.items[0], title: '' }] }).errors.some((e) => e.includes('每個交付項目')), true);
  assert.equal(validateAcceptanceForIssue({ ...synced, years: 0 }).errors.some((e) => e.includes('合約年期')), true);
  const finalZero = validateAcceptanceForIssue({ ...synced, showAmount: true, finalPercent: 30, total: 0 });
  assert.equal(finalZero.errors.some((e) => e.includes('合約總額')), true);
  assert.equal(finalZero.errors.some((e) => e.includes('尾款金額')), true);
  assert.equal(validateAcceptanceForIssue({ ...synced, monthly: 0, years: 0 }).errors.some((e) => e.includes('合約年期')), false);
});
check('軟警告：缺聯絡方式、缺來源單號、項目缺細項只提醒不列錯誤', () => {
  const warned = validateAcceptanceForIssue({
    ...synced,
    contact: '',
    sourceQuoteNo: '',
    items: [{ ...synced.items[0], bullets: '' }, synced.items[1]],
  });
  assert.deepEqual(warned.errors, []);
  assert.equal(warned.warnings.length, 3);
  assert.equal(warned.warnings.some((w) => w.includes('聯絡方式')), true);
  assert.equal(warned.warnings.some((w) => w.includes('來源報價單號') || w.includes('報價單號')), true);
  assert.equal(warned.warnings.some((w) => w.includes('細項')), true);
});

console.log('正規化守衛、v1.0 向下相容與重新同步');
check('v1.0 舊 payload 自動補齊新欄位、保留資料並拆分客戶名稱', () => {
  const legacy = normalizeAcceptanceForm({
    no: 'ACC-2612-001',
    title: '舊驗收單',
    client: '富興行 - Bobo Lui',
    contact: '6605 6805',
    pm: 'Page',
    sourceQuoteNo: 'QUO2611',
    deliveryDate: '2027-01-01',
    warrantyStartDate: '2027-01-01',
    brief: '舊概述',
    showAmount: true,
    total: 38800,
    discountType: 'percent',
    discountValue: 0,
    monthly: 1880,
    payFinal: '舊尾款說明',
    delivery: '舊條款',
    acceptanceStatement: LEGACY_ACCEPTANCE_STATEMENT,
    stamp: true,
    items: [{ title: '舊項目', bullets: '舊細項', price: 38800, accepted: undefined, cost: 999 }],
  });
  assert.equal(legacy.providerName, 'BW Solution Limited');
  assert.equal(legacy.clientCompany, '富興行');
  assert.equal(legacy.contactPerson, 'Bobo Lui');
  assert.equal(legacy.client, '富興行 - Bobo Lui');
  assert.equal(legacy.contact, '6605 6805');
  assert.equal(legacy.projectType, 'custom');
  assert.equal(legacy.platformDesc, ACCEPTANCE_PLATFORM_BY_TYPE.custom.platformDesc);
  assert.equal(legacy.warrantyMonths, 1);
  assert.equal(legacy.freeMonths, 0);
  assert.equal(legacy.years, 3);
  assert.equal(legacy.payMonthly, '每年預繳');
  assert.equal(legacy.monthlyDesc, '');
  assert.equal(legacy.showFinalPayment, true);
  assert.equal(legacy.finalPercent, 30);
  assert.equal(legacy.finalAmountOverride, 0);
  assert.equal(legacy.payFinal, '舊尾款說明');
  assert.equal(legacy.acceptanceStatement, '');
  assert.equal(legacy.stamp, true);
  assert.equal(legacy.items[0].accepted, true);
  assert.equal('cost' in legacy.items[0], false);
  assert.equal(legacy.total, 38800);
});
check('v1.0 舊資料 contact 為聯絡人姓名時歸入 contactPerson，不污染聯絡方式', () => {
  const legacy = normalizeAcceptanceForm({ no: 'ACC-1', title: 'T', client: '客戶甲有限公司', contact: '陳大文', showAmount: false });
  assert.equal(legacy.clientCompany, '客戶甲有限公司');
  assert.equal(legacy.contactPerson, '陳大文');
  assert.equal(legacy.contact, '');
  assert.equal(legacy.client, '客戶甲有限公司 - 陳大文');
});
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
check('normalizeAcceptanceRow 映射 signed_upload_doc_id 與 signed_method', () => {
  const row = normalizeAcceptanceRow({
    id: 'acc-1',
    acceptance_no: 'ACC-2612-001',
    project_id: 'proj-1',
    source_quote_id: null,
    source_quote_no: 'QUO1',
    client: '富興行',
    title: '進銷存系統開發',
    delivery_date: '2027-01-01',
    show_amount: true,
    payload: { ...synced, showAmount: true },
    status: 'completed',
    version: 1,
    supersedes_id: null,
    declined_reason: null,
    signed_upload_doc_id: 'doc-upload-1',
    signed_method: 'offline_upload',
    created_at: '2026-12-25T00:00:00Z',
    updated_at: '2026-12-25T01:00:00Z',
  });
  assert.equal(row.signedUploadDocId, 'doc-upload-1');
  assert.equal(row.signedMethod, 'offline_upload');
  assert.equal(row.payload.clientCompany, '富興行');
});
check('重新同步保留編號、日期、金額開關、印章、尾款手動設定與已編修聲明', () => {
  const current = {
    ...synced,
    no: 'ACC-2612-009',
    deliveryDate: '2026-12-22',
    warrantyStartDate: '2026-12-23',
    showAmount: true,
    stamp: true,
    acceptanceStatement: '自訂驗收聲明',
    finalPercent: 20,
    finalAmountOverride: 5000,
    showFinalPayment: true,
    payFinal: '自訂尾款文字',
  };
  const merged = mergeResyncedAcceptance(
    current,
    buildAcceptanceFromWebQuote(
      {
        ...richQuote,
        form: { ...richQuote.form, title: '更新後標題', client: '新客戶', freeMonths: 3, monthly: 2000 },
        items: [{ title: '只保留一項', bullets: '新細項', price: 500 }],
      },
      { acceptanceNo: 'ACC-0000-999' },
    ),
  );
  assert.equal(merged.no, 'ACC-2612-009');
  assert.equal(merged.deliveryDate, '2026-12-22');
  assert.equal(merged.warrantyStartDate, '2026-12-23');
  assert.equal(merged.showAmount, true);
  assert.equal(merged.stamp, true);
  assert.equal(merged.acceptanceStatement, '自訂驗收聲明');
  assert.equal(merged.finalPercent, 20);
  assert.equal(merged.finalAmountOverride, 5000);
  assert.equal(merged.payFinal, '自訂尾款文字');
  assert.equal(merged.title, '更新後標題');
  assert.equal(merged.clientCompany, '新客戶');
  assert.equal(merged.freeMonths, 3);
  assert.equal(merged.monthly, 2000);
  assert.deepEqual(merged.items.map((item) => item.title), ['只保留一項']);
  assert.equal(merged.items[0].accepted, false);
});
check('withRecalculatedTotal 以明細與折扣重算', () => {
  const recalculated = withRecalculatedTotal({ ...synced, discountValue: 10 });
  assert.equal(recalculated.total, 34920);
});

console.log('入口可見性與檔名');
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
const blockedAmountKeys = [
  'price', 'total', 'discount_value', 'discount_type', 'monthly', 'free_value',
  'final_percent', 'final_amount', 'pay_final', 'show_final_payment',
];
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
const publicPayload = {
  ...synced,
  showAmount: true,
  items: synced.items.map((item) => ({ ...item, cost: 400, internal_note: 'x' })),
};
check('show_amount = false 時 DTO 完全不含任何金額欄位，且保留非金額條款欄位', () => {
  const dto = buildPublicQuoteDto({
    kind: 'acceptance',
    status: 'sent',
    version: 1,
    quoteNo: 'ACC-2611-001',
    expiresAt: '2027-01-08T00:00:00.000Z',
    currency: 'HKD',
    invoiceNo: null,
    receiptNo: null,
    payload: { ...publicPayload, showAmount: false },
    signedMethod: 'online',
    signedUploadDocId: null,
  });
  assert.equal(dto.kind, 'acceptance');
  assert.ok(dto.acceptance);
  assert.equal(dto.acceptance?.show_amount, false);
  assert.equal(dto.quote_no, 'ACC-2611-001');
  assert.equal(dto.title, '進銷存系統開發（ERP 系統）');
  assert.equal(dto.customer_name, '富興行 - Bobo Lui');
  assert.equal(dto.quote_date, '2027-01-01');
  assert.equal(dto.acceptance?.provider_name, 'BW Solution Limited');
  assert.equal(dto.acceptance?.client_company, '富興行');
  assert.equal(dto.acceptance?.client, '富興行 - Bobo Lui');
  assert.equal(dto.acceptance?.contact_person, 'Bobo Lui');
  assert.equal(dto.acceptance?.platform_desc, '雲端網頁系統，支援電腦及手機瀏覽器');
  assert.equal(dto.acceptance?.warranty_months, 1);
  assert.equal(dto.acceptance?.free_months, 6);
  assert.equal(dto.acceptance?.years, 3);
  assert.equal(dto.acceptance?.pay_monthly, '每年預繳');
  assert.equal(dto.acceptance?.monthly_desc, synced.monthlyDesc);
  assert.equal(dto.acceptance?.has_monthly_plan, true);
  assert.equal(dto.acceptance?.signed_method, 'online');
  assert.equal(dto.acceptance?.signed_upload_doc_id, null);
  const keys = collectKeys(dto.acceptance);
  for (const blocked of [...blockedAmountKeys, 'cost', 'internal_note']) {
    assert.equal(keys.includes(blocked), false, `不應外洩 ${blocked}`);
  }
  assert.equal(publicDtoHasInternalFields(dto), false);
  assert.equal(dto.acceptance?.items.length, 2);
  assert.equal(dto.acceptance?.items.every((item) => item.accepted === false), true);
});
check('show_amount = true 時白名單帶金額、尾款與簽回綁定欄位，仍不帶成本與內部欄位', () => {
  const dto = buildPublicQuoteDto({
    kind: 'acceptance',
    status: 'completed',
    version: 1,
    quoteNo: 'ACC-2611-001',
    expiresAt: null,
    currency: 'HKD',
    invoiceNo: null,
    receiptNo: null,
    payload: publicPayload,
    signedMethod: 'offline_upload',
    signedUploadDocId: 'doc-upload-1',
  });
  const acceptance = dto.acceptance;
  assert.ok(acceptance);
  assert.equal(acceptance.show_amount, true);
  assert.equal(acceptance.total, 38800);
  assert.equal(acceptance.monthly, 1880);
  assert.equal(acceptance.free_value, 11280);
  assert.equal(acceptance.show_final_payment, true);
  assert.equal(acceptance.final_percent, 30);
  assert.equal(acceptance.final_amount, 11640);
  assert.equal(acceptance.pay_final, '');
  assert.equal(acceptance.discount_value, 0);
  assert.equal(acceptance.signed_method, 'offline_upload');
  assert.equal(acceptance.signed_upload_doc_id, 'doc-upload-1');
  assert.equal(acceptance.items[0].price, 10000);
  const keys = collectKeys(acceptance);
  assert.equal(keys.includes('cost'), false);
  assert.equal(keys.includes('internal_note'), false);
  assert.equal(publicDtoHasInternalFields(dto), false);
});
check('公開 DTO → 預覽表單模型完整映射（含隱藏金額時的月費方案旗標）', () => {
  const hiddenDto = buildPublicQuoteDto({
    kind: 'acceptance',
    status: 'sent',
    version: 1,
    quoteNo: 'ACC-2611-001',
    expiresAt: null,
    currency: 'HKD',
    invoiceNo: null,
    receiptNo: null,
    payload: { ...publicPayload, showAmount: false },
  });
  const hiddenForm = acceptanceFromPublic(hiddenDto);
  assert.equal(hiddenForm.showAmount, false);
  assert.equal(hiddenForm.monthly > 0, true);
  assert.equal(hiddenForm.years, 3);
  assert.equal(hiddenForm.freeMonths, 6);
  assert.equal(hiddenForm.warrantyMonths, 1);
  assert.equal(hiddenForm.clientCompany, '富興行');
  assert.equal(hiddenForm.contactPerson, 'Bobo Lui');
  const shownDto = buildPublicQuoteDto({
    kind: 'acceptance',
    status: 'sent',
    version: 1,
    quoteNo: 'ACC-2611-001',
    expiresAt: null,
    currency: 'HKD',
    invoiceNo: null,
    receiptNo: null,
    payload: publicPayload,
  });
  const shownForm = acceptanceFromPublic(shownDto);
  assert.equal(shownForm.total, 38800);
  assert.equal(shownForm.finalAmountOverride, 11640);
  assert.equal(shownForm.showFinalPayment, true);
  assert.equal(buildFinalPaymentText(shownForm).includes('HKD $11,640'), true);
  assert.equal(shownForm.items[0].price, 10000);
});

console.log('財務隔離與簽署台聚合');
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
  const mixed = syncQuoteBudget({ currentIncome: null, expenses: [], quotes: [acceptanceLine, eventLine] });
  assert.equal(mixed.quoteIncomeHkd, 1000);
  assert.equal(mixed.estimatedIncome, 1000);
  const onlyAcceptance = syncQuoteBudget({ currentIncome: 0, expenses: [], quotes: [acceptanceLine] });
  assert.equal(onlyAcceptance.quoteIncomeHkd, 0);
  assert.equal(onlyAcceptance.estimatedIncome, 0);
});
check('驗收單進入簽署台列表，completed 不再進「待轉發票」', () => {
  const rows = buildInboxRows({
    events: [],
    webs: [],
    acceptances: [
      {
        id: 'acc-1',
        acceptance_no: 'ACC-2612-001',
        client: '富興行',
        title: '進銷存系統開發',
        delivery_date: '2027-01-01',
        show_amount: true,
        payload: { total: 38800, monthly: 1880, deliveryDate: '2027-01-01' },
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
  assert.equal(rows[0].amount, 38800);
  assert.equal(rows[0].customerName, '富興行');
  assert.equal(rows[0].share?.token, 'a'.repeat(32));
  assert.equal(quoteInboxGroup(rows[0]), null);
  const signed = inboxRowFromAcceptance({ id: 'acc-2', status: 'customer_signed', version: 1 });
  assert.equal(quoteInboxGroup(signed), 'stamp');
  assert.equal(quoteInboxGroup({ status: 'completed', invoiceNo: null, receiptNo: null, share: null, kind: 'web' }), 'to_invoice');
});

console.log('上傳檔案驗證與多圖 A4 幾何');
const jpg = (name: string, size = 1024) => ({ name, type: 'image/jpeg', size });
const png = (name: string, size = 1024) => ({ name, type: 'image/png', size });
const webp = (name: string, size = 1024) => ({ name, type: 'image/webp', size });
const pdf = (name: string, size = 1024) => ({ name, type: 'application/pdf', size });
check('檔案類型辨識：PDF 與 JPG／JPEG／PNG／WebP', () => {
  assert.equal(acceptanceUploadFileKind(pdf('signed.pdf')), 'pdf');
  assert.equal(acceptanceUploadFileKind(jpg('page1.JPG')), 'image');
  assert.equal(acceptanceUploadFileKind({ name: 'page2.jpeg', type: '' }), 'image');
  assert.equal(acceptanceUploadFileKind(png('page3.png')), 'image');
  assert.equal(acceptanceUploadFileKind(webp('page4.webp')), 'image');
  assert.equal(acceptanceUploadFileKind({ name: 'x.bin', type: 'application/pdf' }), null);
  assert.equal(acceptanceUploadFileKind({ name: 'doc.docx', type: 'application/msword' }), null);
});
check('驗證規則：2 張手機照片可上傳、多檔 PDF／混合／超過 10 張／超過 50MB 均拒絕', () => {
  assert.equal(validateAcceptanceUploadFiles([jpg('IMG_1.jpg'), jpg('IMG_2.jpg')]), null);
  assert.equal(validateAcceptanceUploadFiles([pdf('signed.pdf')]), null);
  assert.equal(validateAcceptanceUploadFiles([]), '請選擇要上傳的驗收單檔案');
  assert.match(validateAcceptanceUploadFiles([jpg('a.txt')]) || '', /只支援/);
  assert.match(validateAcceptanceUploadFiles([pdf('a.pdf'), jpg('b.jpg')]) || '', /PDF 請單獨上傳/);
  assert.match(validateAcceptanceUploadFiles([pdf('a.pdf'), pdf('b.pdf')]) || '', /PDF 請單獨上傳/);
  const eleven = Array.from({ length: ACCEPTANCE_UPLOAD_MAX_IMAGES + 1 }, (_, index) => jpg(`p${index}.jpg`));
  assert.match(validateAcceptanceUploadFiles(eleven) || '', /最多 10 張/);
  const ten = Array.from({ length: ACCEPTANCE_UPLOAD_MAX_IMAGES }, (_, index) => jpg(`p${index}.jpg`));
  assert.equal(validateAcceptanceUploadFiles(ten), null);
  const oversized = pdf('big.pdf', 50 * 1024 * 1024 + 1);
  assert.match(validateAcceptanceUploadFiles([oversized]) || '', /不可超過 50MB/);
  assert.match(validateAcceptanceUploadFiles([{ name: 'empty.jpg', type: 'image/jpeg', size: 0 }]) || '', /空的/);
});
check('單張圖片亦轉 PDF；PDF 原樣；合併檔名清楚', () => {
  assert.equal(needsImagePdfMerge([jpg('IMG_1.jpg')]), true);
  assert.equal(needsImagePdfMerge([jpg('IMG_1.jpg'), png('IMG_2.png')]), true);
  assert.equal(needsImagePdfMerge([pdf('signed.pdf')]), false);
  assert.equal(mergedAcceptancePdfName([jpg('IMG_1234.jpg'), jpg('IMG_1235.jpg')]), 'IMG_1234-合併2頁.pdf');
  assert.equal(mergedAcceptancePdfName([jpg('IMG_1234.jpg')]), 'IMG_1234.pdf');
});
check('兩張直拍照片放入直向 A4：等比、置中、不變形、不裁切', () => {
  const rect = calculateA4ImageRect(1200, 1600);
  assert.ok(Math.abs(rect.width / rect.height - 1200 / 1600) < 1e-9);
  assert.ok(rect.x >= A4_MM.margin - 1e-9);
  assert.ok(rect.y >= A4_MM.margin - 1e-9);
  assert.ok(rect.x + rect.width <= A4_MM.width - A4_MM.margin + 1e-9);
  assert.ok(rect.y + rect.height <= A4_MM.height - A4_MM.margin + 1e-9);
  assert.ok(Math.abs(rect.x - (A4_MM.width - rect.width) / 2) < 1e-9);
  assert.ok(Math.abs(rect.y - (A4_MM.height - rect.height) / 2) < 1e-9);
  const landscape = calculateA4ImageRect(1600, 1200);
  assert.ok(Math.abs(landscape.width / landscape.height - 1600 / 1200) < 1e-9);
  assert.ok(landscape.width <= 210 - 12 + 1e-9);
});
check('過大原圖限制最長邊 2400px，保留長寬比', () => {
  assert.deepEqual(calculateScaledImageSize(4800, 3200, 2400), { width: 2400, height: 1600 });
  assert.deepEqual(calculateScaledImageSize(1200, 1600, 2400), { width: 1200, height: 1600 });
  assert.equal(calculateScaledImageSize(10, 30, 2400).height / calculateScaledImageSize(10, 30, 2400).width, 3);
});

console.log('後端 Edge Function 與 migration 契約');
const edge = read('supabase/functions/quote-public/index.ts');
const migration = read('supabase/migrations/20261225100000_project_acceptances.sql');
const hardeningMigration = read('supabase/migrations/20261225110000_project_acceptances_hardening.sql');
const uploadMigration = read('supabase/migrations/20261225140000_project_acceptances_upload.sql');

check('v1.0 migration 建立獨立表、鎖定 trigger、RLS 並擴充 quote_kind 與文件類型', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.project_acceptances/);
  assert.match(migration, /acceptance_no text NOT NULL/);
  assert.match(migration, /source_quote_id uuid REFERENCES public\.web_quotes \(id\) ON DELETE SET NULL/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS project_acceptances_no_version_key/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS project_acceptances_project_id_idx/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /'acceptance'/);
  assert.match(migration, /b7a4e2c1-9d3f-4a6b-8c5e-1f2d3a4b5c6d/);
  assert.match(migration, /'驗收單'/);
});
check('v2.0 增量 migration：新增簽回件綁定欄位、索引、service_role 專屬寫入與完整回滾註解', () => {
  assert.match(uploadMigration, /ADD COLUMN IF NOT EXISTS signed_upload_doc_id uuid/);
  assert.match(uploadMigration, /REFERENCES public\.quotation_docs \(id\) ON DELETE SET NULL/);
  assert.match(uploadMigration, /ADD COLUMN IF NOT EXISTS signed_method text NOT NULL DEFAULT 'online'/);
  assert.match(uploadMigration, /CHECK \(signed_method IN \('online', 'offline_upload'\)\)/);
  assert.match(uploadMigration, /CREATE INDEX IF NOT EXISTS project_acceptances_signed_upload_doc_id_idx/);
  assert.match(uploadMigration, /CREATE OR REPLACE FUNCTION public\.project_acceptances_guard_issued\(\)/);
  assert.match(uploadMigration, /is_service_role/);
  assert.match(uploadMigration, /acceptance signed upload binding is service_role only/);
  assert.match(uploadMigration, /NEW\.payload IS DISTINCT FROM OLD\.payload/);
  assert.match(uploadMigration, /NEW\.signed_upload_doc_id IS DISTINCT FROM OLD\.signed_upload_doc_id/);
  assert.match(uploadMigration, /回滾 SQL/);
  assert.match(uploadMigration, /DROP FUNCTION|CREATE OR REPLACE FUNCTION public\.project_acceptances_guard_issued\(\)/);
});
check('Edge：v1.0 驗收單契約仍維持（跳過財務與發票、以驗收單類型歸檔）', () => {
  assert.match(edge, /if \(kind === "acceptance"\) return "project_acceptances"/);
  assert.match(edge, /if \(kind === "acceptance"\) \{[\s\S]*?if \(row\.status !== "confirmed" && row\.status !== "closed"\) \{/);
  assert.match(edge, /doc_type: kind === "acceptance" \? ACCEPTANCE_DOC_TYPE_ID : SIGNED_DOC_TYPE/);
  assert.match(edge, /expiry_date: kind === "acceptance" \? null :/);
  assert.match(edge, /驗收單不支援開立發票或收據/);
  assert.match(edge, /驗收單不改 Pitching 階段、不改專案狀態、不觸發財務同步。/);
  assert.match(edge, /if \(kind !== "acceptance" && countsTowardQuoteRevenue\(status\) && quote\.project_id\)/);
  assert.match(edge, /if \(kind !== "acceptance" && countsTowardQuoteRevenue\(normalizeQuoteStatus\(quote\.status\)\)\)/);
  assert.match(edge, /if \(kind !== "acceptance"\) \{\s*await syncPitchingStage\(admin, quote\.project_id, "completed"\);\s*await syncLinkedProject/);
  assert.match(edge, /await archivePdf\(admin, quote, kind, path, actor\.userId \|\| ""\)/);
});
check('Edge：staff_attach_signed_upload 驗證同專案同文件類型、更新綁定、撤銷連結並寫 upload_signed', () => {
  assert.match(edge, /action === "staff_attach_signed_upload"/);
  assert.match(edge, /async function handleAttachSignedUpload/);
  const start = edge.indexOf('async function handleAttachSignedUpload');
  const end = edge.indexOf('function requireDocKind', start);
  const body = edge.slice(start, end);
  assert.match(body, /select\("id, quotation_client_project_id, doc_type, file_name"\)/);
  assert.match(body, /docRow\.quotation_client_project_id !== quote\.project_id/);
  assert.match(body, /docRow\.doc_type !== ACCEPTANCE_DOC_TYPE_ID/);
  assert.match(body, /signed_upload_doc_id: docId/);
  assert.match(body, /signed_method: "offline_upload"/);
  assert.match(body, /status: "completed"/);
  assert.match(body, /from\("quote_shares"\)[\s\S]*?revoked_at: nowIso/);
  assert.match(body, /"upload_signed"/);
  assert.match(body, /doc_id: docId/);
  assert.match(body, /file_name: docRow\.file_name/);
  assert.match(body, /signed_at: nowIso/);
  assert.match(body, /status !== "draft" && status !== "sent" && status !== "revision"/);
  assert.equal(body.includes('syncLinkedProject'), false);
  assert.equal(body.includes('syncPitchingStage'), false);
  assert.equal(body.includes('archivePdf'), false);
  assert.equal(body.includes('staff_convert'), false);
});
check('Edge：公開 sign 驗證驗收單逐項勾選 accepted_indices 並寫入簽署快照', () => {
  assert.match(edge, /accepted_indices/);
  assert.match(edge, /acceptance_items_required/);
  assert.match(edge, /acceptance_items_incomplete/);
  assert.match(edge, /請先逐項確認全部交付項目，如有未完成項請按「留言」回饋/);
  assert.match(edge, /acceptedSet\.has\(index\)/);
  assert.match(edge, /payload_snapshot: signSnapshot/);
  assert.match(edge, /accepted_indices: acceptedIndices/);
  assert.match(edge, /signed_method: quote\.signed_method === "offline_upload" \? "offline_upload" : "online"/);
  assert.match(edge, /signed_upload_doc: signedUploadDoc/);
});
check('Edge：改版與作廢／補章流程回歸契約維持', () => {
  assert.match(edge, /Promise<\{ archived: boolean; error\?: string \}>/);
  assert.match(edge, /error: `storage_upload_failed:/);
  assert.match(edge, /error: `doc_insert_failed:/);
  assert.match(edge, /archive_failed/);
  assert.match(edge, /if \(kind === "acceptance"\) fail\(409, "invalid_state", "驗收單不可更改關聯專案"\)/);
  assert.match(edge, /select\("id, file_name, created_at, storage_path"\)/);
  assert.match(edge, /const acceptanceMarker = kind === "acceptance"/);
  assert.match(edge, /patchQuote\(admin, kind, quote\.id, \{ status: "sent" \}\)/);
  assert.match(edge, /patchQuote\(admin, kind, quote\.id, \{ status: "completed" \}\)/);
  assert.match(edge, /isSystemDevProjectType/);
});

console.log('前端元件與入口靜態契約');
const preview = read('src/components/tools-center/quote-acceptance/AcceptancePreview.tsx');
const builder = read('src/components/tools-center/quote-acceptance/AcceptanceBuilder.tsx');
const uploadDialog = read('src/components/tools-center/quote-acceptance/AcceptanceUploadDialog.tsx');
const card = read('src/components/quotation/ProjectAcceptanceSummaryCard.tsx');
const drawer = read('src/components/tools-center/quote-acceptance/AcceptanceDraftDrawer.tsx');
const publicPage = read('src/components/tools-center/quote-public/QuotePublicPage.tsx');
const lifecycle = read('src/components/tools-center/quote-shared/QuoteLifecyclePanel.tsx');
const detailDrawer = read('src/components/tools-center/quote-esign/QuoteEsignDetailDrawer.tsx');
const splitPreview = read('src/components/quotation/SplitDrawerPreview.tsx');
const pitching = read('src/components/quotation/PitchingModule.tsx');

check('Preview：實拍兩頁格式元素、三種勾選模式與分頁保護', () => {
  assert.match(preview, /Project Acceptance Form/);
  assert.match(preview, /項目完工與交付確認單/);
  assert.match(preview, /服務提供方/);
  assert.match(preview, /完整交付日期/);
  assert.match(preview, /交付項目確認（請客戶逐項勾選確認）/);
  assert.match(preview, /CHINESE_NUMERALS\[index \+ 1\]/);
  assert.match(preview, /交付保用期與維護說明/);
  assert.match(preview, /開發尾款支付說明/);
  assert.match(preview, /客戶簽署確認/);
  assert.match(preview, /For and on behalf of/);
  assert.match(preview, /\[✓\]/);
  assert.match(preview, /\[  \]/);
  assert.match(preview, /'interactive'/);
  assert.match(preview, /data-pdf-header/);
  assert.match(preview, /data-pdf-body/);
  assert.match(preview, /data-pdf-block/);
  assert.match(preview, /breakInside: 'avoid'/);
  assert.match(preview, /公司蓋章欄/);
  assert.match(preview, /bw-web-stamp\.png/);
});
check('Builder：新欄位、移除一鍵追加、照片簽回入口、左側即時預覽、兩層校驗與必填攔截', () => {
  for (const label of ['服務提供方', '客戶公司名稱', '聯絡人', '聯絡方式', '合約單號', '系統類型', '平台形式說明', '保用月數', '免費贈送月數', '合約期（年）', '月費繳付方式', '月費包含服務與技術支援', '開發尾款設定', '尾款比例', '自訂尾款金額', '自訂尾款說明文案', '客戶確認聲明']) {
    assert.equal(builder.includes(label), true, `Builder 缺少欄位/文案：${label}`);
  }
  assert.equal(builder.includes('一鍵追加'), false);
  assert.equal(builder.includes('buildFinalTestDeliveryItem'), false);
  assert.match(builder, /上傳客戶簽回照片/);
  assert.match(builder, /<AcceptanceUploadDialog/);
  assert.match(builder, /lockedAcceptanceId=\{acceptance\.id\}/);
  assert.match(builder, /aria-label=\{previewOpen \? '收起單據預覽' : '展開單據預覽'\}/);
  assert.match(builder, /previewOpen \? 'w-\[860px\]' : 'w-0'/);
  assert.match(builder, /transition-transform duration-500/);
  assert.equal(builder.includes('opacity-0'), false);
  assert.match(builder, /style=\{\{ boxShadow: 'none' \}\}/);
  assert.match(splitPreview, /style=\{\{ boxShadow: 'none' \}\}/);
  assert.equal(splitPreview.includes('opacity-0'), false);
  assert.match(builder, /單據預覽面板/);
  assert.match(builder, /即時同步/);
  assert.match(builder, /style=\{\{ width: 794 \}\}/);
  assert.match(builder, /setPreviewOpen\(\(open\) => !open\)/);
  assert.match(builder, /ensureIssueValid\(\)/);
  assert.match(builder, /validateAcceptanceForIssue\(previewForm\)/);
  assert.match(builder, /validateAcceptanceForIssue\(form, \{ stage: 'draft', projectId: acceptance\.projectId \}\)/);
  assert.match(builder, /issueAttempted && issueErrors\.length > 0/);
  assert.match(builder, /issueWarnings\.length > 0/);
  assert.match(builder, /if \(!ensureIssueValid\(\)\) return;/);
  assert.match(builder, /if \(!ensureIssueValid\(\)\) \{\s*throw new Error/);
  assert.match(builder, /setForm\(\(prev\) => mergeResyncedAcceptance\(prev, source\.form\)\)/);
  assert.match(builder, /onUploaded=\{\(\) => \{\s*setMeta\(\(prev\) => \(\{ \.\.\.prev, status: 'completed' \}\)\);/);
  assert.match(builder, /checkboxMode=\{status === 'customer_signed' \|\| status === 'completed' \? 'checked' : 'blank'\}/);
});
check('Photo Upload Dialog：只收照片、拖放多選、縮圖排序、多圖轉 PDF、addDoc 與 staff_attach_signed_upload', () => {
  assert.match(uploadDialog, /上傳驗收照片/);
  assert.match(uploadDialog, /只歸檔到項目文件/);
  assert.match(uploadDialog, /綁定驗收單並標記完成/);
  assert.match(uploadDialog, /只接受 JPG、PNG、WebP 照片/);
  assert.match(uploadDialog, /accept="\.jpg,\.jpeg,\.png,\.webp,image\/jpeg,image\/png,image\/webp"/);
  assert.match(uploadDialog, /onDrop=/);
  assert.match(uploadDialog, /multiple/);
  assert.match(uploadDialog, /previews\[index\]/);
  assert.match(uploadDialog, /moveFile\(index, -1\)/);
  assert.match(uploadDialog, /prepareAcceptanceUploadFile\(files\)/);
  assert.match(uploadDialog, /docTypeId: ACCEPTANCE_DOC_TYPE_ID/);
  assert.match(uploadDialog, /expiryDate: null/);
  assert.match(uploadDialog, /action: 'staff_attach_signed_upload'/);
  assert.match(uploadDialog, /quote_id: targetId/);
  assert.match(uploadDialog, /doc_id: docId/);
  assert.match(uploadDialog, /document_date: documentDate/);
  assert.match(uploadDialog, /await docs\.deleteDoc\(docId\)/);
});
check('SummaryCard：上傳文件解析、上傳驗收照片、刪除草稿、簽署台抽屜入口、合併未引用檔案', () => {
  assert.match(card, /上傳文件解析/);
  assert.match(card, /text-indigo-700[\s\S]*?hover:bg-indigo-50/);
  assert.match(card, /上傳驗收照片/);
  assert.match(card, /<AcceptanceParseDialog/);
  assert.match(card, /onOpenSign\?\.\(item\)/);
  assert.match(card, /setDeletingDraft\(item\)/);
  assert.match(card, /state\.deleteAcceptance\(target\.id\)/);
  assert.match(card, /item\.status === 'draft'/);
  assert.match(card, /<AcceptanceUploadDialog/);
  assert.match(card, /doc\.docTypeId === ACCEPTANCE_DOC_TYPE_ID && !referenced\.has\(doc\.id\)/);
  assert.match(card, /signedUploadDocId/);
  assert.match(card, /已上傳檔案/);
  assert.match(card, /線下簽回/);
  assert.match(card, /簽回檔/);
  assert.match(card, /href=\{uploadedDoc\.fileUrl\}/);
  assert.match(card, /docs\.deleteDoc\(deleting\.id\)/);
});
check('Drawer 與 LifecyclePanel：抽屜直開、離屏預覽、已上傳完成提示與連結', () => {
  assert.match(drawer, /<AcceptanceBuilder/);
  assert.match(drawer, /正在載入驗收單/);
  assert.match(lifecycle, /已透過線下上傳簽回件完成驗收/);
  assert.match(lifecycle, /offlineUploaded/);
  assert.match(lifecycle, /signed_upload_doc/);
  assert.match(lifecycle, /onContext\?\.\(fresh\)/);
  assert.match(detailDrawer, /acceptanceCheckboxMode/);
  assert.match(detailDrawer, /checkboxMode=\{acceptanceCheckboxMode\}/);
  assert.match(detailDrawer, /useFirstRunHint/);
  assert.match(detailDrawer, /showIntroHint/);
  assert.match(detailDrawer, /單據預覽面板/);
  assert.match(detailDrawer, /setShowPreview/);
  assert.match(detailDrawer, /style=\{\{ boxShadow: 'none' \}\}/);
});
check('PitchingModule：僅 canUseAcceptance 顯示上傳驗收照片按鈕、命令面板與簽署台抽屜', () => {
  assert.match(pitching, /const canUseAcceptance = canOpenAcceptanceEntry\(moduleId, \{ status: draft\.status \}\)/);
  assert.match(pitching, /\{canUseAcceptance && \(\s*<button[\s\S]*?開驗收單/);
  assert.match(pitching, /\{canUseAcceptance && \(\s*<button[\s\S]*?上傳驗收照片/);
  assert.match(pitching, /id: 'upload-acceptance'/);
  assert.match(pitching, /<AcceptanceUploadDialog/);
  assert.match(pitching, /open=\{acceptanceUploadOpen\}/);
  assert.match(pitching, /onOpenSign=\{\(acceptance\) => setAcceptanceSigning\(acceptance\)\}/);
  assert.match(pitching, /<QuoteEsignDetailDrawer/);
  assert.match(pitching, /kind="acceptance"/);
  assert.match(pitching, /showIntroHint/);
});
const parseDialog = read('src/components/tools-center/quote-acceptance/AcceptanceParseDialog.tsx');
const acceptanceImportLib = read('src/lib/acceptanceImport.ts');
const quoteStudioEdge = read('supabase/functions/quote-studio/index.ts');
const firstRunHint = read('src/hooks/useFirstRunHint.ts');
check('文件解析：獨立對話框、AI 解析 action、未部署時退回通用解析、確認後才建立新草稿', () => {
  assert.match(acceptanceImportLib, /acceptance_import_file/);
  assert.match(acceptanceImportLib, /action: 'web_import_file'/);
  assert.match(acceptanceImportLib, /code\?: string \}\)\?\.code !== 'unknown_action'/);
  assert.match(acceptanceImportLib, /MAX_IMPORT_BYTES = 15 \* 1024 \* 1024/);
  assert.match(acceptanceImportLib, /IMPORT_BUCKET = 'quote-imports'/);
  assert.match(acceptanceImportLib, /\.remove\(\[path\]\)/);
  assert.match(acceptanceImportLib, /buildAcceptanceFormFromImport/);
  assert.match(acceptanceImportLib, /draft\.items\.map/);
  assert.match(acceptanceImportLib, /warrantyStartDate/);
  assert.match(parseDialog, /<AcceptanceParseDialog|aria-label="上傳文件解析"/);
  assert.match(parseDialog, /uploadAndParseAcceptanceFile\(file\)/);
  assert.match(parseDialog, /accept="\.pdf,\.jpg,\.jpeg,\.png,\.webp/);
  assert.match(parseDialog, /建立草稿並開啟/);
  assert.match(parseDialog, /stage === 'review'/);
  assert.match(parseDialog, /onCreate\(finalForm\)/);
  assert.match(parseDialog, /只想歸檔已簽回的照片，請用「上傳驗收照片」/);
  assert.match(quoteStudioEdge, /"acceptance_import_file"/);
  assert.match(quoteStudioEdge, /ACCEPTANCE_IMPORT_PROMPT/);
  assert.match(quoteStudioEdge, /async function handleAcceptanceImportFile/);
  assert.match(quoteStudioEdge, /warranty_months/);
  assert.match(quoteStudioEdge, /delivery_date: asIsoDate\(data\.delivery_date\)/);
});
check('首次提示：依登入用戶分開記錄、手動按鈕或 X 才寫入、不自動消失', () => {
  assert.match(firstRunHint, /STORAGE_PREFIX = 'mps:first-run-hint:v1'/);
  assert.match(firstRunHint, /useApp\(\)/);
  assert.match(firstRunHint, /window\.localStorage\.setItem\(key, '1'\)/);
  assert.match(firstRunHint, /visible: enabled && !dismissed/);
  assert.match(firstRunHint, /return \{\s*visible: enabled && !dismissed,\s*dismiss,/);
  assert.match(detailDrawer, /useFirstRunHint\('sign-drawer-intro', showIntroHint\)/);
  assert.match(detailDrawer, /onClick=\{introHint\.dismiss\}[\s\S]*知道了/);
  assert.match(detailDrawer, /aria-label="關閉簽署台提示"/);
  assert.equal(detailDrawer.includes('setTimeout'), false);
  assert.match(detailDrawer, /aria-label="單據預覽面板"/);
  assert.match(detailDrawer, /right-\[calc\(100%\+18px\)\]/);
});
check('公開簽署頁：互動勾選、未勾選全部攔截、傳 accepted_indices、簽後提示與打勾', () => {
  assert.match(publicPage, /checkboxMode=\{acceptanceCheckboxMode\}/);
  assert.match(publicPage, /onToggleItem=\{status === 'sent' \? toggleAcceptanceItem : undefined\}/);
  assert.match(publicPage, /請先逐項確認全部交付項目，如有未完成項請按「留言」回饋/);
  assert.match(publicPage, /accepted_indices: acceptedIndices/);
  assert.match(publicPage, /已逐項勾選確認 \{acceptedIndices\.length\} \/ \{acceptanceDto\.items\.length\} 項交付項目/);
  assert.match(publicPage, /已收到您逐項確認全部交付項目並完成簽署；我們將補蓋公司章後回傳正式驗收單。/);
  assert.match(publicPage, /驗收單已完成簽署並存檔/);
  assert.match(publicPage, /status === 'sent' \? 'interactive' : status === 'customer_signed' \|\| status === 'completed' \? 'checked' : 'blank'/);
});
check('Hook：同步來源讀取客戶主檔 company_name/contact_person/phone/email 與 handover_date', () => {
  const hook = read('src/hooks/useProjectAcceptances.ts');
  assert.match(hook, /handover_date,client_id/);
  assert.match(hook, /from\('quotation_client_list'\)/);
  assert.match(hook, /company_name_zh,company_name_en,contact_person,phone,email/);
  assert.match(hook, /const deliveryDate = options\.deliveryDate \|\| project\.handoverDate \|\| undefined/);
  assert.match(hook, /clientRecord,/);
});
check('Hook：載入被頁面切換／逾時 abort 時不顯示原始 AbortError，會自動重試一次並清理卸載請求', () => {
  const hook = read('src/hooks/useProjectAcceptances.ts');
  assert.match(hook, /import \{ isAbortError \} from '@\/lib\/queryCache'/);
  assert.match(hook, /if \(isAbortError\(err\)\) \{/);
  assert.match(hook, /for \(let attempt = 0; attempt < 2; attempt \+= 1\)/);
  assert.match(hook, /await new Promise\(\(resolve\) => setTimeout\(resolve, 350\)\)/);
  assert.match(hook, /載入逾時，請稍後重試/);
  assert.match(hook, /seqRef\.current \+= 1;/);
  assert.equal(hook.includes('setError(errorMessage(err))'), true);
  assert.equal(/setError\(errorMessage\(err\)\)[\s\S]*AbortError/.test(hook), false);
});
check('通知信回歸：驗收單字眼、錯誤文案與版本化歸檔行為不變', () => {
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
  assert.match(publicPage, /link_expired: '文件已過期，請聯繫專員更新'/);
  assert.match(publicPage, /link_void: '此文件已作廢，請聯繫專員'/);
  const fileName = 'BWTAcceptance-客戶-官網 (stamped).pdf';
  const v1Doc = { id: 'doc-v1', file_name: fileName, created_at: '2026-12-25T10:00:00.000Z' };
  const v2Doc = { id: 'doc-v2', file_name: fileName, created_at: '2026-12-25T11:00:00.000Z' };
  const v2CompletedAt = '2026-12-25T10:30:00.000Z';
  assert.equal(findActiveArchiveDoc([v1Doc], fileName, v2CompletedAt), null);
  assert.equal(findActiveArchiveDoc([v1Doc, v2Doc], fileName, v2CompletedAt)?.id, 'doc-v2');
  assert.equal(findActiveArchiveDoc([v1Doc], fileName, null)?.id, 'doc-v1');
  assert.equal(isSystemDevProjectType({ section: 'system-dev', code: 'custom' }), true);
  assert.equal(isSystemDevProjectType({ section: 'quotation', code: 'bwt_web' }), true);
  assert.equal(isSystemDevProjectType({ section: 'quotation', code: 'bwl_event' }), false);
  assert.equal(isSystemDevProjectType(null), false);
});
check('v1.0 資料完整性加固契約仍保留', () => {
  assert.match(hardeningMigration, /CREATE OR REPLACE FUNCTION public\.project_acceptances_guard_issued\(\)/);
  assert.match(hardeningMigration, /NEW\.project_id IS DISTINCT FROM OLD\.project_id/);
  assert.match(hardeningMigration, /NEW\.acceptance_no IS DISTINCT FROM OLD\.acceptance_no/);
  assert.match(hardeningMigration, /NEW\.show_amount IS DISTINCT FROM OLD\.show_amount/);
  assert.match(hardeningMigration, /WITH CHECK \(status = 'draft' AND version = 1 AND supersedes_id IS NULL\)/);
  assert.match(hardeningMigration, /USING \(status = 'draft'\)\s*WITH CHECK \(status = 'draft'\)/);
});

console.log(`\n全部 ${passed} 項通過`);
