import { useEffect, useMemo, useState } from 'react';
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { ArrowLeft, Bell, ChevronDown, CircleHelp, Code2, Copy, FileText, GripVertical, Link2, ListTodo, Plus, Settings2, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { isInquiryAppHost, normalizeInquiryEmailDomain, normalizeInquiryPublicHost } from '@/lib/siteUrl';
import { appConfirm } from '@/lib/appDialog';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFilterResultBar, PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { useWebsiteProfiles } from '@/hooks/useWebsiteProfiles';
import { FormBuildTutorialDialog } from '@/components/website/FormBuildTutorialDialog';
import { FormCopyDialog } from '@/components/website/FormCopyDialog';
import { InquiryFormView } from '@/components/website/InquiryFormView';
import {
  DEFAULT_INQUIRY_FORM_COPY_PARTS,
  copyInquiryFormDraft,
  inquiryFormCopyHasPart,
  type InquiryFormCopyParts,
} from '@/lib/inquiryFormCopy';
import { SingleLineValue } from '@/components/ui/single-line-value';
import { applyInquiryEmailTokens } from '@/lib/inquiryFormEmail';
import {
  INQUIRY_FILE_TYPE_OPTIONS,
  INQUIRY_FIELD_TYPES,
  createInquirySlugCode,
  inquiryLinkSlug,
  inquiryPublicUrl,
  isInquiryChoiceField,
  normalizeInquirySlugPrefix,
  splitFieldOptions,
  type InquiryField,
  type InquiryFieldType,
} from '@/lib/inquiryForm';
import type { WebsiteProfileFull } from '@/types/app';

type LinkDraft = {
  id: string;
  websiteId: string;
  slugPrefix: string;
  slugCode: string;
  savedSlug: string;
};

type FieldDraft = {
  id: string;
  label: string;
  fieldType: InquiryFieldType;
  required: boolean;
  placeholder: string;
  optionsText: string;
  fileMaxCount: number;
  fileMaxSizeMb: number;
  fileAccept: string[];
};

type FormDepartment = 'BW' | 'FC' | 'WP';

const FORM_DEPARTMENTS: FormDepartment[] = ['BW', 'FC', 'WP'];

type PublicHostDraft = Record<FormDepartment, { host: string; emailDomain: string }>;

const EMPTY_PUBLIC_HOSTS: PublicHostDraft = {
  BW: { host: '', emailDomain: '' },
  FC: { host: '', emailDomain: '' },
  WP: { host: '', emailDomain: '' },
};

const HOST_PLACEHOLDER: Record<FormDepartment, string> = {
  BW: 'inquiry.your-domain.com',
  FC: 'inquiry.food-channels.com',
  WP: 'inquiry.winepassions.com',
};

const DEPT_BADGE: Record<FormDepartment, string> = {
  BW: 'bg-sky-100 text-sky-800',
  FC: 'bg-amber-100 text-amber-900',
  WP: 'bg-rose-100 text-rose-800',
};

const PALETTE_PRIMARY: InquiryFieldType[] = ['text', 'textarea', 'email', 'phone', 'select', 'radio', 'checkboxes'];

function formDepartment(value: string | null | undefined): FormDepartment {
  return value === 'FC' || value === 'WP' ? value : 'BW';
}

function createFieldDraft(fieldType: InquiryFieldType): FieldDraft {
  const typeLabel = INQUIRY_FIELD_TYPES.find((item) => item.id === fieldType)?.label || '欄位';
  return {
    id: crypto.randomUUID(),
    label: fieldType === 'section' ? '新分段' : fieldType === 'terms' ? '我同意以上條款' : typeLabel,
    fieldType,
    required: fieldType === 'terms',
    placeholder: '',
    optionsText: '',
    fileMaxCount: 3,
    fileMaxSizeMb: 10,
    fileAccept: [],
  };
}

type FormDraft = {
  id: string;
  name: string;
  description: string;
  department: FormDepartment;
  createdByName: string;
  updatedAt: string | null;
  languageCode: 'zh-Hant' | 'en';
  timezone: string;
  published: boolean;
  submitButtonText: string;
  labelAlignment: 'top' | 'left' | 'right';
  submitAlignment: 'left' | 'center' | 'right';
  confirmationType: 'message' | 'redirect';
  confirmationMessage: string;
  redirectUrl: string;
  opensAt: string;
  closesAt: string;
  maxEntries: string;
  oneEntryPerIp: boolean;
  notificationEnabled: boolean;
  notificationRecipientsText: string;
  notificationReplyToFieldId: string;
  notificationSubject: string;
  notificationShowEmptyFields: boolean;
  notificationIncludeIp: boolean;
  notificationIncludeReferrer: boolean;
  autoresponderEnabled: boolean;
  autoresponderRecipientFieldId: string;
  autoresponderSenderName: string;
  autoresponderReplyTo: string;
  autoresponderSubject: string;
  autoresponderMessage: string;
  autoresponderIncludeCopy: boolean;
  asanaEnabled: boolean;
  asanaProjectGid: string;
  asanaProjectName: string;
  asanaAssigneeGid: string;
  asanaAssigneeName: string;
  asanaAssigneeEmail: string;
  asanaCollaboratorGids: string[];
  asanaTaskNameTemplate: string;
  fields: FieldDraft[];
  links: LinkDraft[];
  isNew: boolean;
};

type FormRow = {
  id: string;
  name: string;
  description: string | null;
  department: string | null;
  created_by_name: string | null;
  updated_at: string;
  language_code: 'zh-Hant' | 'en';
  timezone: string;
  published: boolean;
  submit_button_text: string;
  label_alignment: 'top' | 'left' | 'right';
  submit_alignment: 'left' | 'center' | 'right';
  confirmation_type: 'message' | 'redirect';
  confirmation_message: string;
  redirect_url: string;
  opens_at: string | null;
  closes_at: string | null;
  max_entries: number | null;
  one_entry_per_ip: boolean;
  notification_enabled: boolean;
  notification_recipients: string[] | null;
  notification_reply_to_field_id: string | null;
  notification_subject: string;
  notification_show_empty_fields: boolean;
  notification_include_ip: boolean;
  notification_include_referrer: boolean;
  autoresponder_enabled: boolean;
  autoresponder_recipient_field_id: string | null;
  autoresponder_sender_name: string;
  autoresponder_reply_to: string;
  autoresponder_subject: string;
  autoresponder_message: string;
  autoresponder_include_copy: boolean;
  asana_enabled: boolean;
  asana_project_gid: string;
  asana_project_name: string;
  asana_assignee_gid: string;
  asana_assignee_name: string;
  asana_assignee_email: string;
  asana_collaborator_gids: string[] | null;
  asana_task_name_template: string;
};

type LinkRow = {
  id: string;
  form_id: string;
  website_id: string | null;
  slug_prefix: string | null;
  slug_code: string | null;
  slug: string | null;
  sort_order: number;
};

type FieldRow = {
  id: string;
  form_id: string;
  label: string;
  field_type: InquiryFieldType;
  required: boolean;
  placeholder: string | null;
  options: string[] | null;
  file_max_count: number;
  file_max_size_mb: number;
  file_accept: string[] | null;
  sort_order: number;
};

type AsanaPerson = { gid: string; name: string; email: string };
type AsanaProject = { gid: string; name: string };

const inputClass = 'w-full min-h-11 rounded-md border border-slate-300 bg-white px-3 text-[14px] text-slate-900 outline-none focus:border-sky-600';
const fieldLabelClass = 'block text-[13px] font-medium text-slate-800';

type FormPanel = 'build' | 'settings' | 'notifications' | 'asana' | 'links';

function templateChoices(form: FormDraft): Array<{ label: string; token: string }> {
  const fields = form.fields.filter((field) => field.label.trim() && field.fieldType !== 'section');
  return [
    { label: '表格名稱', token: '{{form_name}}' },
    { label: '網站名稱', token: '{{website_name}}' },
    ...fields.map((field) => ({ label: field.label.trim(), token: `{{field:${field.label.trim()}}}` })),
  ];
}

function previewTemplate(template: string, form: FormDraft): string {
  return applyInquiryEmailTokens(template, {
    formName: form.name.trim() || '表格名稱',
    websiteName: '所選網站',
    answers: form.fields
      .filter((field) => field.label.trim())
      .map((field) => ({ label: field.label.trim(), value: `（${field.label.trim()}）` })),
  });
}

function TokenComposer({
  label,
  value,
  form,
  disabled,
  multiline,
  onChange,
}: {
  label: string;
  value: string;
  form: FormDraft;
  disabled?: boolean;
  multiline?: boolean;
  onChange: (value: string) => void;
}) {
  const choices = templateChoices(form);
  const preview = previewTemplate(value, form);
  return (
    <div>
      <label className={fieldLabelClass}>
        {label}
        {multiline ? (
          <textarea className={`${inputClass} mt-1 min-h-28 py-2`} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} />
        ) : (
          <input className={`${inputClass} mt-1`} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} />
        )}
      </label>
      <p className="mt-2 text-[13px] text-slate-600">按一下加入，不用自己打代碼。</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {choices.map((choice) => {
          const used = value.includes(choice.token);
          return (
            <button
              key={choice.token}
              type="button"
              disabled={disabled || used}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-sky-200 bg-white px-3 text-[13px] font-medium text-sky-950 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => onChange(value.trim() ? `${value} ${choice.token}` : choice.token)}
            >
              {choice.label}
            </button>
          );
        })}
      </div>
      <p className="mt-2 rounded-md bg-slate-100 px-3 py-2 text-[13px] leading-5 text-slate-800">實際會顯示：{preview || '（空白）'}</p>
    </div>
  );
}

function isoToZonedInput(value: string | null, timeZone: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function zonedInputToIso(value: string, timeZone: string): string | null {
  if (!value.trim()) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const wallUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  let guess = wallUtc;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value || 0);
    const shownUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
    guess += wallUtc - shownUtc;
  }
  return new Date(guess).toISOString();
}

