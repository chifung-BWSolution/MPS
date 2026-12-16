import assert from 'node:assert/strict';
import { formatInquiryAsanaTaskName } from '../supabase/functions/_shared/inquiry-asana-task-name.ts';

const lunch = formatInquiryAsanaTaskName({
  department: 'FC',
  formName: 'FC Catering + Lunch Box 餐飲到會+活動策劃網上查詢',
  answers: [
    { label: '姓名', value: '高先生' },
    { label: '聯絡電話', value: '61827009' },
    { label: '公司名稱', value: '中華書局油麻地分局' },
    { label: '有興趣了解的到會形式 (可選多於一項)', value: ['經濟飯盒 (正餐)'] },
  ],
});
assert.equal(lunch, 'FC Lunch Box - 高先生 6182 7009 中華書局油麻地分局');

const catering = formatInquiryAsanaTaskName({
  department: 'FC',
  formName: 'FC Catering + Lunch Box 餐飲到會+活動策劃網上查詢',
  answers: [
    { label: '姓名', value: 'Oscar wong' },
    { label: '聯絡電話', value: '9723 3371' },
    { label: '公司名稱', value: 'Toyeast Limited' },
    { label: '有興趣了解的到會形式 (可選多於一項)', value: '正餐 到會 (大盤)' },
  ],
});
assert.equal(catering, 'FC Catering - Oscar wong 9723 3371 Toyeast Limited');

const fcp = formatInquiryAsanaTaskName({
  department: 'FC',
  formName: 'Event + Catering 網上報價系統',
  answers: [
    { label: '姓名', value: '梁老師' },
    { label: '聯絡電話', value: '27040051' },
    { label: '公司名稱', value: '將軍澳官立中學' },
  ],
});
assert.equal(fcp, 'FCP - 梁老師 2704 0051 將軍澳官立中學');

const consulting = formatInquiryAsanaTaskName({
  department: 'FC',
  formName: 'Food Channels 餐廳開店策劃 - 預約與專業顧問會面',
  answers: [
    { label: '姓名', value: 'Gosen Wang' },
    { label: '聯絡電話', value: '63665333' },
    { label: '投資地區', value: '香港開店' },
  ],
});
assert.equal(consulting, 'FC Consulting Marketing - Gosen Wang 6366 5333 香港開店');

const bw = formatInquiryAsanaTaskName({
  department: 'BW',
  formName: '商業及社區設計工程 - BW Design and Build 網上報價',
  websiteName: 'BW Office',
  answers: [
    { label: '姓名', value: 'Chuck Lee' },
    { label: '聯絡電話', value: '65385939' },
    { label: '固網電話', value: '27547024' },
    { label: '公司名稱', value: 'Multi-Tech Engineering Limited' },
    { label: '設計及工程分類', value: '辦公室工程設計' },
    { label: '工程地點', value: '香港' },
  ],
});
assert.equal(bw, 'BW Chuck Lee 6538 5939 2754 7024 辦公室工程設計 Multi-Tech Engineering Limited 香港');
assert.equal(bw.includes('網上報價'), false);

const kitchen = formatInquiryAsanaTaskName({
  department: 'FC',
  formName: 'Food Kitchen 工程 - 網上報價系統',
  answers: [
    { label: '姓名', value: 'Franky Cheng' },
    { label: '聯絡電話', value: '61707827' },
    { label: '公司名稱', value: 'CHESTON ENGINEERING LIMITED' },
    { label: '設計及工程分類', value: '冷氣冷庫工程' },
  ],
});
assert.equal(kitchen, 'Franky Cheng 6170 7827 冷氣冷庫工程 CHESTON ENGINEERING LIMITED');

const event = formatInquiryAsanaTaskName({
  department: 'WP',
  formName: '企業品酒會 + 活動策劃 Event Services 網上報價查詢',
  answers: [
    { label: '姓名', value: 'Test Bis' },
    { label: '聯絡電話', value: '59335469' },
    { label: '公司名稱', value: 'Testing (Bis)' },
  ],
});
assert.equal(event, 'B2B event - Test Bis 5933 5469 Testing (Bis)');

const partner = formatInquiryAsanaTaskName({
  department: 'WP',
  formName: 'Wine Partner 葡萄酒伙伴計劃 - 參加品酒 + 說明會表格',
  answers: [
    { label: '姓名', value: 'Amy' },
    { label: '聯絡電話', value: '91234567' },
  ],
});
assert.equal(partner, 'Wine Partner - Amy 9123 4567');

const services = formatInquiryAsanaTaskName({
  department: 'WP',
  formName: 'Wine Passions Services 網上報價',
  answers: [
    { label: '姓名', value: 'Chris' },
    { label: '聯絡電話', value: '90001111' },
  ],
});
assert.equal(services, 'Wine Passions - Chris 9000 1111');

const artistHelper = formatInquiryAsanaTaskName({
  department: 'BW',
  formName: 'Wall Creative 香港藝術義工計劃',
  websiteName: 'Wall Design and Build 牆身設計工程',
  answers: [
    { label: '姓名', value: 'Joss Chau' },
    { label: '稱謂', value: '小姐' },
    { label: '聯絡電話', value: '61939002' },
    { label: '居住地區 (方便工作安排)', value: '旺角' },
  ],
});
assert.equal(artistHelper, 'Artist helper - Joss Chau 6193 9002');

const dismantle = formatInquiryAsanaTaskName({
  department: 'BW',
  formName: 'Dismantle & Build 商業清拆還原 + 樓宇檢驗 - 網上報價',
  websiteName: 'Dismantle 360 清拆工程',
  answers: [
    { label: '姓名', value: '黃' },
    { label: '稱謂', value: '太太' },
    { label: '公司名稱', value: '—' },
    { label: '聯絡電話', value: '61767313' },
    { label: '固網電話', value: '—' },
    { label: '商業工程分類', value: '餐飲店舖' },
    { label: '服務地區', value: '香港 Hong Kong Island' },
    { label: '工程地區', value: '上環' },
    { label: '工程地址', value: '—' },
    { label: '工程地盤大小(平方尺)', value: '1800呎' },
  ],
});
assert.equal(dismantle, '上環 Dismantle 黃太太 6176 7313 餐飲店舖 1800尺');

console.log('inquiry asana task names ok');
