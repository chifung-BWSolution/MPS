import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const page = read('src/components/website/FormSettingsPage.tsx');
assert.match(page, /FormBuildTutorialDialog/);
assert.match(page, /CircleHelp size=\{16\} \/> 教學/);
assert.match(page, /setTutorialOpen\(true\)/);
assert.ok(page.indexOf('教學') < page.indexOf('新增表格'));

const dialog = read('src/components/website/FormBuildTutorialDialog.tsx');
assert.match(dialog, /<DialogTitle>教學<\/DialogTitle>/);
assert.match(dialog, /新增表格/);
assert.match(dialog, /選項，一行一個|一行一個/);
assert.match(dialog, /發佈連結/);
assert.match(dialog, /Event GoGo 活動查詢/);
assert.match(dialog, /選了才出現下一題/);
assert.match(dialog, /w-\[min\(960px,96vw\)\]/);
assert.match(dialog, /按一下圖片可以放大/);
assert.match(dialog, /aria-label=\{`放大：\$\{step\.title\}`\}/);
assert.match(dialog, /關閉放大圖片/);
assert.match(dialog, /pointer-events-auto/);
assert.match(dialog, /event\.target === event\.currentTarget/);
assert.match(dialog, /zoomedRef/);
assert.match(dialog, /onPointerDownOutside/);
assert.match(dialog, /if \(!next && zoomedRef\.current\)/);
assert.match(dialog, /onEscapeKeyDown/);
assert.match(dialog, /右上角 X/);
assert.match(dialog, /複製表格/);
assert.match(dialog, /確認複製/);
assert.match(dialog, /未收過回覆的表可以整張刪除/);
assert.match(dialog, /「複製」/);
assert.match(dialog, /「刪除」/);
for (const file of [
  '01-list.png',
  '02-fields.png',
  '03-options.png',
  '04-settings.png',
  '05-notify.png',
  '06-asana.png',
  '07-links.png',
  '08-preview.png',
]) {
  assert.match(dialog, new RegExp(`/images/form-tutorial/${file.replace('.', '\\.')}`));
  assert.ok(existsSync(join(root, 'public/images/form-tutorial', file)), file);
}

const migration = read('supabase/migrations/20261224143000_eventgogo_inquiry_form.sql');
assert.match(migration, /Event GoGo 活動查詢/);
assert.match(migration, /ws_1797570222545/);
assert.match(migration, /eventgogo-inquiry-/);
assert.match(migration, /機構類型/);
assert.match(migration, /QR code 入場簽到/);
assert.match(migration, /現場及策劃服務/);

console.log('form build tutorial: ok');
