/**
 * Replace kol_profile.photo_url data URLs with public talent-photos URLs.
 * Skips signature blobs. Prints counts only.
 */
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const REF = 'kwcevjcmdjadhrygjyfp';
const URL = `https://${REF}.supabase.co`;
const CLI = 'node_modules/supabase/dist/supabase.js';

function parseJsonValue(raw) {
  const start = raw.search(/[\[{]/);
  if (start < 0) throw new Error('CLI did not return JSON');
  const opener = raw[start];
  const closer = opener === '[' ? ']' : '}';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const char = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === opener) depth += 1;
    else if (char === closer) {
      depth -= 1;
      if (depth === 0) return JSON.parse(raw.slice(start, i + 1));
    }
  }
  throw new Error('CLI JSON was incomplete');
}

function cliJson(args) {
  const raw = execFileSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return parseJsonValue(raw);
}

const keys = cliJson(['projects', 'api-keys', '--project-ref', REF, '--output-format', 'json']);
const list = Array.isArray(keys) ? keys : keys.keys || keys.items || [];
const service = list.find((k) => k.name === 'service_role' || k.id === 'service_role');
if (!service?.api_key) {
  console.error('service role key was not returned');
  process.exit(1);
}

const db = cliJson([
  'db',
  'query',
  '--linked',
  '-o',
  'json',
  "select id, photo_url from public.kol_profile where photo_url like 'data:%'",
]);
const rows = db.rows || [];
const supabase = createClient(URL, service.api_key, { auth: { persistSession: false } });

let uploaded = 0;
for (const row of rows) {
  const match = String(row.photo_url).match(/^data:([^;,]+);base64,(.+)$/);
  if (!match) {
    console.error(`skip ${row.id}: not a base64 portrait`);
    continue;
  }
  const mime = match[1];
  const bytes = Buffer.from(match[2], 'base64');
  const ext = mime.includes('png') ? 'png' : 'jpg';
  const path = `${row.id}/portrait.${ext}`;
  const { error: uploadError } = await supabase.storage.from('talent-photos').upload(path, bytes, {
    contentType: mime,
    upsert: true,
  });
  if (uploadError) {
    console.error(`upload failed for ${row.id}: ${uploadError.message}`);
    process.exit(1);
  }
  const { data } = supabase.storage.from('talent-photos').getPublicUrl(path);
  const { error: updateError } = await supabase
    .from('kol_profile')
    .update({ photo_url: data.publicUrl, updated_at: new Date().toISOString() })
    .eq('id', row.id);
  if (updateError) {
    console.error(`update failed for ${row.id}: ${updateError.message}`);
    process.exit(1);
  }
  uploaded += 1;
}

console.log(`uploaded ${uploaded} of ${rows.length} portraits`);
