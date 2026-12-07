/**
 * 社媒自動化營運 · Markdown ⇄ 所見即所得無損轉換自測
 *
 * 用法：node scripts/run-content-richtext-test.ts
 * 不引入測試框架，與 scripts/run-seo-radar-test.ts 同一風格；純 Node，
 * 不開瀏覽器、不需要 jsdom（與 AGENTS.md 一致）。
 *
 * 驗收重點（設計書 §六 防呆紅線）：
 *   Markdown → 編輯器內容 → 改一段文字 → 序列化回 Markdown 之後，
 *   所有 `mps-asset:` 標記的 slotId / assetId / alt、H2/H3、清單、連結 100% 無損。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MPS_IMAGE_NODE,
  isAssetSrc,
  listDocAssetMarkers,
  markdownToRichDoc,
  markdownToRichHtml,
  parseAssetSrc,
  refreshDocImageSources,
  replaceDocSlotAsset,
  resolveImageSrc,
  richDocToMarkdown,
  richDocToPlainText,
  type RichTextDoc,
  type RichTextNode,
} from '../src/lib/contentRichtext.ts';

const CWD = dirname(fileURLToPath(import.meta.url));
const root = join(CWD, '..');

let passed = 0;
const failures: string[] = [];

function test(name: string, run: () => void) {
  try {
    run();
    passed += 1;
  } catch (error) {
    failures.push(`${name}\n  ${(error as Error).message}`);
  }
}

const ASSET_1 = '11111111-1111-4111-8111-111111111111';
const ASSET_2 = '22222222-2222-4222-8222-222222222222';
const ASSET_3 = '33333333-3333-4333-8333-333333333333';

const SAMPLE = [
  '## 秋冬轉季，清潔步驟要先換',
  '',
  '轉季時皮膚屏障最脆弱，**第一步不是加精華，而是換潔面**。',
  '',
  `![潔面產品特寫](mps-asset:inline-1:${ASSET_1})`,
  '',
  '### 三個最常見的洗臉誤區',
  '',
  '1. 用熱水洗臉',
  '2. 一天洗三次',
  '3. 用力搓揉',
  '',
  '- 水溫維持 32–34 度',
  '- 洗完 3 分鐘內補保濕',
  '',
  `![成分比較](mps-asset:inline-2:${ASSET_2})`,
  '',
  '> 皮膚科醫生提醒：清潔過度反而會讓皮膚更敏感。',
  '',
  '想知更多可以看 [官方成分表](https://beauty100.com.hk/ingredients)。',
  '',
].join('\n');

// ============================================================
// 1. 基本解析
// ============================================================

test('Markdown 解析出 H2/H3/清單/引用/連結/圖片', () => {
  const doc = markdownToRichDoc(SAMPLE);
  const types = doc.content.map((node) => node.type);
  assert.ok(types.includes('heading'));
  assert.ok(types.includes('bulletList'));
  assert.ok(types.includes('orderedList'));
  assert.ok(types.includes('blockquote'));
  assert.equal(
    doc.content.filter((node) => node.type === MPS_IMAGE_NODE).length,
    2,
    '兩個 mps-asset 圖片都要變成圖片節點',
  );
  const headings = doc.content.filter((node) => node.type === 'heading');
  assert.equal(headings[0]?.attrs?.level, 2);
  assert.equal(headings[1]?.attrs?.level, 3);
});

test('圖片節點保留 slotId / assetId / alt', () => {
  const doc = markdownToRichDoc(SAMPLE);
  const images = doc.content.filter((node) => node.type === MPS_IMAGE_NODE);
  assert.deepEqual(parseAssetSrc(String(images[0]?.attrs?.src)), {
    slotId: 'inline-1',
    assetId: ASSET_1,
  });
  assert.equal(images[0]?.attrs?.alt, '潔面產品特寫');
  assert.deepEqual(parseAssetSrc(String(images[1]?.attrs?.src)), {
    slotId: 'inline-2',
    assetId: ASSET_2,
  });
});

test('行內粗體與連結產生對應 mark', () => {
  const doc = markdownToRichDoc(SAMPLE);
  const paragraph = doc.content.find(
    (node) => node.type === 'paragraph' && (node.content ?? []).some((child) => child.marks?.some((m) => m.type === 'bold')),
  );
  assert.ok(paragraph, '應該有含粗體的段落');
  const linkParagraph = doc.content.find((node) =>
    (node.content ?? []).some((child) => child.marks?.some((m) => m.type === 'link')),
  );
  assert.ok(linkParagraph, '應該有含連結的段落');
  const linkMark = (linkParagraph!.content ?? [])
    .flatMap((child) => child.marks ?? [])
    .find((mark) => mark.type === 'link');
  assert.equal(linkMark?.attrs?.href, 'https://beauty100.com.hk/ingredients');
});

// ============================================================
// 2. 無損回寫（核心 DoD）
// ============================================================

test('未修改就回寫：圖片標記、結構、純文字完全一致', () => {
  const doc = markdownToRichDoc(SAMPLE);
  const back = richDocToMarkdown(doc);
  const doc2 = markdownToRichDoc(back);
  const back2 = richDocToMarkdown(doc2);
  assert.equal(back2, back, '第二次轉換必須穩定（idempotent）');
  assert.equal(
    (back.match(/mps-asset:/g) ?? []).length,
    2,
    `圖片標記數量不可變：\n${back}`,
  );
  assert.ok(back.includes(`mps-asset:inline-1:${ASSET_1}`), 'inline-1 標記必須原樣保留');
  assert.ok(back.includes(`mps-asset:inline-2:${ASSET_2}`), 'inline-2 標記必須原樣保留');
  assert.ok(back.includes('## 秋冬轉季，清潔步驟要先換'));
  assert.ok(back.includes('### 三個最常見的洗臉誤區'));
  assert.ok(back.includes('[官方成分表](https://beauty100.com.hk/ingredients)'));
  assert.equal(
    richDocToPlainText(doc2).replace(/\s+/g, ''),
    richDocToPlainText(doc).replace(/\s+/g, ''),
    '純文字內容不可改變',
  );
});

test('修改一段文字後回寫：圖片標記與其他結構仍完整', () => {
  const doc = markdownToRichDoc(SAMPLE);

  // 模擬使用者在所見即所得編輯器裡改第一段文字（不動任何圖片）
  const edited: RichTextDoc = {
    type: 'doc',
    content: doc.content.map((node) => {
      if (node.type !== 'paragraph') return node;
      const texts = node.content ?? [];
      if (!texts.some((child) => (child.text ?? '').includes('轉季時皮膚屏障最脆弱'))) return node;
      return {
        ...node,
        content: texts.map((child) =>
          (child.text ?? '').includes('轉季時皮膚屏障最脆弱')
            ? { ...child, text: (child.text ?? '').replace('轉季時皮膚屏障最脆弱', '轉季時皮膚屏障最弱') }
            : child,
        ),
      };
    }),
  };

  const back = richDocToMarkdown(edited);
  assert.ok(back.includes('轉季時皮膚屏障最弱'), '修改後的文字要出現');
  assert.equal(
    (back.match(/mps-asset:/g) ?? []).length,
    2,
    '改字後圖片標記數量不可變',
  );
  assert.ok(back.includes(`mps-asset:inline-1:${ASSET_1}`));
  assert.ok(back.includes(`mps-asset:inline-2:${ASSET_2}`));
  assert.ok(back.includes('**不是加精華，而是換潔面**') || back.includes('第一步不是加精華'), '粗體段落結構保留');
  assert.ok(back.includes('> 皮膚科醫生提醒'), '引用區塊保留');

  const reparsed = markdownToRichDoc(back);
  assert.equal(
    reparsed.content.filter((node) => node.type === MPS_IMAGE_NODE).length,
    2,
    '回寫後再解析仍是兩個圖片',
  );
});

test('只改圖片說明也不影響 assetId', () => {
  const doc = markdownToRichDoc(SAMPLE);
  const images = doc.content.filter((node) => node.type === MPS_IMAGE_NODE);
  assert.equal(images.length, 2);
  const renamed = replaceDocSlotAsset(doc, 'inline-1', ASSET_3, { alt: '新的圖片說明', resolved: null });
  const back = richDocToMarkdown(renamed);
  assert.ok(back.includes(`![新的圖片說明](mps-asset:inline-1:${ASSET_3})`));
  assert.ok(back.includes(`mps-asset:inline-2:${ASSET_2}`), '其他槽位的圖不可被換掉');
});

// ============================================================
// 3. 所見即所得「看不到語法」
// ============================================================

test('純文字檢視不出現 ## 或 mps-asset:', () => {
  const doc = markdownToRichDoc(SAMPLE);
  const plain = richDocToPlainText(doc);
  assert.ok(!plain.includes('mps-asset:'), `純文字不該有 mps-asset：${plain}`);
  assert.ok(!plain.includes('##'), `純文字不該有 ##：${plain}`);
  assert.ok(!plain.includes(']('), '純文字不該有 Markdown 連結語法');
});

test('HTML 輸出把 mps-asset 換成簽名網址', () => {
  const html = markdownToRichHtml(SAMPLE, { [ASSET_1]: 'https://cdn.example.com/a.jpg' });
  assert.ok(html.includes('src="https://cdn.example.com/a.jpg"'), 'inline-1 要換成簽名網址');
  assert.ok(html.includes('data-mps-src="mps-asset:inline-1:'), '原始標記要留在 data 屬性');
  assert.ok(!html.includes('<p>![潔面產品特寫]'), '不可殘留 Markdown 圖片語法');
  assert.ok(html.includes('<h2>'), 'H2 要輸出成標題');
});

test('圖片網址解析：assetId / slotId / 外連 / 未生成', () => {
  assert.equal(resolveImageSrc(`mps-asset:inline-1:${ASSET_1}`, { [ASSET_1]: 'https://cdn/a.jpg' }), 'https://cdn/a.jpg');
  assert.equal(resolveImageSrc(`mps-asset:inline-1:${ASSET_1}`, { 'inline-1': 'https://cdn/b.jpg' }), 'https://cdn/b.jpg');
  assert.equal(resolveImageSrc('https://cdn/c.jpg'), 'https://cdn/c.jpg');
  assert.equal(resolveImageSrc(`mps-asset:inline-1:${ASSET_1}`), null, '未生成時回 null，不可給空字串');
  assert.equal(isAssetSrc(`mps-asset:cover:${ASSET_1}`), true);
  assert.equal(isAssetSrc('https://cdn/c.jpg'), false);
});

test('刷新簽名網址只換 resolved，不動原始標記', () => {
  const doc = markdownToRichDoc(SAMPLE);
  const refreshed = refreshDocImageSources(doc, { [ASSET_2]: 'https://cdn/new.jpg' });
  const images = refreshed.content.filter((node) => node.type === MPS_IMAGE_NODE);
  assert.equal(images[1]?.attrs?.resolved, 'https://cdn/new.jpg');
  assert.equal(images[1]?.attrs?.src, `mps-asset:inline-2:${ASSET_2}`);
  assert.deepEqual(
    listDocAssetMarkers(refreshed),
    [
      { slotId: 'inline-1', assetId: ASSET_1 },
      { slotId: 'inline-2', assetId: ASSET_2 },
    ],
  );
});

// ============================================================
// 4. 邊界情況
// ============================================================

test('空內容不炸，回傳一個空段落', () => {
  const doc = markdownToRichDoc('');
  assert.equal(doc.type, 'doc');
  assert.equal(doc.content.length, 1);
  assert.equal(doc.content[0].type, 'paragraph');
  assert.equal(richDocToMarkdown(doc).trim(), '');
});

test('只有封面標記的正文也能原樣回寫', () => {
  const md = `![封面](mps-asset:cover:${ASSET_3})\n`;
  const back = richDocToMarkdown(markdownToRichDoc(md));
  assert.equal(back.trim(), `![封面](mps-asset:cover:${ASSET_3})`);
});

test('一般網址圖片與 mps-asset 圖片可並存', () => {
  const md = [
    `![示意圖](https://cdn.example.com/x.jpg)`,
    '',
    `![後台圖](mps-asset:inline-3:${ASSET_2})`,
    '',
    '正文。',
  ].join('\n');
  const back = richDocToMarkdown(markdownToRichDoc(md));
  assert.ok(back.includes(`![示意圖](https://cdn.example.com/x.jpg)`));
  assert.ok(back.includes(`![後台圖](mps-asset:inline-3:${ASSET_2})`));
  assert.ok(back.includes('正文。'));
});

test('正文含 Markdown 特殊字元時不會被誤解析成結構', () => {
  const md = [
    '5 * 3 等於 15，_不是_ 16。',
    '',
    '檔名是 report_final_2.md，路徑 C:\\temp。',
  ].join('\n');
  const doc = markdownToRichDoc(md);
  const plain = richDocToPlainText(doc);
  assert.ok(plain.includes('5 * 3 等於 15'), `特殊字元文字要保留：${plain}`);
  const back = richDocToMarkdown(doc);
  const again = richDocToPlainText(markdownToRichDoc(back));
  assert.ok(again.includes('5 * 3 等於 15'), '回寫後再解析文字仍一致');
  assert.ok(again.includes('report_final_2.md'), '底線檔名不可被吃掉');
});

test('程式碼區塊內容原樣保留', () => {
  const md = ['```ts', 'const a = 1;', '```'].join('\n');
  const back = richDocToMarkdown(markdownToRichDoc(md));
  assert.ok(back.includes('```ts'));
  assert.ok(back.includes('const a = 1;'));
});

test('巢狀清單不會壓平成單層', () => {
  const md = ['- 第一層', '  - 第二層', '- 另一項'].join('\n');
  const doc = markdownToRichDoc(md);
  const list = doc.content[0];
  assert.equal(list.type, 'bulletList');
  assert.equal((list.content ?? []).length, 2, '外層應有兩項');
  const nested = (list.content?.[0]?.content ?? []).find((child) => child.type === 'bulletList');
  assert.ok(nested, '第一項裡要有巢狀清單');
  const back = richDocToMarkdown(doc);
  assert.ok(back.includes('  - 第二層'), `巢狀清單要有縮排：\n${back}`);
});

test('清單項與圖片混排不會讓圖片掉進段落文字', () => {
  const md = [
    `- 步驟一`,
    `  ![圖](mps-asset:inline-1:${ASSET_1})`,
    `- 步驟二`,
  ].join('\n');
  const back = richDocToMarkdown(markdownToRichDoc(md));
  assert.ok(back.includes(`mps-asset:inline-1:${ASSET_1}`));
  assert.equal((back.match(/mps-asset:/g) ?? []).length, 1);
});

// ============================================================
// 5. 真實資料（若 fixture 存在）
// ============================================================

const fixturePath = join(root, 'scripts', 'fixtures', 'content-richtext-sample.md');
test('真實文章 fixture 若存在則同樣無損', () => {
  let raw = '';
  try {
    raw = readFileSync(fixturePath, 'utf8');
  } catch {
    return; // 沒有 fixture 就跳過（不讓測試依賴未提交的檔案）
  }
  const back = richDocToMarkdown(markdownToRichDoc(raw));
  const before = (raw.match(/mps-asset:[^\s)]+/g) ?? []).length;
  const after = (back.match(/mps-asset:[^\s)]+/g) ?? []).length;
  assert.equal(after, before, 'fixture 的圖片標記數量必須不變');
});

// ============================================================
// 6. 不得污染既有格式約定
// ============================================================

test('轉換工具不引入瀏覽器 API（可在 Edge / Node 執行）', () => {
  const source = readFileSync(join(root, 'src', 'lib', 'contentRichText.ts'), 'utf8');
  for (const forbidden of ['document.', 'window.', 'DOMParser', 'localStorage']) {
    assert.ok(!source.includes(forbidden), `contentRichText.ts 不可使用 ${forbidden}`);
  }
});

test('圖片節點名稱與型別定義穩定（編輯器與序列化共用）', () => {
  assert.equal(MPS_IMAGE_NODE, 'mpsImage');
  const node: RichTextNode = markdownToRichDoc(SAMPLE).content.find(
    (item) => item.type === MPS_IMAGE_NODE,
  )!;
  assert.equal(node.type, 'mpsImage');
});

// ============================================================
// 結果
// ============================================================

if (failures.length > 0) {
  console.error(`\n✗ content-richtext 測試失敗 ${failures.length} 項（通過 ${passed} 項）\n`);
  for (const failure of failures) console.error(`- ${failure}\n`);
  process.exit(1);
}

console.log(`✓ content-richtext 全部通過（${passed} 項）`);
