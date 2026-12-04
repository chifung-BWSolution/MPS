export type InquiryEmailAnswer = {
  label: string;
  value: string | string[];
  files?: { name: string; url: string }[];
};

type TokenContext = {
  formName: string;
  websiteName: string;
  answers: InquiryEmailAnswer[];
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function answerText(value: string | string[]): string {
  return Array.isArray(value) ? value.join('、') : value;
}

function fieldTokenValue(answers: InquiryEmailAnswer[], label: string): string {
  const textOf = (item?: InquiryEmailAnswer) => (item ? answerText(item.value).trim() : '');
  const exact = answers.find((item) => item.label === label);
  if (textOf(exact)) return textOf(exact);
  let fallback: InquiryEmailAnswer | undefined;
  if (label === '姓名') {
    fallback = answers.find((item) => item.label.startsWith('姓名'));
  } else if (label === '聯絡電話') {
    fallback = answers.find((item) => /手提/.test(item.label) && /電話/.test(item.label))
      || answers.find((item) => /電話/.test(item.label) && !/固網|公司電話/.test(item.label))
      || answers.find((item) => /電話/.test(item.label));
  } else if (label === '公司名稱') {
    fallback = answers.find((item) => item.label === '公司/機構名稱')
      || answers.find((item) => /公司/.test(item.label));
  }
  return textOf(fallback) || textOf(exact);
}

function answerPlainText(answer: InquiryEmailAnswer): string {
  const value = answerText(answer.value);
  const links = (answer.files || []).map((file) => `${file.name}: ${file.url}`);
  return [value, ...links].filter(Boolean).join('\n');
}

function hasAnswer(answer: InquiryEmailAnswer): boolean {
  return Boolean(answerText(answer.value).trim() || answer.files?.length);
}

export function applyInquiryEmailTokens(template: string, context: TokenContext): string {
  let output = String(template || '')
    .replace(/\{\{\s*form_name\s*\}\}/gi, context.formName)
    .replace(/\{\{\s*website_name\s*\}\}/gi, context.websiteName);
  output = output.replace(/\{\{\s*field:([^}]+)\}\}/gi, (_match, rawLabel: string) => {
    return fieldTokenValue(context.answers, String(rawLabel).trim());
  });
  return output;
}

const answerCell = 'padding:2px 8px;border-bottom:1px solid #e2e8f0;font-size:13px;line-height:16px;mso-line-height-rule:exactly;vertical-align:top;';

function answerRows(answers: InquiryEmailAnswer[], showEmptyFields: boolean): string {
  return answers
    .filter((answer) => showEmptyFields || hasAnswer(answer))
    .map((answer) => `
      <tr>
        <th align="left" style="${answerCell}color:#334155;font-weight:600;width:28%;">${escapeHtml(answer.label)}</th>
        <td style="${answerCell}color:#0f172a;">
          ${escapeHtml(answerText(answer.value) || (answer.files?.length ? '' : '—'))}${(answer.files || []).map((file) => ` <a href="${escapeHtml(file.url)}" style="color:#0369a1;text-decoration:underline;">下載 ${escapeHtml(file.name)}</a>`).join('')}
        </td>
      </tr>`).join('');
}

function wrapEmail(title: string, intro: string, body: string): string {
  return `<!doctype html>
<html lang="zh-Hant">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title></head>
  <body style="margin:0;background:#f1f5f9;font-family:Arial,'Noto Sans TC',sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:24px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:680px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
          <tr><td style="background:#075985;padding:10px 16px;color:#ffffff;">
            <h1 style="margin:0;font-size:16px;line-height:20px;">${escapeHtml(title)}</h1>
          </td></tr>
          <tr><td style="padding:10px 16px 12px;">
            <p style="margin:0 0 8px;font-size:13px;line-height:18px;color:#334155;white-space:pre-wrap;">${escapeHtml(intro)}</p>
            ${body}
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

export function inquiryWebsiteLabel(name: string, domain = ''): string {
  const cleanName = name.trim();
  const cleanDomain = domain.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  if (cleanName && cleanDomain) return `${cleanName}（${cleanDomain}）`;
  return cleanName || cleanDomain || '未設定';
}

export function buildInquirySubmissionEmail(input: {
  formName: string;
  websiteName: string;
  websiteDomain?: string;
  linkPath?: string;
  answers: InquiryEmailAnswer[];
  subjectTemplate?: string;
  showEmptyFields?: boolean;
  submittedAt?: string;
  visitorIp?: string;
  referrer?: string;
}): { subject: string; html: string; text: string } {
  const context: TokenContext = {
    formName: input.formName,
    websiteName: input.websiteName,
    answers: input.answers,
  };
  const subject = applyInquiryEmailTokens(
    input.subjectTemplate || '新表格回覆 — {{form_name}}',
    context,
  ).replace(/[\r\n]+/g, ' ').trim().slice(0, 200) || `新表格回覆 — ${input.formName}`;
  const meta = [
    `連結所屬網站：${inquiryWebsiteLabel(input.websiteName, input.websiteDomain)}`,
    `表格連結：${input.linkPath?.trim() || '沒有'}`,
    `追蹤來源頁面：${input.referrer?.trim() || '沒有'}`,
    input.submittedAt ? `收到時間：${input.submittedAt}` : '',
    input.visitorIp ? `訪客 IP：${input.visitorIp}` : '',
  ].filter(Boolean);
  const rows = answerRows(input.answers, input.showEmptyFields === true);
  const html = wrapEmail(
    input.formName,
    ['收到一份新的表格回覆。', ...meta].join('\n'),
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-collapse:collapse;">${rows}</table>`,
  );
  const text = [
    input.formName,
    ...meta,
    '',
    ...input.answers
      .filter((answer) => input.showEmptyFields === true || hasAnswer(answer))
      .map((answer) => `${answer.label}: ${answerPlainText(answer) || '—'}`),
  ].join('\n');
  return { subject, html, text };
}

export function buildInquiryAutoresponderEmail(input: {
  formName: string;
  websiteName: string;
  websiteDomain?: string;
  answers: InquiryEmailAnswer[];
  senderName?: string;
  subjectTemplate?: string;
  messageTemplate?: string;
  includeCopy?: boolean;
}): { subject: string; html: string; text: string } {
  const context: TokenContext = {
    formName: input.formName,
    websiteName: input.websiteName,
    answers: input.answers,
  };
  const subject = applyInquiryEmailTokens(
    input.subjectTemplate || '已收到你的 {{form_name}}',
    context,
  ).replace(/[\r\n]+/g, ' ').trim().slice(0, 200) || `已收到你的 ${input.formName}`;
  const message = applyInquiryEmailTokens(
    input.messageTemplate || '多謝你的查詢，我們已收到資料，會盡快跟進。',
    context,
  );
  const websiteLine = `這是${inquiryWebsiteLabel(input.websiteName, input.websiteDomain)}的查詢。`;
  const copy = input.includeCopy
    ? `<h2 style="margin:12px 0 4px;font-size:14px;line-height:18px;">你送出的資料</h2>
       <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-collapse:collapse;">${answerRows(input.answers, true)}</table>`
    : '';
  const html = wrapEmail(
    input.senderName || input.websiteName || input.formName,
    [message, websiteLine].filter(Boolean).join('\n'),
    copy,
  );
  const text = [
    message,
    websiteLine,
    ...(input.includeCopy
      ? ['', ...input.answers.map((answer) => `${answer.label}: ${answerPlainText(answer) || '—'}`)]
      : []),
  ].join('\n');
  return { subject, html, text };
}