function splitEmails(value: string): string[] {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const raw of value.split(/[\n,;]+/)) {
    const email = raw.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

function createFormDraft(displayName: string): FormDraft {
  return {
    id: crypto.randomUUID(),
    name: '',
    description: '',
    department: 'BW',
    createdByName: displayName,
    updatedAt: null,
    languageCode: 'zh-Hant',
    timezone: 'Asia/Hong_Kong',
    published: true,
    submitButtonText: '送出',
    labelAlignment: 'top',
    submitAlignment: 'left',
    confirmationType: 'message',
    confirmationMessage: '已收到，多謝你的資料。我們會盡快跟進。',
    redirectUrl: '',
    opensAt: '',
    closesAt: '',
    maxEntries: '',
    oneEntryPerIp: false,
    notificationEnabled: false,
    notificationRecipientsText: '',
    notificationReplyToFieldId: '',
    notificationSubject: '新表格回覆 — {{form_name}}',
    notificationShowEmptyFields: false,
    notificationIncludeIp: false,
    notificationIncludeReferrer: true,
    autoresponderEnabled: false,
    autoresponderRecipientFieldId: '',
    autoresponderSenderName: '',
    autoresponderReplyTo: '',
    autoresponderSubject: '已收到你的 {{form_name}}',
    autoresponderMessage: '多謝你的查詢，我們已收到資料，會盡快跟進。',
    autoresponderIncludeCopy: true,
    asanaEnabled: false,
    asanaProjectGid: '',
    asanaProjectName: '',
    asanaAssigneeGid: '',
    asanaAssigneeName: '',
    asanaAssigneeEmail: '',
    asanaCollaboratorGids: [],
    asanaTaskNameTemplate: '{{form_name}}',
    fields: [],
    links: [],
    isNew: true,
  };
}

function websiteLabel(site: WebsiteProfileFull): string {
  const domain = (site.domainUrl || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  return domain ? `${site.websiteName} · ${domain}` : site.websiteName;
}

function departmentPublicHost(department: FormDepartment, hosts: PublicHostDraft): string {
  return hosts[department]?.host || '';
}

function formLinkSummary(link: LinkDraft, sites: WebsiteProfileFull[], host = '') {
  const site = sites.find((item) => item.id === link.websiteId);
  const slug = link.savedSlug || (link.slugPrefix ? inquiryLinkSlug(link.slugPrefix, link.slugCode) : '');
  return {
    website: site ? websiteLabel(site) : '未揀網站',
    url: slug && host ? inquiryPublicUrl(slug, host) : '',
    live: Boolean(link.savedSlug),
    needsHost: Boolean(slug) && !host,
  };
}

function prepareLinks(links: LinkDraft[]): { ok: true; links: LinkDraft[] } | { ok: false; message: string } {
  const kept: LinkDraft[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    const websiteId = link.websiteId.trim();
    if (!websiteId) return { ok: false, message: '每條連結都要揀它放在哪個網站。' };
    const slugPrefix = normalizeInquirySlugPrefix(link.slugPrefix);
    const slugCode = link.slugCode.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(slugPrefix)) {
      return { ok: false, message: '請設定連結網址，例如 wine-b2b_event-' };
    }
    if (!/^[a-z0-9]{4}$/.test(slugCode)) {
      return { ok: false, message: '連結編號要是 4 位英文字或數字。' };
    }
    const slug = `${slugPrefix}${slugCode}`;
    if (seen.has(slug)) return { ok: false, message: '同一張表格的連結網址不可重複。' };
    seen.add(slug);
    kept.push({ ...link, websiteId, slugPrefix, slugCode });
  }
  return { ok: true, links: kept };
}

function prepareFields(fields: FieldDraft[]): { ok: true; fields: InquiryField[] } | { ok: false; message: string } {
  const kept: InquiryField[] = [];
  for (const field of fields) {
    const label = field.label.trim();
    const options = splitFieldOptions(field.optionsText);
    if (!label && options.length === 0 && !field.placeholder.trim()) continue;
    if (!label) return { ok: false, message: '每個欄位都要有名稱。' };
    if (isInquiryChoiceField(field.fieldType) && options.length === 0) {
      return { ok: false, message: `「${label}」要有最少一個選項，一行一個。` };
    }
    kept.push({
      id: field.id,
      label,
      fieldType: field.fieldType,
      required: field.fieldType === 'terms' ? true : field.required,
      placeholder: field.placeholder.trim(),
      options: isInquiryChoiceField(field.fieldType) ? options : [],
      fileMaxCount: field.fileMaxCount <= 0 ? 0 : Math.min(20, Math.max(1, field.fileMaxCount)),
      fileMaxSizeMb: Math.min(20, Math.max(1, field.fileMaxSizeMb || 10)),
      fileAccept: field.fieldType === 'file' ? field.fileAccept : [],
    });
  }
  return { ok: true, fields: kept };
}

function fieldPayload(formId: string, fields: InquiryField[], now: string) {
  return fields.map((field, index) => ({
    id: field.id,
    form_id: formId,
    label: field.label,
    field_type: field.fieldType,
    required: field.required,
    placeholder: field.placeholder,
    options: field.options,
    file_max_count: field.fileMaxCount,
    file_max_size_mb: field.fileMaxSizeMb,
    file_accept: field.fileAccept,
    sort_order: index,
    updated_at: now,
  }));
}

function linkPayload(formId: string, links: LinkDraft[], now: string) {
  return links.map((link, index) => {
    const slug = inquiryLinkSlug(link.slugPrefix, link.slugCode);
    return {
      id: link.id,
      form_id: formId,
      url: `/inquiry/${slug}`,
      slug_prefix: link.slugPrefix,
      slug_code: link.slugCode,
      slug,
      website_id: link.websiteId,
      sort_order: index,
      updated_at: now,
    };
  });
}

async function syncByForm(
  table: 'inquiry_form_fields' | 'inquiry_form_links',
  formId: string,
  rows: Record<string, unknown>[],
): Promise<string | null> {
  const existing = await supabase.from(table).select('id').eq('form_id', formId);
  if (existing.error) return existing.error.message;
  const keep = new Set(rows.map((row) => String(row.id)));
  const removeIds = ((existing.data || []) as { id: string }[]).map((row) => row.id).filter((id) => !keep.has(id));
  if (removeIds.length > 0) {
    const removed = await supabase.from(table).delete().in('id', removeIds);
    if (removed.error) {
      if (table === 'inquiry_form_links' && /foreign key|restrict|submission/i.test(removed.error.message)) {
        return '這條連結已有回覆，不可以刪除。';
      }
      return removed.error.message;
    }
  }
  if (rows.length > 0) {
    const upserted = await supabase.from(table).upsert(rows);
    if (upserted.error) return upserted.error.message;
  }
  return null;
}

function personLabel(person: AsanaPerson): string {
  if (person.email && person.name) return `${person.name} · ${person.email}`;
  return person.name || person.email || person.gid;
}

function PersonSearch({
  people,
  placeholder,
  disabled,
  excludeGids = [],
  onPick,
}: {
  people: AsanaPerson[];
  placeholder: string;
  disabled?: boolean;
  excludeGids?: string[];
  onPick: (person: AsanaPerson) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const needle = query.trim().toLowerCase();
  const excluded = new Set(excludeGids);
  const matches = needle
    ? people
      .filter((person) => !excluded.has(person.gid) && personLabel(person).toLowerCase().includes(needle))
      .slice(0, 8)
    : [];

  return (
    <div className="relative">
      <input
        className={inputClass}
        value={query}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && needle && (
        <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-slate-200 bg-white shadow-md">
          {matches.length === 0 && <p className="px-3 py-2 text-[14px] text-slate-600">找不到這個人</p>}
          {matches.map((person) => (
            <button
              key={person.gid}
              type="button"
              className="block min-h-11 w-full px-3 py-2 text-left hover:bg-sky-50"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onPick(person);
                setQuery('');
                setOpen(false);
              }}
            >
              <span className="block text-[14px] text-slate-950">{person.name || person.email}</span>
              {person.email && person.name && <span className="block text-[12px] text-slate-600">{person.email}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function WebsiteSearch({
  sites,
  selectedId,
  onPick,
}: {
  sites: WebsiteProfileFull[];
  selectedId: string;
  onPick: (site: WebsiteProfileFull | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = sites.find((site) => site.id === selectedId);
  const needle = query.trim().toLowerCase();
  const matches = needle
    ? sites.filter((site) => websiteLabel(site).toLowerCase().includes(needle)).slice(0, 8)
    : [];

  return (
    <div>
      {selected ? (
        <div className="mb-2 flex h-11 items-center justify-between gap-2 overflow-hidden rounded-md border border-sky-200 bg-sky-50 px-3">
          <SingleLineValue title={websiteLabel(selected)} textClassName="text-[14px] font-medium text-slate-900">
            {websiteLabel(selected)}
          </SingleLineValue>
          <button
            type="button"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-sky-100"
            aria-label="清除網站"
            onClick={() => onPick(null)}
          >
            <X size={14} />
          </button>
        </div>
      ) : selectedId ? (
        <p className="mb-2 text-[14px] text-amber-800">這個網站已不在列表，請再揀一個。</p>
      ) : (
        <p className="mb-2 text-[14px] text-slate-600">未選網站</p>
      )}
      <div className="page-filter-controls relative">
        <input
          className={inputClass}
          value={query}
          placeholder="搜尋網站名稱或網址"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {open && needle && (
          <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-slate-200 bg-white shadow-md">
            {matches.length === 0 && <p className="px-3 py-2 text-[14px] text-slate-600">找不到這個網站</p>}
            {matches.map((site) => (
              <button
                key={site.id}
                type="button"
                title={websiteLabel(site)}
                className="flex h-9 w-full items-center overflow-hidden px-3 text-[14px] text-slate-900 hover:bg-sky-50"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onPick(site);
                  setQuery('');
                  setOpen(false);
                }}
              >
                <SingleLineValue title={websiteLabel(site)}>{websiteLabel(site)}</SingleLineValue>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FormPreview({ form }: { form: FormDraft }) {
  return (
    <div className="pointer-events-none rounded-lg border border-slate-200 bg-white p-4 shadow-sm" aria-hidden="true">
      <InquiryFormView
        key={form.fields.map((field) => `${field.id}:${field.fieldType}:${field.label}:${field.required}:${field.optionsText}`).join('|')}
        formName={form.name}
        description={form.description}
        fields={form.fields.filter((field) => field.label.trim()).map((field) => ({
          id: field.id,
          label: field.label.trim(),
          fieldType: field.fieldType,
          required: field.required,
          placeholder: field.placeholder,
          options: splitFieldOptions(field.optionsText),
          fileMaxCount: field.fileMaxCount,
          fileMaxSizeMb: field.fileMaxSizeMb,
          fileAccept: field.fileAccept,
        }))}
        submitLabel={form.submitButtonText}
        labelAlignment={form.labelAlignment}
        submitAlignment={form.submitAlignment}
      />
    </div>
  );
}

function FieldBuilder({
  form,
  expandedFieldId,
  onToggleField,
  onInsert,
  onReorder,
  onUpdateField,
  onRemoveField,
}: {
  form: FormDraft;
  expandedFieldId: string | null;
  onToggleField: (fieldId: string) => void;
  onInsert: (fieldType: InquiryFieldType, index: number) => void;
  onReorder: (from: number, to: number) => void;
  onUpdateField: (fieldId: string, patch: Partial<FieldDraft>) => void;
  onRemoveField: (fieldId: string) => void;
}) {
  const onDragEnd = (result: DropResult) => {
    const destination = result.destination;
    if (!destination) return;
    if (result.source.droppableId === 'field-palette' && destination.droppableId === 'field-list') {
      const fieldType = result.draggableId.slice('palette-'.length) as InquiryFieldType;
      onInsert(fieldType, destination.index);
      return;
    }
    if (result.source.droppableId === 'field-list' && destination.droppableId === 'field-list' && result.source.index !== destination.index) {
      onReorder(result.source.index, destination.index);
    }
  };

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[13px] font-semibold text-slate-700">拖進來或按一下</p>
          <Droppable droppableId="field-palette" direction="horizontal" isDropDisabled>
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps} className="mt-2 flex gap-1 overflow-x-auto pb-1">
                {INQUIRY_FIELD_TYPES.map((type, index) => (
                  <Draggable key={type.id} draggableId={`palette-${type.id}`} index={index}>
                    {(dragProvided, snapshot) => (
                      <div
                        ref={dragProvided.innerRef}
                        {...dragProvided.draggableProps}
                        {...dragProvided.dragHandleProps}
                        role="button"
                        tabIndex={0}
                        aria-label={`加入${type.label}。拖到中間可以插在指定位置。`}
                        onClick={() => onInsert(type.id, form.fields.length)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') onInsert(type.id, form.fields.length);
                        }}
                        className={`flex h-11 shrink-0 cursor-grab items-center gap-2 rounded-md border bg-white px-2.5 text-left text-[13px] font-medium active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 ${snapshot.isDragging ? 'border-sky-500 shadow-md' : 'border-slate-200'} ${PALETTE_PRIMARY.includes(type.id) ? 'text-slate-950' : 'text-slate-700'}`}
                      >
                        <GripVertical size={14} className="shrink-0 text-slate-400" />
                        {type.label}
                      </div>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <p className="mb-2 text-[13px] text-slate-600">拖左邊把手改次序。按箭嘴展開選項和提示。</p>
          <Droppable droppableId="field-list">
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-2">
                {form.fields.length === 0 && (
                  <p className="rounded-md border border-dashed border-slate-300 px-3 py-8 text-center text-[14px] text-slate-600">未有欄位。從上面拖一個類型過來，或按一下加入。</p>
                )}
                {form.fields.map((field, index) => {
                  const open = expandedFieldId === field.id;
                  const typeLabel = INQUIRY_FIELD_TYPES.find((item) => item.id === field.fieldType)?.label || field.fieldType;
                  return (
                    <Draggable key={field.id} draggableId={field.id} index={index}>
                      {(dragProvided, snapshot) => (
                        <div
                          ref={dragProvided.innerRef}
                          {...dragProvided.draggableProps}
                          className={`rounded-md border bg-white ${snapshot.isDragging ? 'border-sky-500 shadow-md' : 'border-slate-200'}`}
                        >
                          <div className="flex items-center gap-1 px-1 py-1">
                            <button
                              type="button"
                              className="inline-flex h-11 w-11 shrink-0 cursor-grab items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 active:cursor-grabbing"
                              aria-label={`拖動第 ${index + 1} 欄`}
                              {...dragProvided.dragHandleProps}
                            >
                              <GripVertical size={16} />
                            </button>
                            <span className="w-5 shrink-0 text-center text-[12px] font-semibold tabular-nums text-slate-500">{index + 1}</span>
                            <input
                              aria-label={`欄位 ${index + 1} 名稱`}
                              className="h-11 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-[14px] font-medium text-slate-950 outline-none focus:border-sky-600 focus:bg-white"
                              value={field.label}
                              placeholder="欄位名稱"
                              onChange={(event) => onUpdateField(field.id, { label: event.target.value })}
                            />
                            <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[12px] font-medium text-slate-700 sm:inline">{typeLabel}</span>
                            <label className="inline-flex h-11 shrink-0 items-center gap-1 px-1 text-[12px] text-slate-800">
                              <input
                                type="checkbox"
                                className="h-4 w-4"
                                checked={field.required}
                                onChange={(event) => onUpdateField(field.id, { required: event.target.checked })}
                              />
                              必填
                            </label>
                            <button
                              type="button"
                              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700"
                              aria-expanded={open}
                              aria-label={open ? '收起欄位設定' : '展開欄位設定'}
                              onClick={() => onToggleField(field.id)}
                            >
                              <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
                            </button>
                            <button
                              type="button"
                              className="inline-flex h-11 shrink-0 items-center rounded-md px-2 text-[13px] text-rose-800 hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-700"
                              onClick={() => onRemoveField(field.id)}
                            >
                              移除
                            </button>
                          </div>
                          {open && (
                            <div className="space-y-3 border-t border-slate-100 px-3 py-3">
                              <label className="block text-[13px] font-medium text-slate-800">
                                類型
                                <select
                                  aria-label={`欄位 ${index + 1} 類型`}
                                  className={`${inputClass} mt-1`}
                                  value={field.fieldType}
                                  onChange={(event) => onUpdateField(field.id, { fieldType: event.target.value as InquiryFieldType })}
                                >
                                  {INQUIRY_FIELD_TYPES.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
                                </select>
                              </label>
                              {isInquiryChoiceField(field.fieldType) ? (
                                <label className="block text-[13px] font-medium text-slate-800">
                                  選項，一行一個
                                  <textarea
                                    className="mt-1 min-h-20 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-[14px] text-slate-900 outline-none focus:border-sky-600"
                                    value={field.optionsText}
                                    placeholder={'報價\n參觀'}
                                    onChange={(event) => onUpdateField(field.id, { optionsText: event.target.value })}
                                  />
                                </label>
                              ) : field.fieldType === 'file' ? (
                                <div className="space-y-3">
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <label className="block text-[13px] font-medium text-slate-800">
                                      最多檔案數量
                                      <select className={`${inputClass} mt-1`} value={field.fileMaxCount} onChange={(event) => onUpdateField(field.id, { fileMaxCount: Number(event.target.value) })}>
                                        <option value={0}>不限</option>
                                        {[1, 2, 3, 4, 5, 10].map((count) => <option key={count} value={count}>{count} 個</option>)}
                                      </select>
                                    </label>
                                    <label className="block text-[13px] font-medium text-slate-800">
                                      每個檔案上限
                                      <select className={`${inputClass} mt-1`} value={field.fileMaxSizeMb} onChange={(event) => onUpdateField(field.id, { fileMaxSizeMb: Number(event.target.value) })}>
                                        {[1, 2, 5, 10, 15, 20].map((size) => <option key={size} value={size}>{size} MB</option>)}
                                      </select>
                                    </label>
                                  </div>
                                  <fieldset>
                                    <legend className="text-[13px] font-medium text-slate-800">接受檔案類型</legend>
                                    <label className="mt-2 flex min-h-11 items-center gap-2 text-[13px] text-slate-900">
                                      <input type="checkbox" className="h-4 w-4" checked={field.fileAccept.length === 0} onChange={() => onUpdateField(field.id, { fileAccept: [] })} />
                                      全部常用格式
                                    </label>
                                    <div className="mt-1 grid grid-cols-2 gap-x-3">
                                      {INQUIRY_FILE_TYPE_OPTIONS.map((type) => (
                                        <label key={type.id} className="flex min-h-11 items-center gap-2 text-[13px] text-slate-900">
                                          <input
                                            type="checkbox"
                                            className="h-4 w-4"
                                            checked={field.fileAccept.includes(type.id)}
                                            disabled={field.fileAccept.length === 1 && field.fileAccept.includes(type.id)}
                                            onChange={(event) => onUpdateField(field.id, {
                                              fileAccept: event.target.checked
                                                ? [...field.fileAccept, type.id]
                                                : field.fileAccept.filter((mime) => mime !== type.id),
                                            })}
                                          />
                                          {type.label}
                                        </label>
                                      ))}
                                    </div>
                                  </fieldset>
                                </div>
                              ) : (
                                <label className="block text-[13px] font-medium text-slate-800">
                                  提示文字
                                  <input
                                    className={`${inputClass} mt-1`}
                                    value={field.placeholder}
                                    placeholder="客人未填時見到的提示"
                                    onChange={(event) => onUpdateField(field.id, { placeholder: event.target.value })}
                                  />
                                </label>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </Draggable>
                  );
                })}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </div>
      </div>
    </DragDropContext>
  );
}

export function FormSettingsPage() {
  const { systemUser } = useAuth();
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { profiles, loading: sitesLoading } = useWebsiteProfiles();
  const [forms, setForms] = useState<FormDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState<'all' | FormDepartment>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [expandedFieldId, setExpandedFieldId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [panels, setPanels] = useState<Record<string, FormPanel>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [asanaPeople, setAsanaPeople] = useState<AsanaPerson[]>([]);
  const [asanaProjects, setAsanaProjects] = useState<AsanaProject[]>([]);
  const [asanaDirectoryError, setAsanaDirectoryError] = useState('');
  const [publicHosts, setPublicHosts] = useState<PublicHostDraft>(EMPTY_PUBLIC_HOSTS);
  const [hostDraft, setHostDraft] = useState<PublicHostDraft>(EMPTY_PUBLIC_HOSTS);
  const [savingHosts, setSavingHosts] = useState(false);
  const [hostError, setHostError] = useState('');
  const [hostsOpen, setHostsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [receivedFormIds, setReceivedFormIds] = useState<Set<string> | null>(null);
  const [copySourceId, setCopySourceId] = useState<string | null>(null);
  const [copyParts, setCopyParts] = useState<InquiryFormCopyParts>(DEFAULT_INQUIRY_FORM_COPY_PARTS);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const sites = useMemo(
    () => profiles
      .filter((site) => site.profileType !== 'system' && site.status !== 'archived')
      .slice()
      .sort((a, b) => a.websiteName.localeCompare(b.websiteName, 'zh-Hant')),
    [profiles],
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const [formRes, linkRes, fieldRes, hostRes, receivedRes] = await Promise.all([
        supabase.from('inquiry_forms').select('*').order('updated_at', { ascending: false }),
        supabase.from('inquiry_form_links').select('id, form_id, website_id, slug_prefix, slug_code, slug, sort_order').order('sort_order', { ascending: true }),
        supabase.from('inquiry_form_fields').select('id, form_id, label, field_type, required, placeholder, options, file_max_count, file_max_size_mb, file_accept, sort_order').order('sort_order', { ascending: true }),
        supabase.from('inquiry_public_hosts').select('department, host, email_domain'),
        supabase.rpc('inquiry_form_ids_with_submissions'),
      ]);
      if (cancelled) return;
      if (formRes.error || linkRes.error || fieldRes.error) {
        setLoadError(formRes.error?.message || linkRes.error?.message || fieldRes.error?.message || '讀取失敗');
        setLoading(false);
        return;
      }
      if (hostRes.error) {
        setHostError(hostRes.error.message);
      } else {
        const nextHosts: PublicHostDraft = {
          BW: { host: '', emailDomain: '' },
          FC: { host: '', emailDomain: '' },
          WP: { host: '', emailDomain: '' },
        };
        for (const row of (hostRes.data || []) as { department: string; host: string | null; email_domain: string | null }[]) {
          if (row.department === 'BW' || row.department === 'FC' || row.department === 'WP') {
            nextHosts[row.department] = { host: row.host || '', emailDomain: row.email_domain || '' };
          }
        }
        setPublicHosts(nextHosts);
        setHostDraft(nextHosts);
        setHostError('');
      }
      const linksByForm = new Map<string, LinkDraft[]>();
      for (const row of (linkRes.data || []) as LinkRow[]) {
        const list = linksByForm.get(row.form_id) || [];
        const slugCode = (row.slug_code || '').trim().toLowerCase();
        const slugPrefix = row.slug_prefix || '';
        list.push({
          id: row.id,
          websiteId: row.website_id || '',
          slugPrefix,
          slugCode,
          savedSlug: row.slug || `${slugPrefix}${slugCode}`,
        });
        linksByForm.set(row.form_id, list);
      }
      const fieldsByForm = new Map<string, FieldDraft[]>();
      for (const row of (fieldRes.data || []) as FieldRow[]) {
        const list = fieldsByForm.get(row.form_id) || [];
        list.push({
          id: row.id,
          label: row.label,
          fieldType: row.field_type,
          required: row.required,
          placeholder: row.placeholder || '',
          optionsText: (row.options || []).join('\n'),
          fileMaxCount: row.file_max_count === 0 ? 0 : (row.file_max_count || 3),
          fileMaxSizeMb: row.file_max_size_mb || 10,
          fileAccept: row.file_accept || [],
        });
        fieldsByForm.set(row.form_id, list);
      }
      setForms(((formRes.data || []) as FormRow[]).map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description || '',
        department: formDepartment(row.department),
        createdByName: row.created_by_name || '',
        updatedAt: row.updated_at,
        languageCode: row.language_code === 'en' ? 'en' : 'zh-Hant',
        timezone: row.timezone || 'Asia/Hong_Kong',
        published: row.published !== false,
        submitButtonText: row.submit_button_text || '送出',
        labelAlignment: row.label_alignment || 'top',
        submitAlignment: row.submit_alignment || 'left',
        confirmationType: row.confirmation_type || 'message',
        confirmationMessage: row.confirmation_message || '',
        redirectUrl: row.redirect_url || '',
        opensAt: isoToZonedInput(row.opens_at, row.timezone || 'Asia/Hong_Kong'),
        closesAt: isoToZonedInput(row.closes_at, row.timezone || 'Asia/Hong_Kong'),
        maxEntries: row.max_entries ? String(row.max_entries) : '',
        oneEntryPerIp: row.one_entry_per_ip === true,
        notificationEnabled: row.notification_enabled === true,
        notificationRecipientsText: (row.notification_recipients || []).join('\n'),
        notificationReplyToFieldId: row.notification_reply_to_field_id || '',
        notificationSubject: row.notification_subject || '新表格回覆 — {{form_name}}',
        notificationShowEmptyFields: row.notification_show_empty_fields === true,
        notificationIncludeIp: row.notification_include_ip === true,
        notificationIncludeReferrer: row.notification_include_referrer !== false,
        autoresponderEnabled: row.autoresponder_enabled === true,
        autoresponderRecipientFieldId: row.autoresponder_recipient_field_id || '',
        autoresponderSenderName: row.autoresponder_sender_name || '',
        autoresponderReplyTo: row.autoresponder_reply_to || '',
        autoresponderSubject: row.autoresponder_subject || '已收到你的 {{form_name}}',
        autoresponderMessage: row.autoresponder_message || '',
        autoresponderIncludeCopy: row.autoresponder_include_copy !== false,
        asanaEnabled: row.asana_enabled === true,
        asanaProjectGid: row.asana_project_gid || '',
        asanaProjectName: row.asana_project_name || '',
        asanaAssigneeGid: row.asana_assignee_gid || '',
        asanaAssigneeName: row.asana_assignee_name || '',
        asanaAssigneeEmail: row.asana_assignee_email || '',
        asanaCollaboratorGids: row.asana_collaborator_gids || [],
        asanaTaskNameTemplate: row.asana_task_name_template || '{{form_name}}',
        fields: fieldsByForm.get(row.id) || [],
        links: linksByForm.get(row.id) || [],
        isNew: false,
      })));
      if (receivedRes.error) {
        setReceivedFormIds(null);
      } else {
        setReceivedFormIds(new Set(((receivedRes.data || []) as { form_id: string }[]).map((row) => row.form_id)));
      }
      setLoadError('');
      setLoading(false);
    }
    void load();
    void loadAsanaDirectory();
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadAsanaDirectory() {
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
      const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
      const { data: sessionData } = await supabase.auth.getSession();
      const response = await fetch(`${supabaseUrl}/functions/v1/sync-fcc-asana-mail`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionData.session?.access_token || supabaseAnonKey}`,
          apikey: supabaseAnonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'users' }),
      });
      const payload = await response.json() as { users?: AsanaPerson[]; projects?: AsanaProject[]; error?: string };
      if (!response.ok || payload.error) throw new Error(payload.error || '未能讀取 Asana');
      setAsanaPeople(payload.users || []);
      setAsanaProjects(payload.projects || []);
      setAsanaDirectoryError('');
    } catch (error) {
      setAsanaDirectoryError(error instanceof Error ? error.message : '未能讀取 Asana');
    }
  }

  const searchedForms = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return forms;
    return forms.filter((form) => {
      const siteNames = form.links.map((link) => {
        const site = sites.find((item) => item.id === link.websiteId);
        return site ? websiteLabel(site) : '';
      });
      const slugs = form.links.flatMap((link) => [link.savedSlug, link.slugPrefix, inquiryLinkSlug(link.slugPrefix, link.slugCode)]);
      return [form.name, form.description, form.department, form.createdByName, ...form.fields.map((field) => field.label), ...siteNames, ...slugs]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [forms, query, sites]);

  const visibleForms = useMemo(() => {
    if (departmentFilter === 'all') return searchedForms;
    return searchedForms.filter((form) => form.department === departmentFilter);
  }, [departmentFilter, searchedForms]);

  function updateForm(id: string, patch: Partial<FormDraft>) {
    setForms((current) => current.map((form) => (form.id === id ? { ...form, ...patch } : form)));
  }

  function updateField(formId: string, fieldId: string, patch: Partial<FieldDraft>) {
    setForms((current) => current.map((form) => {
      if (form.id !== formId) return form;
      return {
        ...form,
        fields: form.fields.map((field) => (field.id === fieldId ? { ...field, ...patch } : field)),
      };
    }));
  }

  function reorderFields(formId: string, from: number, to: number) {
    setForms((current) => current.map((form) => {
      if (form.id !== formId) return form;
      if (from < 0 || to < 0 || from >= form.fields.length || to >= form.fields.length) return form;
      const fields = form.fields.slice();
      const [item] = fields.splice(from, 1);
      fields.splice(to, 0, item);
      return { ...form, fields };
    }));
  }

  function insertField(formId: string, fieldType: InquiryFieldType, index: number) {
    const field = createFieldDraft(fieldType);
    setForms((current) => current.map((form) => {
      if (form.id !== formId) return form;
      const fields = form.fields.slice();
      fields.splice(Math.max(0, Math.min(index, fields.length)), 0, field);
      return { ...form, fields };
    }));
    setExpandedFieldId(field.id);
  }

  function updateLink(formId: string, linkId: string, patch: Partial<LinkDraft>) {
    setForms((current) => current.map((form) => {
      if (form.id !== formId) return form;
      return {
        ...form,
        links: form.links.map((link) => (link.id === linkId ? { ...link, ...patch } : link)),
      };
    }));
  }

  async function saveForm(form: FormDraft) {
    const name = form.name.trim();
    if (!name) {
      toast.error('先寫表格名稱');
      return;
    }
    const preparedFields = prepareFields(form.fields);
    if (!preparedFields.ok) {
      toast.error('message' in preparedFields ? preparedFields.message : '欄位設定不正確');
      return;
    }
    const prepared = prepareLinks(form.links);
    if (!prepared.ok) {
      toast.error('message' in prepared ? prepared.message : '連結設定不正確');
      return;
    }
    if (prepared.links.length > 0) {
      const slugs = prepared.links.map((link) => inquiryLinkSlug(link.slugPrefix, link.slugCode));
      const existingSlugs = await supabase.from('inquiry_form_links').select('id, slug').in('slug', slugs);
      if (existingSlugs.error) {
        toast.error('未能核對連結網址', { description: existingSlugs.error.message });
        return;
      }
      const taken = ((existingSlugs.data || []) as { id: string; slug: string }[])
        .filter((row) => !prepared.links.some((link) => link.id === row.id));
      if (taken.length > 0) {
        toast.error('這條網址已有人用，請改前半段或換一組編號');
        return;
      }
    }
    const opensAt = zonedInputToIso(form.opensAt, form.timezone);
    const closesAt = zonedInputToIso(form.closesAt, form.timezone);
    if (opensAt && closesAt && new Date(opensAt) >= new Date(closesAt)) {
      toast.error('停止收表時間要遲過開始收表時間');
      return;
    }
    const maxEntries = form.maxEntries.trim() ? Number(form.maxEntries) : null;
    if (maxEntries !== null && (!Number.isInteger(maxEntries) || maxEntries <= 0)) {
      toast.error('回覆上限要填正整數');
      return;
    }
    if (form.confirmationType === 'redirect' && !/^https?:\/\//i.test(form.redirectUrl.trim())) {
      toast.error('轉到其他頁面的網址要以 https:// 開始');
      return;
    }
    const notificationRecipients = splitEmails(form.notificationRecipientsText);
    if (form.notificationEnabled && notificationRecipients.length === 0) {
      toast.error('開啟通知電郵前，先加入最少一個收件人');
      return;
    }
    if (notificationRecipients.some((email) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) {
      toast.error('通知收件人有電郵格式不正確');
      return;
    }
    const emailFieldIds = new Set(preparedFields.fields.filter((field) => field.fieldType === 'email').map((field) => field.id));
    if (form.autoresponderEnabled && !emailFieldIds.has(form.autoresponderRecipientFieldId)) {
      toast.error('自動回覆要揀一個電郵欄位做收件人');
      return;
    }
    if (form.asanaEnabled && (!form.asanaProjectGid.trim() || !form.asanaAssigneeGid.trim())) {
      toast.error('開啟 Asana 前，先揀專案和負責人');
      return;
    }
    setSavingId(form.id);
    const now = new Date().toISOString();
    const staffId = systemUser?.staff_id && /^[0-9a-f-]{36}$/i.test(systemUser.staff_id) ? systemUser.staff_id : null;
    const formPayload = {
      name,
      description: form.description.trim(),
      department: form.department,
      language_code: form.languageCode,
      timezone: form.timezone,
      published: form.published,
      submit_button_text: form.submitButtonText.trim() || '送出',
      label_alignment: form.labelAlignment,
      submit_alignment: form.submitAlignment,
      confirmation_type: form.confirmationType,
      confirmation_message: form.confirmationMessage.trim(),
      redirect_url: form.redirectUrl.trim(),
      opens_at: opensAt,
      closes_at: closesAt,
      max_entries: maxEntries,
      one_entry_per_ip: form.oneEntryPerIp,
      notification_enabled: form.notificationEnabled,
      notification_recipients: notificationRecipients,
      notification_reply_to_field_id: emailFieldIds.has(form.notificationReplyToFieldId) ? form.notificationReplyToFieldId : null,
      notification_subject: form.notificationSubject.trim() || '新表格回覆 — {{form_name}}',
      notification_show_empty_fields: form.notificationShowEmptyFields,
      notification_include_ip: form.notificationIncludeIp,
      notification_include_referrer: form.notificationIncludeReferrer,
      autoresponder_enabled: form.autoresponderEnabled,
      autoresponder_recipient_field_id: emailFieldIds.has(form.autoresponderRecipientFieldId) ? form.autoresponderRecipientFieldId : null,
      autoresponder_sender_name: form.autoresponderSenderName.trim(),
      autoresponder_reply_to: form.autoresponderReplyTo.trim(),
      autoresponder_subject: form.autoresponderSubject.trim() || '已收到你的 {{form_name}}',
      autoresponder_message: form.autoresponderMessage.trim(),
      autoresponder_include_copy: form.autoresponderIncludeCopy,
      asana_enabled: form.asanaEnabled,
      asana_project_gid: form.asanaProjectGid.trim(),
      asana_project_name: form.asanaProjectName.trim(),
      asana_assignee_gid: form.asanaAssigneeGid.trim(),
      asana_assignee_name: form.asanaAssigneeName.trim(),
      asana_assignee_email: form.asanaAssigneeEmail.trim(),
      asana_collaborator_gids: form.asanaCollaboratorGids,
      asana_task_name_template: form.asanaTaskNameTemplate.trim() || '{{form_name}}',
      updated_at: now,
    };
    let formId = form.id;
    let createdByName = form.createdByName;
    if (form.isNew) {
      const inserted = await supabase.from('inquiry_forms').insert({
        ...formPayload,
        created_by_staff_id: staffId,
        created_by_name: systemUser?.display_name || '',
      }).select('id, created_by_name, updated_at').single();
      if (inserted.error || !inserted.data) {
        setSavingId(null);
        toast.error('儲存失敗', { description: inserted.error?.message });
        return;
      }
      formId = inserted.data.id as string;
      createdByName = (inserted.data.created_by_name as string) || systemUser?.display_name || '';
    } else {
      const updated = await supabase.from('inquiry_forms').update(formPayload).eq('id', formId);
      if (updated.error) {
        setSavingId(null);
        toast.error('儲存失敗', { description: updated.error.message });
        return;
      }
    }
    const fieldError = await syncByForm('inquiry_form_fields', formId, fieldPayload(formId, preparedFields.fields, now));
    if (fieldError) {
      setForms((current) => current.map((item) => (item.id === form.id ? {
        ...item,
        id: formId,
        name,
        isNew: false,
        createdByName,
        updatedAt: now,
      } : item)));
      setSavingId(null);
      toast.error('表格已建立，欄位未寫入。再按儲存。', { description: fieldError });
      return;
    }
    const linkError = await syncByForm('inquiry_form_links', formId, linkPayload(formId, prepared.links, now));
    if (linkError) {
      setForms((current) => current.map((item) => (item.id === form.id ? {
        ...item,
        id: formId,
        name,
        fields: preparedFields.fields.map((field) => ({
          id: field.id,
          label: field.label,
          fieldType: field.fieldType,
          required: field.required,
          placeholder: field.placeholder,
          optionsText: field.options.join('\n'),
          fileMaxCount: field.fileMaxCount,
          fileMaxSizeMb: field.fileMaxSizeMb,
          fileAccept: field.fileAccept,
        })),
        isNew: false,
        createdByName,
        updatedAt: now,
      } : item)));
      setSavingId(null);
      toast.error('欄位已儲存，連結未寫入。再按儲存。', { description: linkError });
      return;
    }
    setForms((current) => current.map((item) => (item.id === form.id ? {
      ...item,
      id: formId,
      name,
      fields: preparedFields.fields.map((field) => ({
        id: field.id,
        label: field.label,
        fieldType: field.fieldType,
        required: field.required,
        placeholder: field.placeholder,
        optionsText: field.options.join('\n'),
        fileMaxCount: field.fileMaxCount,
        fileMaxSizeMb: field.fileMaxSizeMb,
        fileAccept: field.fileAccept,
      })),
      links: prepared.links.map((link) => ({
        ...link,
        savedSlug: inquiryLinkSlug(link.slugPrefix, link.slugCode),
      })),
      isNew: false,
      createdByName,
      updatedAt: now,
    } : item)));
    setSavingId(null);
    toast.success('已儲存');
  }

  async function setFormActive(form: FormDraft, active: boolean) {
    if (form.published === active) return;
    updateForm(form.id, { published: active });
    if (form.isNew) return;
    const { error } = await supabase
      .from('inquiry_forms')
      .update({ published: active, updated_at: new Date().toISOString() })
      .eq('id', form.id);
    if (error) {
      updateForm(form.id, { published: form.published });
      toast.error('未能更新狀態', { description: error.message });
      return;
    }
    toast.success(active ? '已啟用' : '已停用');
  }

  function discardUnsavedForm(form: FormDraft) {
    if (!form.isNew) return;
    setForms((current) => current.filter((item) => item.id !== form.id));
    setSelectedId((current) => (current === form.id ? null : current));
  }

  function canDeleteForm(form: FormDraft): boolean {
    if (form.isNew) return true;
    if (!receivedFormIds) return false;
    return !receivedFormIds.has(form.id);
  }

  function openCopyDialog(form: FormDraft) {
    setCopySourceId(form.id);
    setCopyParts(DEFAULT_INQUIRY_FORM_COPY_PARTS);
  }

  function confirmCopyForm() {
    const source = forms.find((form) => form.id === copySourceId);
    if (!source || !inquiryFormCopyHasPart(copyParts)) return;
    const draft = copyInquiryFormDraft(
      source,
      copyParts,
      systemUser?.display_name || '',
      forms.map((form) => form.name),
    );
    setForms((current) => [draft, ...current]);
    setSelectedId(draft.id);
    setPanels((current) => ({ ...current, [draft.id]: 'build' }));
    setCopySourceId(null);
    toast.success('已複製成新表，改完請儲存');
  }

  async function deleteUnusedForm(form: FormDraft) {
    if (!canDeleteForm(form) || deletingId) return;
    const label = form.name.trim() || '未命名表格';
    const ok = await appConfirm(`刪除「${label}」？這張表未收過回覆，刪除後欄位和連結都會一併拿走。`);
    if (!ok) return;
    if (form.isNew) {
      discardUnsavedForm(form);
      toast.success('已刪除表格');
      return;
    }
    setDeletingId(form.id);
    const { error } = await supabase.rpc('delete_unused_inquiry_form', { p_form_id: form.id });
    setDeletingId(null);
    if (error) {
      toast.error('未能刪除表格', { description: error.message });
      return;
    }
    setForms((current) => current.filter((item) => item.id !== form.id));
    setSelectedId((current) => (current === form.id ? null : current));
    toast.success('已刪除表格');
  }

  async function savePublicHosts() {
    const next: PublicHostDraft = {
      BW: { host: '', emailDomain: '' },
      FC: { host: '', emailDomain: '' },
      WP: { host: '', emailDomain: '' },
    };
    for (const department of FORM_DEPARTMENTS) {
      const host = normalizeInquiryPublicHost(hostDraft[department].host);
      const emailDomain = normalizeInquiryEmailDomain(hostDraft[department].emailDomain);
      if (host === null) {
        setHostError(`${department} 公開網域只填主機名稱，例如 form.winepassions.com。`);
        return;
      }
      if (emailDomain === null) {
        setHostError(`${department} 回覆電郵網域只留 @ 後面，例如 form.winepassions.com。寫 noreply@form.winepassions.com 都會自動取走前面。`);
        return;
      }
      if ((host && isInquiryAppHost(host)) || (emailDomain && isInquiryAppHost(emailDomain))) {
        setHostError('唔好填 bwteam-marketing.com。BW、FC、WP 都要用自己的子網域。');
        return;
      }
      next[department] = { host, emailDomain };
    }
    const seen = new Map<string, FormDepartment>();
    for (const department of FORM_DEPARTMENTS) {
      for (const value of [next[department].host, next[department].emailDomain]) {
        if (!value) continue;
        const owner = seen.get(value);
        if (owner && owner !== department) {
          setHostError('不同部門唔可以用同一個網域。');
          return;
        }
        seen.set(value, department);
      }
    }
    setSavingHosts(true);
    setHostError('');
    const now = new Date().toISOString();
    const { error } = await supabase.from('inquiry_public_hosts').upsert(
      FORM_DEPARTMENTS.map((department) => ({
        department,
        host: next[department].host,
        email_domain: next[department].emailDomain,
        updated_at: now,
      })),
      { onConflict: 'department' },
    );
    setSavingHosts(false);
    if (error) {
      setHostError(error.message);
      return;
    }
    setPublicHosts(next);
    setHostDraft(next);
    toast.success('已儲存公開網域同回覆電郵網域');
  }

  const selectedForm = forms.find((form) => form.id === selectedId) ?? null;

  const tutorialButton = (
    <button
      type="button"
      className={isModern
        ? 'm-btn'
        : 'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-[14px] font-medium text-slate-900 hover:bg-slate-50'}
      onClick={() => setTutorialOpen(true)}
    >
      <CircleHelp size={16} /> 教學
    </button>
  );

  const addFormButton = (
    <button
      type="button"
      className={isModern
        ? 'm-btn m-btn-primary'
        : 'inline-flex min-h-11 items-center gap-1.5 rounded-md bg-sky-700 px-3 text-[14px] font-medium text-white hover:bg-sky-800'}
      onClick={() => {
        const draft = createFormDraft(systemUser?.display_name || '');
        setForms((current) => [draft, ...current]);
        setSelectedId(draft.id);
        setPanels((current) => ({ ...current, [draft.id]: 'build' }));
      }}
    >
      <Plus size={16} /> 新增表格
    </button>
  );

  return (
    <div className="flex h-[calc(100dvh-var(--app-top-h)-3rem)] flex-col gap-2 overflow-hidden">
      <div className="shrink-0">
        <PageHeader
          kicker="網站系統"
          title="表格設定"
          description="設定查詢表格的欄位、通知、Asana 同發佈連結。"
          actions={(
            <>
              {tutorialButton}
              {addFormButton}
            </>
          )}
        />
      </div>
      <FormBuildTutorialDialog open={tutorialOpen} onOpenChange={setTutorialOpen} />
      <FormCopyDialog
        open={Boolean(copySourceId)}
        formName={forms.find((form) => form.id === copySourceId)?.name || ''}
        parts={copyParts}
        onPartsChange={setCopyParts}
        onOpenChange={(open) => {
          if (!open) setCopySourceId(null);
        }}
        onConfirm={confirmCopyForm}
      />
      {loadError && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] text-rose-800">{loadError}</p>}
      {selectedForm ? (
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_240px] gap-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)]">
        {(() => {
          const form = selectedForm;
          const panel = panels[form.id] || 'build';
          const emailFields = form.fields.filter((field) => field.fieldType === 'email' && field.label.trim());
          return (
          <>
          <article className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
              <button
                type="button"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-[14px] font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700"
                onClick={() => setSelectedId(null)}
              >
                <ArrowLeft size={16} />
                表格
              </button>
              <label className="sr-only" htmlFor={`form-name-${form.id}`}>表格名稱</label>
              <input
                id={`form-name-${form.id}`}
                className="min-h-11 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-[18px] font-semibold text-slate-950 outline-none focus:border-sky-600 focus:bg-white"
                value={form.name}
                placeholder="表格名稱"
                onChange={(event) => updateForm(form.id, { name: event.target.value })}
              />
              <div className="inline-flex min-h-11 overflow-hidden rounded-md border border-slate-300" role="group" aria-label="表格狀態">
                <button
                  type="button"
                  aria-pressed={form.published}
                  className={`px-3 text-[14px] font-medium ${form.published ? 'bg-sky-700 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
                  onClick={() => void setFormActive(form, true)}
                >
                  啟用
                </button>
                <button
                  type="button"
                  aria-pressed={!form.published}
                  className={`border-l border-slate-300 px-3 text-[14px] font-medium ${form.published ? 'bg-white text-slate-700 hover:bg-slate-50' : 'bg-slate-800 text-white'}`}
                  onClick={() => void setFormActive(form, false)}
                >
                  停用
                </button>
              </div>
              {form.isNew && (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-md px-3 text-[14px] text-slate-700 hover:bg-slate-100"
                  onClick={() => discardUnsavedForm(form)}
                >
                  捨棄
                </button>
              )}
              {!form.isNew && canDeleteForm(form) && (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-[14px] text-rose-800 hover:bg-rose-50 disabled:opacity-60"
                  disabled={deletingId === form.id}
                  onClick={() => void deleteUnusedForm(form)}
                >
                  <Trash2 size={16} />
                  {deletingId === form.id ? '刪除中…' : '刪除'}
                </button>
              )}
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-md bg-slate-900 px-4 text-[14px] font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                disabled={savingId === form.id}
                onClick={() => void saveForm(form)}
              >
                {savingId === form.id ? '儲存中…' : '儲存'}
              </button>
            </div>
            <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 px-2 py-1.5" role="tablist" aria-label={`${form.name || '未命名表格'}設定`}>
              {([
                ['build', '欄位', FileText],
                ['settings', '表格設定', Settings2],
                ['notifications', '通知與回覆', Bell],
                ['asana', 'Asana', ListTodo],
                ['links', '發佈連結', Link2],
              ] as const).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={panel === id}
                  className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-left text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 ${
                    panel === id ? 'bg-sky-50 text-sky-950' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                  onClick={() => setPanels((current) => ({ ...current, [form.id]: id }))}
                >
                  <Icon size={16} /> {label}
                </button>
              ))}
            </div>
            <div className={`min-h-0 min-w-0 flex-1 ${panel === 'build' ? 'overflow-hidden' : 'overflow-auto p-4'}`}>
            {panel === 'build' && (
              <FieldBuilder
                form={form}
                expandedFieldId={expandedFieldId}
                onToggleField={(fieldId) => setExpandedFieldId((current) => current === fieldId ? null : fieldId)}
                onInsert={(fieldType, index) => insertField(form.id, fieldType, index)}
                onReorder={(from, to) => reorderFields(form.id, from, to)}
                onUpdateField={(fieldId, patch) => updateField(form.id, fieldId, patch)}
                onRemoveField={(fieldId) => {
                  updateForm(form.id, { fields: form.fields.filter((item) => item.id !== fieldId) });
                  setExpandedFieldId((current) => current === fieldId ? null : current);
                }}
              />
            )}
            {panel === 'settings' && (
              <div className="mt-4 space-y-5">
                <section className="rounded-md border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-semibold text-slate-950">基本資料</h3>
                      <p className="mt-1 text-[13px] text-slate-600">設定分類、客人看到的說明和語言。</p>
                    </div>
                  </div>
                  <label className={fieldLabelClass}>
                    分類
                    <select
                      className={`${inputClass} mt-1`}
                      value={form.department}
                      onChange={(event) => updateForm(form.id, { department: formDepartment(event.target.value) })}
                    >
                      {FORM_DEPARTMENTS.map((department) => (
                        <option key={department} value={department}>{department}</option>
                      ))}
                    </select>
                  </label>
                  <label className={`${fieldLabelClass} mt-4`}>
                    表格說明
                    <textarea
                      className={`${inputClass} mt-1 min-h-24 py-2`}
                      value={form.description}
                      placeholder="告訴客人這份表格的用途、截止日期或注意事項"
                      onChange={(event) => updateForm(form.id, { description: event.target.value })}
                    />
                  </label>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <label className={fieldLabelClass}>
                      語言
                      <select className={`${inputClass} mt-1`} value={form.languageCode} onChange={(event) => updateForm(form.id, { languageCode: event.target.value as 'zh-Hant' | 'en' })}>
                        <option value="zh-Hant">繁體中文</option>
                        <option value="en">English</option>
                      </select>
                    </label>
                    <label className={fieldLabelClass}>
                      時區
                      <select className={`${inputClass} mt-1`} value={form.timezone} onChange={(event) => updateForm(form.id, { timezone: event.target.value })}>
                        <option value="Asia/Hong_Kong">香港（Asia/Hong_Kong）</option>
                        <option value="Asia/Tokyo">東京（Asia/Tokyo）</option>
                        <option value="Europe/London">倫敦（Europe/London）</option>
                        <option value="America/New_York">紐約（America/New_York）</option>
                      </select>
                    </label>
                  </div>
                </section>

                <section className="rounded-md border border-slate-200 bg-white p-4">
                  <h3 className="text-[15px] font-semibold text-slate-950">顯示與按鈕</h3>
                  <div className="mt-3 grid gap-4 md:grid-cols-3">
                    <label className={fieldLabelClass}>
                      欄位名稱位置
                      <select className={`${inputClass} mt-1`} value={form.labelAlignment} onChange={(event) => updateForm(form.id, { labelAlignment: event.target.value as FormDraft['labelAlignment'] })}>
                        <option value="top">上方（手機最易讀）</option>
                        <option value="left">左邊</option>
                        <option value="right">右邊</option>
                      </select>
                    </label>
                    <label className={fieldLabelClass}>
                      送出按鈕文字
                      <input className={`${inputClass} mt-1`} value={form.submitButtonText} onChange={(event) => updateForm(form.id, { submitButtonText: event.target.value })} />
                    </label>
                    <label className={fieldLabelClass}>
                      按鈕位置
                      <select className={`${inputClass} mt-1`} value={form.submitAlignment} onChange={(event) => updateForm(form.id, { submitAlignment: event.target.value as FormDraft['submitAlignment'] })}>
                        <option value="left">左</option>
                        <option value="center">中</option>
                        <option value="right">右</option>
                      </select>
                    </label>
                  </div>
                </section>

                <section className="rounded-md border border-slate-200 bg-white p-4">
                  <h3 className="text-[15px] font-semibold text-slate-950">送出之後</h3>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900">
                      <input type="radio" name={`confirmation-${form.id}`} checked={form.confirmationType === 'message'} onChange={() => updateForm(form.id, { confirmationType: 'message' })} />
                      顯示成功訊息
                    </label>
                    <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900">
                      <input type="radio" name={`confirmation-${form.id}`} checked={form.confirmationType === 'redirect'} onChange={() => updateForm(form.id, { confirmationType: 'redirect' })} />
                      轉到其他頁面
                    </label>
                  </div>
                  {form.confirmationType === 'message' ? (
                    <label className={`${fieldLabelClass} mt-3`}>
                      成功訊息
                      <textarea className={`${inputClass} mt-1 min-h-20 py-2`} value={form.confirmationMessage} onChange={(event) => updateForm(form.id, { confirmationMessage: event.target.value })} />
                    </label>
                  ) : (
                    <label className={`${fieldLabelClass} mt-3`}>
                      跳轉網址
                      <input className={`${inputClass} mt-1`} type="url" value={form.redirectUrl} placeholder="https://" onChange={(event) => updateForm(form.id, { redirectUrl: event.target.value })} />
                    </label>
                  )}
                </section>

                <section className="rounded-md border border-slate-200 bg-white p-4">
                  <h3 className="text-[15px] font-semibold text-slate-950">收表限制與防濫用</h3>
                  <p className="mt-1 text-[13px] text-slate-600">每份表格都已啟用隱藏防機械人欄位、最短填寫時間和每分鐘限速。</p>
                  <div className="mt-3 grid gap-4 md:grid-cols-3">
                    <label className={fieldLabelClass}>
                      開始收表
                      <input className={`${inputClass} mt-1`} type="datetime-local" value={form.opensAt} onChange={(event) => updateForm(form.id, { opensAt: event.target.value })} />
                    </label>
                    <label className={fieldLabelClass}>
                      停止收表
                      <input className={`${inputClass} mt-1`} type="datetime-local" value={form.closesAt} onChange={(event) => updateForm(form.id, { closesAt: event.target.value })} />
                    </label>
                    <label className={fieldLabelClass}>
                      回覆上限
                      <input className={`${inputClass} mt-1`} type="number" min="1" value={form.maxEntries} placeholder="不限" onChange={(event) => updateForm(form.id, { maxEntries: event.target.value })} />
                    </label>
                  </div>
                  <label className="mt-3 flex min-h-11 items-center gap-2 text-[14px] text-slate-900">
                    <input type="checkbox" className="h-4 w-4" checked={form.oneEntryPerIp} onChange={(event) => updateForm(form.id, { oneEntryPerIp: event.target.checked })} />
                    同一個 IP 只可以送出一次
                  </label>
                </section>
              </div>
            )}

            {panel === 'notifications' && (
              <div className="mt-4 grid gap-4 xl:grid-cols-2">
                <section className="rounded-md border border-sky-200 bg-sky-50/50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-semibold text-sky-950">新回覆通知</h3>
                      <p className="mt-1 text-[13px] text-slate-600">客人送出後，寄一封完整回覆給同事。</p>
                    </div>
                    <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900">
                      <input type="checkbox" className="h-4 w-4" checked={form.notificationEnabled} onChange={(event) => updateForm(form.id, { notificationEnabled: event.target.checked })} />
                      啟用
                    </label>
                  </div>
                  <div className={`mt-4 space-y-4 ${form.notificationEnabled ? '' : 'opacity-50'}`}>
                    <label className={fieldLabelClass}>
                      收件人電郵（一行一個）
                      <textarea className={`${inputClass} mt-1 min-h-24 py-2`} disabled={!form.notificationEnabled} value={form.notificationRecipientsText} onChange={(event) => updateForm(form.id, { notificationRecipientsText: event.target.value })} />
                    </label>
                    <label className={fieldLabelClass}>
                      Reply-to 用哪個客人電郵欄位
                      <select className={`${inputClass} mt-1`} disabled={!form.notificationEnabled} value={form.notificationReplyToFieldId} onChange={(event) => updateForm(form.id, { notificationReplyToFieldId: event.target.value })}>
                        <option value="">不用 Reply-to</option>
                        {emailFields.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
                      </select>
                    </label>
                    <TokenComposer
                      label="電郵主旨"
                      form={form}
                      disabled={!form.notificationEnabled}
                      value={form.notificationSubject}
                      onChange={(value) => updateForm(form.id, { notificationSubject: value })}
                    />
                    <div className="space-y-1">
                      <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900"><input type="checkbox" className="h-4 w-4" disabled={!form.notificationEnabled} checked={form.notificationShowEmptyFields} onChange={(event) => updateForm(form.id, { notificationShowEmptyFields: event.target.checked })} />顯示空白欄位</label>
                      <p className="flex min-h-11 items-center text-[14px] text-slate-800">通知會寫上連結所屬網站、表格連結，以及追蹤到的來源頁面。</p>
                      <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900"><input type="checkbox" className="h-4 w-4" disabled={!form.notificationEnabled} checked={form.notificationIncludeIp} onChange={(event) => updateForm(form.id, { notificationIncludeIp: event.target.checked })} />包括訪客 IP</label>
                    </div>
                  </div>
                </section>

                <section className="rounded-md border border-violet-200 bg-violet-50/50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-semibold text-violet-950">自動回覆客人</h3>
                      <p className="mt-1 text-[13px] text-slate-600">收到表格後，自動寄確認信給客人。</p>
                    </div>
                    <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900">
                      <input type="checkbox" className="h-4 w-4" checked={form.autoresponderEnabled} onChange={(event) => updateForm(form.id, { autoresponderEnabled: event.target.checked })} />
                      啟用
                    </label>
                  </div>
                  <div className={`mt-4 space-y-4 ${form.autoresponderEnabled ? '' : 'opacity-50'}`}>
                    <label className={fieldLabelClass}>
                      寄去哪個電郵欄位
                      <select className={`${inputClass} mt-1`} disabled={!form.autoresponderEnabled} value={form.autoresponderRecipientFieldId} onChange={(event) => updateForm(form.id, { autoresponderRecipientFieldId: event.target.value })}>
                        <option value="">請選擇</option>
                        {emailFields.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
                      </select>
                    </label>
                    {emailFields.length === 0 && <p className="text-[13px] text-amber-800">先在「欄位」加入電郵欄位，才可以開自動回覆。</p>}
                    <p className="text-[13px] leading-5 text-slate-700">
                      寄件地址：{publicHosts[form.department].emailDomain ? `noreply@${publicHosts[form.department].emailDomain}` : '未設定這個部門的回覆電郵網域'}。全部這個部門的表格都用這個地址寄出。
                    </p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className={fieldLabelClass}>寄件人名稱<input className={`${inputClass} mt-1`} disabled={!form.autoresponderEnabled} value={form.autoresponderSenderName} placeholder="例如 Wine Passions" onChange={(event) => updateForm(form.id, { autoresponderSenderName: event.target.value })} /></label>
                      <label className={fieldLabelClass}>客人回覆到<input className={`${inputClass} mt-1`} type="email" disabled={!form.autoresponderEnabled} value={form.autoresponderReplyTo} placeholder="sales@example.com" onChange={(event) => updateForm(form.id, { autoresponderReplyTo: event.target.value })} /></label>
                    </div>
                    <TokenComposer
                      label="電郵主旨"
                      form={form}
                      disabled={!form.autoresponderEnabled}
                      value={form.autoresponderSubject}
                      onChange={(value) => updateForm(form.id, { autoresponderSubject: value })}
                    />
                    <TokenComposer
                      label="電郵內容"
                      form={form}
                      multiline
                      disabled={!form.autoresponderEnabled}
                      value={form.autoresponderMessage}
                      onChange={(value) => updateForm(form.id, { autoresponderMessage: value })}
                    />
                    <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900"><input type="checkbox" className="h-4 w-4" disabled={!form.autoresponderEnabled} checked={form.autoresponderIncludeCopy} onChange={(event) => updateForm(form.id, { autoresponderIncludeCopy: event.target.checked })} />附上客人送出的資料副本</label>
                  </div>
                </section>
              </div>
            )}

            {panel === 'asana' && (
              <section className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-semibold text-slate-950">送出後開 Asana task</h3>
                    <p className="mt-1 max-w-2xl text-[13px] leading-5 text-slate-600">
                      這份表格的每份回覆會直接開一條 task。不用再讀電郵，也不用關鍵字。專案、負責人和 collaborator 都在這裡設定。每條 task 都會寫入來源頁面同訪客 IP。
                    </p>
                  </div>
                  <label className="flex min-h-11 items-center gap-2 text-[14px] text-slate-900">
                    <input type="checkbox" className="h-4 w-4" checked={form.asanaEnabled} onChange={(event) => updateForm(form.id, { asanaEnabled: event.target.checked })} />
                    啟用
                  </label>
                </div>
                {asanaDirectoryError && <p className="mt-3 text-[13px] text-rose-800">未能載入 Asana 名單：{asanaDirectoryError}</p>}
                <div className={`mt-4 space-y-4 ${form.asanaEnabled ? '' : 'opacity-50'}`}>
                  <label className={fieldLabelClass}>
                    專案
                    <select
                      className={`${inputClass} mt-1`}
                      disabled={!form.asanaEnabled}
                      value={form.asanaProjectGid}
                      onChange={(event) => {
                        const project = asanaProjects.find((item) => item.gid === event.target.value);
                        updateForm(form.id, { asanaProjectGid: project?.gid || '', asanaProjectName: project?.name || '' });
                      }}
                    >
                      <option value="">{form.asanaProjectName || '選擇專案'}</option>
                      {asanaProjects.map((project) => <option key={project.gid} value={project.gid}>{project.name}</option>)}
                    </select>
                  </label>
                  <div>
                    <p className={fieldLabelClass}>負責人</p>
                    {form.asanaAssigneeGid && (
                      <div className="mt-1 flex min-h-11 items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50 px-3">
                        <p className="text-[14px] text-slate-950">
                          {form.asanaAssigneeName || form.asanaAssigneeEmail}
                          {form.asanaAssigneeName && form.asanaAssigneeEmail ? <span className="mt-0.5 block text-[12px] text-slate-600">{form.asanaAssigneeEmail}</span> : null}
                        </p>
                        <button
                          type="button"
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-sky-100"
                          aria-label="清除負責人"
                          disabled={!form.asanaEnabled}
                          onClick={() => updateForm(form.id, { asanaAssigneeGid: '', asanaAssigneeName: '', asanaAssigneeEmail: '' })}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )}
                    <div className="mt-2">
                      <PersonSearch
                        people={asanaPeople}
                        disabled={!form.asanaEnabled}
                        placeholder="搜尋負責人姓名或電郵"
                        excludeGids={form.asanaAssigneeGid ? [form.asanaAssigneeGid] : []}
                        onPick={(person) => updateForm(form.id, {
                          asanaAssigneeGid: person.gid,
                          asanaAssigneeName: person.name,
                          asanaAssigneeEmail: person.email,
                        })}
                      />
                    </div>
                  </div>
                  <div>
                    <p className={fieldLabelClass}>額外 collaborator</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {form.asanaCollaboratorGids.map((gid) => {
                        const person = asanaPeople.find((item) => item.gid === gid);
                        return (
                          <button
                            key={gid}
                            type="button"
                            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[13px] text-slate-900"
                            onClick={() => updateForm(form.id, { asanaCollaboratorGids: form.asanaCollaboratorGids.filter((item) => item !== gid) })}
                          >
                            {person ? personLabel(person) : gid} <X size={13} />
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-2">
                      <PersonSearch
                        people={asanaPeople}
                        disabled={!form.asanaEnabled}
                        placeholder="搜尋 collaborator 姓名或電郵"
                        excludeGids={[form.asanaAssigneeGid, ...form.asanaCollaboratorGids].filter(Boolean)}
                        onPick={(person) => updateForm(form.id, { asanaCollaboratorGids: [...form.asanaCollaboratorGids, person.gid] })}
                      />
                    </div>
                  </div>
                  <div>
                    <p className={fieldLabelClass}>Task 名稱</p>
                    <p className="mt-1 text-[13px] leading-5 text-slate-600">
                      跟該部門 Asana 專案現有的寫法。BW 是「地區 品牌 姓名稱謂 電話 分類 面積」，例如「上環 Dismantle 黃太太 6176 7313 餐飲店舖 1800尺」。FC 是「FC Catering、FC Lunch Box、FCP 或 FC Consulting Marketing - 姓名 電話 公司」。WP 是「B2B event、Wine Partner 或 Wine Passions - 姓名 電話 公司」。
                    </p>
                  </div>
                  <p className="text-[13px] leading-5 text-slate-600">回覆內容和上載檔案會放進 task。</p>
                </div>
              </section>
            )}

            {panel === 'links' && (
            <div className="mt-4 space-y-3">
              {form.links.map((link, index) => {
                const slug = inquiryLinkSlug(link.slugPrefix, link.slugCode);
                const linkHost = departmentPublicHost(form.department, publicHosts);
                const publicUrl = slug && linkHost ? inquiryPublicUrl(slug, linkHost) : '';
                const slugReady = Boolean(link.savedSlug) && link.savedSlug === slug;
                return (
                  <div key={link.id} className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-slate-800">連結 {index + 1}</p>
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center rounded-md px-2 text-[13px] text-slate-700 hover:bg-white"
                        onClick={() => updateForm(form.id, { links: form.links.filter((item) => item.id !== link.id) })}
                      >
                        移除
                      </button>
                    </div>
                    <p className="mb-1 text-[13px] text-slate-700">放在哪個網站</p>
                    <WebsiteSearch
                      sites={sites}
                      selectedId={link.websiteId}
                      onPick={(site) => updateLink(form.id, link.id, { websiteId: site?.id || '' })}
                    />
                    {sitesLoading && <p className="mt-1 text-[12px] text-slate-500">網站列表載入中…</p>}
                    <label className="mt-3 block text-[13px] text-slate-700" htmlFor={`link-slug-${link.id}`}>網址</label>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <input
                        id={`link-slug-${link.id}`}
                        className={`${inputClass} min-w-0 flex-1 font-mono`}
                        value={link.slugPrefix}
                        placeholder="wine-b2b_event-"
                        spellCheck={false}
                        onChange={(event) => updateLink(form.id, link.id, { slugPrefix: normalizeInquirySlugPrefix(event.target.value) })}
                      />
                      <span className="inline-flex min-h-11 items-center rounded-md border border-slate-300 bg-white px-3 font-mono text-[14px] text-slate-900">{link.slugCode}</span>
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-900 hover:bg-slate-100"
                        onClick={() => updateLink(form.id, link.id, { slugCode: createInquirySlugCode() })}
                      >
                        換編號
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <p className="min-w-0 flex-1 break-all text-[13px] text-slate-700">{publicUrl ? `${publicUrl}${slugReady ? '' : '（儲存後才可以複製）'}` : slug ? `未設定 ${form.department} 公開網域` : '先寫網址前半，例如 wine-b2b_event-'}</p>
                      {slugReady && (
                        <>
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-900 hover:bg-slate-100"
                          onClick={() => {
                            void navigator.clipboard.writeText(publicUrl);
                            toast.success('已複製連結');
                          }}
                        >
                          <Copy size={14} /> 複製
                        </button>
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-900 hover:bg-slate-100"
                          onClick={() => {
                            const code = `<iframe src="${publicUrl}" title="${form.name || 'Inquiry form'}" style="width:100%;min-height:720px;border:0" loading="lazy"></iframe>`;
                            void navigator.clipboard.writeText(code);
                            toast.success('已複製嵌入碼');
                          }}
                        >
                          <Code2 size={14} /> 嵌入網站
                        </button>
                        </>
                      )}
                    </div>
                    <p className="mt-2 text-[13px] text-slate-600">
                      {linkHost ? `地址欄用 ${linkHost}。` : `未設定 ${form.department} 公開網域。`}
                      {publicHosts[form.department].emailDomain ? ` 回覆電郵由 noreply@${publicHosts[form.department].emailDomain} 寄出。` : ' 未設定回覆電郵網域。'}
                    </p>
                  </div>
                );
              })}
              {form.links.length === 0 && <p className="text-[14px] text-slate-600">未有發佈連結。先加一條，再揀它放在哪個網站。</p>}
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-[14px] text-slate-900 hover:bg-slate-100"
                onClick={() => updateForm(form.id, {
                  links: [...form.links, { id: crypto.randomUUID(), websiteId: '', slugPrefix: '', slugCode: createInquirySlugCode(), savedSlug: '' }],
                })}
              >
                <Plus size={16} /> 加一條連結
              </button>
            </div>
            )}
            </div>
          </article>
          <aside className="min-h-0 overflow-auto rounded-lg border border-slate-200 bg-[#eef3f8] p-3">
            <p className="mb-2 text-[13px] font-semibold text-slate-700">客人會見到</p>
            <FormPreview form={form} />
          </aside>
          </>
          );
        })()}
      </div>
      ) : (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
        <section className="shrink-0 border-b border-slate-200 bg-slate-50">
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100"
            aria-expanded={hostsOpen}
            onClick={() => setHostsOpen((open) => !open)}
          >
            <ChevronDown size={16} className={`shrink-0 text-slate-600 ${hostsOpen ? '' : '-rotate-90'}`} />
            <span className="shrink-0 text-[14px] font-semibold text-slate-950">BW / FC / WP 公開網域同回覆電郵</span>
            {!hostsOpen && (
              <span className="min-w-0 truncate text-[12px] text-slate-600">
                {FORM_DEPARTMENTS.map((department) => `${department} ${hostDraft[department].host || '未設定'}`).join(' · ')}
              </span>
            )}
          </button>
          {hostsOpen && (
          <div className="px-3 pb-3">
          <p className="max-w-3xl text-[13px] leading-5 text-slate-600">公開網址會係 https://公開網域/inquiry/…。回覆電郵網域填 form.winepassions.com 就得，寫 noreply@form.winepassions.com 都會自動只留後面。信由 noreply@該網域 寄出，Resend 要已驗證該網域。唔好填主站本身，亦唔再用 bwteam-marketing.com。</p>
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            {FORM_DEPARTMENTS.map((department) => (
              <div key={department} className="rounded-md border border-slate-200 bg-white p-3">
                <p className="text-[14px] font-semibold text-slate-950">{department}</p>
                <label className={`${fieldLabelClass} mt-2`}>
                  公開網域
                  <input
                    className={`${inputClass} mt-1`}
                    value={hostDraft[department].host}
                    placeholder={HOST_PLACEHOLDER[department]}
                    spellCheck={false}
                    autoCapitalize="none"
                    aria-label={`${department} 公開網域`}
                    onChange={(event) => setHostDraft((current) => ({
                      ...current,
                      [department]: { ...current[department], host: event.target.value },
                    }))}
                  />
                </label>
                <label className={`${fieldLabelClass} mt-3`}>
                  回覆電郵網域
                  <input
                    className={`${inputClass} mt-1`}
                    value={hostDraft[department].emailDomain}
                    placeholder={HOST_PLACEHOLDER[department]}
                    spellCheck={false}
                    autoCapitalize="none"
                    aria-label={`${department} 回覆電郵網域`}
                    onChange={(event) => setHostDraft((current) => ({
                      ...current,
                      [department]: { ...current[department], emailDomain: event.target.value },
                    }))}
                  />
                </label>
              </div>
            ))}
          </div>
          {hostError && <p className="mt-2 text-[13px] text-rose-800" role="alert">{hostError}</p>}
          <button
            type="button"
            className="mt-3 inline-flex min-h-11 items-center rounded-md bg-slate-900 px-4 text-[14px] font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            disabled={savingHosts}
            onClick={() => void savePublicHosts()}
          >
            {savingHosts ? '儲存中…' : '儲存網域'}
          </button>
          </div>
          )}
        </section>
        <div className="page-filter-controls flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          <input
            className={`${inputClass} min-w-[220px] max-w-sm flex-1`}
            value={query}
            placeholder="搜尋表格、網站或連結"
            aria-label="搜尋表格"
            onChange={(event) => setQuery(event.target.value)}
          />
          <PagePillGroup aria-label="表格分類">
            {(['all', ...FORM_DEPARTMENTS] as const).map((department) => {
              const count = department === 'all'
                ? searchedForms.length
                : searchedForms.filter((form) => form.department === department).length;
              const active = departmentFilter === department;
              return (
                <button
                  key={department}
                  type="button"
                  aria-pressed={active}
                  className={pagePillClass(active, 'bg-sky-700 text-white')}
                  onClick={() => setDepartmentFilter(department)}
                >
                  {department === 'all' ? '全部' : department} {count}
                </button>
              );
            })}
          </PagePillGroup>
        </div>
        <div className="px-3 py-2">
          <PageFilterResultBar
            filteredCount={visibleForms.length}
            totalCount={forms.length}
            onReset={() => {
              setQuery('');
              setDepartmentFilter('all');
            }}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[920px] table-fixed border-separate border-spacing-0 text-left">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="text-[13px] font-semibold text-slate-700">
                <th className="w-[200px] border-b border-slate-200 px-3 py-2">表格</th>
                <th className="w-14 border-b border-slate-200 px-3 py-2">分類</th>
                <th className="w-20 whitespace-nowrap border-b border-slate-200 px-2 py-2">狀態</th>
                <th className="border-b border-slate-200 px-3 py-2">網站連結</th>
                <th className="w-[220px] whitespace-nowrap border-b border-slate-200 px-2 py-2"><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-[14px] text-slate-600">載入中…</td>
                </tr>
              )}
              {!loading && visibleForms.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-[14px] text-slate-600">未有表格</td>
                </tr>
              )}
              {visibleForms.map((item) => {
                const links = item.links.map((link) => formLinkSummary(link, sites, departmentPublicHost(item.department, publicHosts)));
                return (
                  <tr
                    key={item.id}
                    className="cursor-pointer hover:bg-sky-50"
                    onClick={() => setSelectedId(item.id)}
                  >
                    <td className="border-b border-slate-100 px-3 py-1.5 align-middle">
                      <p className="line-clamp-2 text-[14px] font-semibold leading-5 text-slate-950" title={item.name.trim() || '未命名表格'}>{item.name.trim() || '未命名表格'}</p>
                      {item.description.trim() && <p className="truncate text-[12px] leading-4 text-slate-500" title={item.description.trim()}>{item.description.trim()}</p>}
                    </td>
                    <td className="whitespace-nowrap border-b border-slate-100 px-3 py-1.5 align-middle">
                      <span className={`inline-flex rounded px-1.5 py-0.5 text-[12px] font-bold ${DEPT_BADGE[item.department]}`}>{item.department}</span>
                    </td>
                    <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 align-middle text-[13px] font-medium">
                      <p className={item.isNew ? 'text-amber-900' : item.published ? 'text-emerald-800' : 'text-slate-600'}>{item.isNew ? '未儲存' : item.published ? '啟用' : '停用'}</p>
                    </td>
                    <td className="border-b border-slate-100 px-3 py-1.5 align-middle">
                      {links.length === 0 ? (
                        <p className="text-[12px] text-slate-500">未有網站連結</p>
                      ) : (
                        <ul>
                          {links.map((link, linkIndex) => (
                            <li key={`${item.id}-link-${linkIndex}`} className="flex min-w-0 items-baseline gap-2 leading-4">
                              <span className="shrink-0 text-[12px] font-medium text-slate-900">{link.website}</span>
                              {link.url ? (
                                <a
                                  href={link.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="min-w-0 truncate text-[12px] text-sky-900 underline"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  {link.url}{link.live ? '' : '（未儲存）'}
                                </a>
                              ) : (
                                <span className="text-[12px] text-slate-500">{link.needsHost ? '未設定公開網域' : '網址未完成'}</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 align-middle">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          className="inline-flex h-8 items-center whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 text-[13px] font-medium text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700"
                          aria-label={`設定${item.name.trim() || '未命名表格'}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedId(item.id);
                          }}
                        >
                          設定
                        </button>
                        <button
                          type="button"
                          className="inline-flex h-8 items-center whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 text-[13px] font-medium text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700"
                          aria-label={`複製${item.name.trim() || '未命名表格'}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            openCopyDialog(item);
                          }}
                        >
                          複製
                        </button>
                        {canDeleteForm(item) && (
                          <button
                            type="button"
                            className="inline-flex h-8 items-center whitespace-nowrap rounded-md border border-rose-200 bg-white px-2.5 text-[13px] font-medium text-rose-800 hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-700 disabled:opacity-60"
                            aria-label={`刪除${item.name.trim() || '未命名表格'}`}
                            disabled={deletingId === item.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              void deleteUnusedForm(item);
                            }}
                          >
                            {deletingId === item.id ? '刪除中…' : '刪除'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
}
