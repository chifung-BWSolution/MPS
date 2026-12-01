import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const scripts = {
  codex: 'import-codex-logs.mjs',
  cursor: 'import-cursor-logs.mjs',
  opencode: 'import-command-logs.mjs',
};
const { values: args } = parseArgs({
  options: {
    sources: { type: 'string', default: 'codex,cursor,opencode' },
    'lookback-days': { type: 'string', default: '7' },
    'dry-run': { type: 'boolean' },
    help: { type: 'boolean' },
  },
});
if (args.help) {
  console.log('node scripts/sync-development-command-logs.mjs [--sources codex,cursor,opencode] [--lookback-days 7] [--dry-run]');
  process.exit(0);
}

const directory = dirname(fileURLToPath(import.meta.url));
const project = resolve(directory, '..');
const email = process.env.MPS_DEV_COMMAND_LOG_EMAIL?.trim();
const sources = [...new Set(args.sources.split(',').map(source => source.trim()))];
const lookback = Number(args['lookback-days']);
if (!email || !sources.every(source => Object.hasOwn(scripts, source)) || !Number.isSafeInteger(lookback) || lookback < 1 || lookback > 365) {
  console.error('請設定 MPS_DEV_COMMAND_LOG_EMAIL，並選擇有效來源及 1 至 365 天的回看日數。');
  process.exit(1);
}
if (!args['dry-run'] && ['URL', 'APIKEY', 'SECRET'].some(key => !process.env['MPS_DEV_COMMAND_LOG_' + key])) {
  console.error('請設定 MPS_DEV_COMMAND_LOG_URL、MPS_DEV_COMMAND_LOG_APIKEY 及 MPS_DEV_COMMAND_LOG_SECRET。');
  process.exit(1);
}

const hkToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', dateStyle: 'short' }).format(new Date());
const today = Date.parse(hkToday);
const day = 86_400_000;
const since = new Date(today - day * lookback).toISOString().slice(0, 10);
const until = new Date(today - day).toISOString().slice(0, 10);
const failures = [];
for (const source of sources) {
  console.log(source + ' · 香港日期 ' + since + ' 至 ' + until);
  const child = spawnSync(process.execPath, [
    join(directory, scripts[source]), '--email', email, '--project', project, '--since', since, '--until', until,
    ...(args['dry-run'] ? ['--dry-run'] : []),
  ], { stdio: 'inherit', windowsHide: true });
  if (child.status !== 0) failures.push(source);
}
if (failures.length) {
  console.error('同步未完成的來源 ' + failures.join('、'));
  process.exitCode = 1;
}
