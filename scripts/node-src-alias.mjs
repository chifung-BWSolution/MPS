import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const srcRoot = fileURLToPath(new URL('../src/', import.meta.url));

function withExtension(filePath) {
  if (existsSync(filePath)) return filePath;
  for (const ext of ['.ts', '.tsx', '.js', '.mjs']) {
    if (existsSync(filePath + ext)) return filePath + ext;
  }
  return filePath;
}

export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const filePath = withExtension(join(srcRoot, specifier.slice(2)));
    return nextResolve(pathToFileURL(filePath).href, context);
  }
  if (specifier.startsWith('.') && context.parentURL) {
    const parent = fileURLToPath(context.parentURL);
    const filePath = withExtension(join(parent, '..', specifier));
    if (isAbsolute(filePath) && existsSync(filePath)) {
      return nextResolve(pathToFileURL(filePath).href, context);
    }
  }
  return nextResolve(specifier, context);
}
