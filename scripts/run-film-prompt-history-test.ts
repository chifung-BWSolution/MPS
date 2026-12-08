import assert from 'node:assert/strict';

import {
  FILM_PROMPT_HISTORY_NOTICE,
  storyboardHistoryDetail,
  storyboardHistoryTitle,
  videoHistoryDetail,
  videoHistoryTitle,
  voHistoryDetail,
  voHistoryTitle,
} from '../src/lib/filmPromptHistory.ts';

assert.equal(videoHistoryTitle('  雨天出門  ', '不會用到'), '雨天出門');
assert.equal(videoHistoryTitle('   ', '第一行\n第二行'), '第一行');
assert.equal(videoHistoryTitle('', ''), '未命名分鏡');
assert.equal(
  videoHistoryDetail({ durationSeconds: 60, aspectRatio: '9:16', visualStyle: '自然光' }),
  '60 秒 · 9:16 · 自然光',
);
assert.equal(storyboardHistoryTitle('  放工微醺  ', '不會用到'), '放工微醺');
assert.equal(storyboardHistoryTitle('', '中環酒吧放工短片'), '中環酒吧放工短片');
assert.equal(storyboardHistoryTitle('', ''), '未命名腳本分鏡');
assert.equal(
  storyboardHistoryDetail({
    durationSeconds: 30,
    aspectRatio: '9:16',
    narrativeType: 'commercial',
    moodPreset: 'hk_neon_night',
  }),
  '30 秒 · 9:16 · 商業宣傳 · 港風霓虹夜色',
);
assert.equal(voHistoryTitle('  \n今朝落雨。'), '今朝落雨。');
assert.equal(voHistoryTitle(''), '未命名旁白');
assert.equal(voHistoryDetail(''), '風格不指定');
assert.equal(voHistoryDetail('單人廣東話旁白。', '平靜好友'), '平靜好友');
assert.match(FILM_PROMPT_HISTORY_NOTICE, /自動存入歷史/);
assert.match(FILM_PROMPT_HISTORY_NOTICE, /不會自動裁剪/);

const long = '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十甲';
assert.equal(videoHistoryTitle(long, ''), `${Array.from(long).slice(0, 40).join('')}…`);

console.log('film prompt history tests passed');
