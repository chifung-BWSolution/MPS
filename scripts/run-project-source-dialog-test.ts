import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 「專案策劃」於 v4.0 退役：ProjectOverview / ProjectSourceDialog 已刪除，
 * 只保留 ProjectDetail（搬入 dashboard）。以下仍在線的 Vchannel 表單約定
 * 必須維持，避免這次導航整理誤刪影片頻道的既有行為。
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const vchannelSrc = read('src/components/video/VchannelFormModal.tsx');
assert.match(vchannelSrc, /頻道編號/);
assert.match(vchannelSrc, /內部名稱/);
assert.match(vchannelSrc, /公開頻道名稱/);
assert.match(vchannelSrc, /ChannelAccountPicker/);

const listSrc = read('src/components/video/VideoChannelsList.tsx');
assert.match(listSrc, /VchannelFormModal/);
assert.doesNotMatch(listSrc, /function ChannelForm/);

console.log('project source dialog (retired) / vchannel form: ok');
