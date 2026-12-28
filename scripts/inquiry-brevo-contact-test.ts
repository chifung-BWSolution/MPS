import assert from 'node:assert/strict';
import {
  brevoContactFromAnswers,
  brevoListForBwInquiry,
  brevoPhone,
} from '../supabase/functions/_shared/inquiry-brevo-contact.ts';

function list(formName: string, websiteName: string) {
  return brevoListForBwInquiry(formName, websiteName).code;
}

assert.equal(list('BW Furniture & Interior Design 辦公室傢俬及設計報價', 'BW Furniture 辦公室傢俬'), 'BWF');
assert.equal(list('HK Furniture Design 香港家設計 - 傢俬訂造度尺', 'HK Design Home 香港家訂造傢俬中心'), 'BWF');
assert.equal(list('BW Furniture & Interior Design 辦公室傢俬及設計報價', 'BW Office 辦公室傢俬設計'), 'BWF');
assert.equal(list('商業設計及工程 - Beauty & Fashion 網上報價', 'HK Design Home 香港家訂造傢俬中心'), 'BWA');
assert.equal(list('商業及社區設計工程 - BW Design and Build 網上報價', 'BW Clinic Interiors 診所設計工程'), 'BWA');
assert.equal(list('Dismantle & Build 商業清拆還原 + 樓宇檢驗 - 網上報價', 'Dismantle 360 清拆工程'), 'BWA');
assert.equal(list('商業及社區設計工程 - BW Design and Build 網上報價', 'Food Channels Consulting 開餐廳顧問'), 'BWA');
assert.equal(list('BW Event 360 網上報價系統', 'BW Event 360 專業活動策劃'), 'BWL');
assert.equal(list('BW Gifts 企業禮品 - 網上報價查詢', 'BW Gifts 企業禮品'), 'BWL');
assert.equal(list('BW System 中小企系統 - 網上報價', 'BW System 中小企業系統開發中心'), 'BWT');
assert.equal(list('BW Design Centre 品牌設計升級 - 網上報價', 'HK Web Design 香港品牌及網頁設計情報'), 'BWT');
assert.equal(list('BW Network 香港商業科技系統中心', 'BW Networks Design 商業科技系統中心'), 'BWT');
assert.equal(brevoListForBwInquiry('BW Event 360 網上報價系統', 'BW Event 360').listId, 4);
assert.equal(brevoListForBwInquiry('診所設計', 'BW Clinic').listId, 5);
assert.equal(brevoListForBwInquiry('中小企系統', 'BW System').listId, 6);
assert.equal(brevoListForBwInquiry('辦公室傢俬', 'BW Furniture').listId, 7);

assert.equal(brevoPhone('6182 7009'), '85261827009');
assert.equal(brevoPhone('+852 9266 8798'), '85292668798');
assert.equal(brevoPhone(''), '');

const contact = brevoContactFromAnswers([
  { label: '姓名', value: '陳大文', fieldType: 'text' },
  { label: '電郵', value: 'ada@example.com', fieldType: 'email' },
  { label: '聯絡電話', value: '9123 4567', fieldType: 'phone' },
  { label: '公司名稱', value: '某公司', fieldType: 'text' },
]);
assert.deepEqual(contact, { email: 'ada@example.com', firstName: '陳大文', sms: '85291234567' });

const missing = brevoContactFromAnswers([{ label: '公司名稱', value: '某公司', fieldType: 'text' }]);
assert.equal(missing.email, '');
assert.equal(missing.sms, '');

const phoneOnly = brevoContactFromAnswers([
  { label: '姓名', value: '陳大文', fieldType: 'text' },
  { label: '聯絡電話', value: '9123 4567', fieldType: 'phone' },
]);
assert.equal(phoneOnly.email, '');
assert.equal(phoneOnly.sms, '85291234567');

console.log('inquiry brevo contact tests passed');
