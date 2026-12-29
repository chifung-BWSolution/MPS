import { createInquirySlugCode } from '@/lib/inquiryForm';
import type { InquiryFieldType } from '@/lib/inquiryForm';

export const INQUIRY_FORM_COPY_PARTS = [
  { id: 'fields', label: '欄位', hint: '題目、類型、選項和必填' },
  { id: 'settings', label: '表格設定', hint: '分類、說明、語言、按鈕和收表限制' },
  { id: 'notifications', label: '通知與回覆', hint: '同事通知和自動回覆客人' },
  { id: 'asana', label: 'Asana', hint: '專案、負責人和 task 名稱' },
  { id: 'links', label: '發佈連結', hint: '網站和網址前半，編號會重新產生' },
] as const;

export type InquiryFormCopyPart = (typeof INQUIRY_FORM_COPY_PARTS)[number]['id'];

export type InquiryFormCopyParts = Record<InquiryFormCopyPart, boolean>;

export const DEFAULT_INQUIRY_FORM_COPY_PARTS: InquiryFormCopyParts = {
  fields: true,
  settings: true,
  notifications: true,
  asana: true,
  links: true,
};

export type InquiryFormCopyField = {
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

export type InquiryFormCopyLink = {
  id: string;
  websiteId: string;
  slugPrefix: string;
  slugCode: string;
  savedSlug: string;
};

export type InquiryFormCopySource = {
  name: string;
  description: string;
  department: 'BW' | 'FC' | 'WP';
  languageCode: 'zh-Hant' | 'en';
  timezone: string;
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
  fields: InquiryFormCopyField[];
  links: InquiryFormCopyLink[];
};

export type InquiryFormCopyDraft = InquiryFormCopySource & {
  id: string;
  createdByName: string;
  updatedAt: null;
  published: false;
  isNew: true;
};

const DEFAULT_COPY_SETTINGS = {
  description: '',
  languageCode: 'zh-Hant' as const,
  timezone: 'Asia/Hong_Kong',
  submitButtonText: '送出',
  labelAlignment: 'top' as const,
  submitAlignment: 'left' as const,
  confirmationType: 'message' as const,
  confirmationMessage: '已收到，多謝你的資料。我們會盡快跟進。',
  redirectUrl: '',
  opensAt: '',
  closesAt: '',
  maxEntries: '',
  oneEntryPerIp: false,
};

const DEFAULT_COPY_NOTIFICATIONS = {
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
};

const DEFAULT_COPY_ASANA = {
  asanaEnabled: false,
  asanaProjectGid: '',
  asanaProjectName: '',
  asanaAssigneeGid: '',
  asanaAssigneeName: '',
  asanaAssigneeEmail: '',
  asanaCollaboratorGids: [] as string[],
  asanaTaskNameTemplate: '{{form_name}}',
};

export function inquiryFormCopyHasPart(parts: InquiryFormCopyParts): boolean {
  return INQUIRY_FORM_COPY_PARTS.some((part) => parts[part.id]);
}

export function copiedInquiryFormName(name: string, existingNames: string[]): string {
  const base = `${name.trim() || '未命名表格'} 副本`;
  const taken = new Set(existingNames.map((item) => item.trim()).filter(Boolean));
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}

function remapFieldId(fieldId: string, fieldIds: Map<string, string>): string {
  if (!fieldId) return '';
  return fieldIds.get(fieldId) || '';
}

export function copyInquiryFormDraft(
  source: InquiryFormCopySource,
  parts: InquiryFormCopyParts,
  displayName: string,
  existingNames: string[],
): InquiryFormCopyDraft {
  const fieldIds = new Map<string, string>();
  const fields = parts.fields
    ? source.fields.map((field) => {
      const id = crypto.randomUUID();
      fieldIds.set(field.id, id);
      return { ...field, id, fileAccept: [...field.fileAccept] };
    })
    : [];

  const settings = parts.settings
    ? {
      description: source.description,
      department: source.department,
      languageCode: source.languageCode,
      timezone: source.timezone,
      submitButtonText: source.submitButtonText,
      labelAlignment: source.labelAlignment,
      submitAlignment: source.submitAlignment,
      confirmationType: source.confirmationType,
      confirmationMessage: source.confirmationMessage,
      redirectUrl: source.redirectUrl,
      opensAt: source.opensAt,
      closesAt: source.closesAt,
      maxEntries: source.maxEntries,
      oneEntryPerIp: source.oneEntryPerIp,
    }
    : { ...DEFAULT_COPY_SETTINGS, department: source.department };

  const notifications = parts.notifications
    ? {
      notificationEnabled: source.notificationEnabled,
      notificationRecipientsText: source.notificationRecipientsText,
      notificationReplyToFieldId: remapFieldId(source.notificationReplyToFieldId, fieldIds),
      notificationSubject: source.notificationSubject,
      notificationShowEmptyFields: source.notificationShowEmptyFields,
      notificationIncludeIp: source.notificationIncludeIp,
      notificationIncludeReferrer: source.notificationIncludeReferrer,
      autoresponderEnabled: parts.fields ? source.autoresponderEnabled : false,
      autoresponderRecipientFieldId: remapFieldId(source.autoresponderRecipientFieldId, fieldIds),
      autoresponderSenderName: source.autoresponderSenderName,
      autoresponderReplyTo: source.autoresponderReplyTo,
      autoresponderSubject: source.autoresponderSubject,
      autoresponderMessage: source.autoresponderMessage,
      autoresponderIncludeCopy: source.autoresponderIncludeCopy,
    }
    : { ...DEFAULT_COPY_NOTIFICATIONS };

  const asana = parts.asana
    ? {
      asanaEnabled: source.asanaEnabled,
      asanaProjectGid: source.asanaProjectGid,
      asanaProjectName: source.asanaProjectName,
      asanaAssigneeGid: source.asanaAssigneeGid,
      asanaAssigneeName: source.asanaAssigneeName,
      asanaAssigneeEmail: source.asanaAssigneeEmail,
      asanaCollaboratorGids: [...source.asanaCollaboratorGids],
      asanaTaskNameTemplate: source.asanaTaskNameTemplate,
    }
    : { ...DEFAULT_COPY_ASANA, asanaCollaboratorGids: [] };

  const links = parts.links
    ? source.links.map((link) => ({
      id: crypto.randomUUID(),
      websiteId: link.websiteId,
      slugPrefix: link.slugPrefix,
      slugCode: createInquirySlugCode(),
      savedSlug: '',
    }))
    : [];

  return {
    id: crypto.randomUUID(),
    name: copiedInquiryFormName(source.name, existingNames),
    createdByName: displayName,
    updatedAt: null,
    published: false,
    isNew: true,
    fields,
    links,
    ...settings,
    ...notifications,
    ...asana,
  };
}
