/**
 * Cross-platform `npm run build`.
 *
 * npm on Windows runs scripts with cmd.exe, which does not treat `;` as a
 * separator, so `tsc ; vite build` never reaches Vite. This runner always
 * typechecks first, then bundles. The process exit code is Vite's, matching
 * the previous shell script on Unix.
 */

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/bin/tsc');
const vite = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');

const typecheck = spawnSync(process.execPath, [tsc], { stdio: 'inherit' });
if (typecheck.status !== 0) {
  console.warn(
    `[build] tsc exited ${typecheck.status ?? 'unknown'}. Continuing with vite build.`,
  );
}

const bundle = spawnSync(process.execPath, [vite, 'build'], { stdio: 'inherit' });
process.exit(bundle.status ?? 1);
