/**
 * 表格複製選項與未收表刪除規則。
 * 執行：npx tsx scripts/run-inquiry-form-copy-test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_INQUIRY_FORM_COPY_PARTS,
  copiedInquiryFormName,
  copyInquiryFormDraft,
  inquiryFormCopyHasPart,
  type InquiryFormCopySource,
} from '../src/lib/inquiryFormCopy.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const source: InquiryFormCopySource = {
  name: '活動查詢',
  description: '請填活動資料',
  department: 'WP',
  languageCode: 'zh-Hant',
  timezone: 'Asia/Hong_Kong',
  submitButtonText: '送出查詢',
  labelAlignment: 'top',
  submitAlignment: 'center',
  confirmationType: 'message',
  confirmationMessage: '已收到',
  redirectUrl: '',
  opensAt: '2026-12-01T09:00',
  closesAt: '',
  maxEntries: '20',
  oneEntryPerIp: true,
  notificationEnabled: true,
  notificationRecipientsText: 'ops@example.com',
  notificationReplyToFieldId: 'field-email',
  notificationSubject: '新回覆',
  notificationShowEmptyFields: true,
  notificationIncludeIp: true,
  notificationIncludeReferrer: true,
  autoresponderEnabled: true,
  autoresponderRecipientFieldId: 'field-email',
  autoresponderSenderName: 'Wine Passions',
  autoresponderReplyTo: 'sales@example.com',
  autoresponderSubject: '已收到',
  autoresponderMessage: '多謝',
  autoresponderIncludeCopy: true,
  asanaEnabled: true,
  asanaProjectGid: 'proj-1',
  asanaProjectName: 'WP Inbox',
  asanaAssigneeGid: 'user-1',
  asanaAssigneeName: '同事',
  asanaAssigneeEmail: 'staff@example.com',
  asanaCollaboratorGids: ['user-2'],
  asanaTaskNameTemplate: '{{form_name}}',
  fields: [
    {
      id: 'field-email',
      label: '電郵',
      fieldType: 'email',
      required: true,
      placeholder: '',
      optionsText: '',
      fileMaxCount: 3,
      fileMaxSizeMb: 10,
      fileAccept: [],
    },
  ],
  links: [
    {
      id: 'link-1',
      websiteId: 'site-1',
      slugPrefix: 'wine-event-',
      slugCode: 'ab12',
      savedSlug: 'wine-event-ab12',
    },
  ],
};

assert.equal(copiedInquiryFormName('活動查詢', []), '活動查詢 副本');
assert.equal(copiedInquiryFormName('活動查詢', ['活動查詢 副本']), '活動查詢 副本 2');
assert.equal(inquiryFormCopyHasPart({ ...DEFAULT_INQUIRY_FORM_COPY_PARTS, fields: false, settings: false, notifications: false, asana: false, links: false }), false);

const copied = copyInquiryFormDraft(source, DEFAULT_INQUIRY_FORM_COPY_PARTS, '同事甲', ['活動查詢']);
assert.equal(copied.name, '活動查詢 副本');
assert.equal(copied.isNew, true);
assert.equal(copied.published, false);
assert.equal(copied.department, 'WP');
assert.equal(copied.fields.length, 1);
assert.notEqual(copied.fields[0].id, 'field-email');
assert.equal(copied.notificationReplyToFieldId, copied.fields[0].id);
assert.equal(copied.autoresponderRecipientFieldId, copied.fields[0].id);
assert.equal(copied.links.length, 1);
assert.equal(copied.links[0].websiteId, 'site-1');
assert.equal(copied.links[0].slugPrefix, 'wine-event-');
assert.notEqual(copied.links[0].slugCode, 'ab12');
assert.equal(copied.links[0].savedSlug, '');
assert.equal(copied.asanaProjectGid, 'proj-1');

const fieldsOnly = copyInquiryFormDraft(source, {
  fields: true,
  settings: false,
  notifications: false,
  asana: false,
  links: false,
}, '同事甲', []);
assert.equal(fieldsOnly.fields.length, 1);
assert.equal(fieldsOnly.description, '');
assert.equal(fieldsOnly.notificationEnabled, false);
assert.equal(fieldsOnly.asanaEnabled, false);
assert.equal(fieldsOnly.links.length, 0);
assert.equal(fieldsOnly.department, 'WP');

const notificationsWithoutFields = copyInquiryFormDraft(source, {
  fields: false,
  settings: false,
  notifications: true,
  asana: false,
  links: false,
}, '同事甲', []);
assert.equal(notificationsWithoutFields.fields.length, 0);
assert.equal(notificationsWithoutFields.notificationEnabled, true);
assert.equal(notificationsWithoutFields.notificationReplyToFieldId, '');
assert.equal(notificationsWithoutFields.autoresponderEnabled, false);
assert.equal(notificationsWithoutFields.autoresponderRecipientFieldId, '');

const page = read('src/components/website/FormSettingsPage.tsx');
assert.match(page, /FormCopyDialog/);
assert.match(page, /aria-label=\{`複製\$\{item\.name\.trim\(\) \|\| '未命名表格'\}`\}/);
assert.match(page, /aria-label=\{`刪除\$\{item\.name\.trim\(\) \|\| '未命名表格'\}`\}/);
assert.match(page, /inquiry_form_ids_with_submissions/);
assert.match(page, /delete_unused_inquiry_form/);
assert.match(page, /canDeleteForm/);
assert.match(page, /設定[\s\S]*複製[\s\S]*刪除/);

const dialog = read('src/components/website/FormCopyDialog.tsx');
assert.match(dialog, /<DialogTitle>複製表格<\/DialogTitle>/);
assert.match(dialog, /確認複製/);
assert.match(dialog, /最少揀一項先可以複製/);

const migration = read('supabase/migrations/20261229064000_inquiry_form_unused_delete.sql');
assert.match(migration, /ON DELETE RESTRICT/);
assert.match(migration, /REVOKE DELETE ON TABLE public\.inquiry_forms FROM PUBLIC, anon, authenticated/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.delete_unused_inquiry_form/);
assert.match(migration, /這張表格已有回覆，不可以刪除/);
assert.match(migration, /IF auth\.uid\(\) IS NULL THEN/);
assert.match(migration, /SET search_path = public, pg_temp/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.delete_unused_inquiry_form\(uuid\) TO authenticated, service_role/);
assert.doesNotMatch(migration, /GRANT DELETE ON TABLE public\.inquiry_forms TO authenticated/);
assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.delete_unused_inquiry_form\(uuid\) TO anon/);
assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.inquiry_form_ids_with_submissions\(\) TO anon/);

console.log('inquiry form copy: ok');
