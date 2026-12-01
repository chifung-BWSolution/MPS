import { fileURLToPath } from 'node:url';
import { posix, win32 } from 'node:path';

export function isProjectPath(candidate, root) {
  if (!candidate) return false;
  try {
    const windows = /^[a-z]:[\\/]/i.test(root);
    const path = windows ? win32 : posix;
    const raw = candidate.startsWith('file:') ? fileURLToPath(candidate, { windows }) : (
      windows ? candidate.replace(/^\/(?=[a-z]:[\\/])/i, '') : candidate
    );
    if (!path.isAbsolute(raw)) return false;
    const relative = path.relative(root, raw);
    return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
  } catch {
    return false;
  }
}
