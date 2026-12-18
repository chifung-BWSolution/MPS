export const DAY_REPORT_QUESTION_SUBJECT = '日報疑問 — {提問人}（{匯報日期}）';

export type DayReportQuestionEmailInput = {
  askerName: string;
  askerEmail?: string;
  reportDate: string;
  question: string;
  workTitle?: string;
  relatedName?: string;
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function clean(value: string | null | undefined): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

const cell = 'padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:14px;line-height:20px;vertical-align:top;';

function metaRow(label: string, value: string): string {
  return `<tr>
    <th scope="row" align="left" style="${cell}color:#334155;font-weight:600;width:28%;">${escapeHtml(label)}</th>
    <td style="${cell}color:#0f172a;">${escapeHtml(value)}</td>
  </tr>`;
}

export function buildDayReportQuestionEmail(input: DayReportQuestionEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const askerName = clean(input.askerName) || '同事';
  const askerEmail = clean(input.askerEmail);
  const reportDate = clean(input.reportDate);
  const question = String(input.question ?? '').trim();
  const workTitle = clean(input.workTitle);
  const relatedName = clean(input.relatedName);
  const subject = `日報疑問 — ${askerName}（${reportDate}）`.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const askerLine = askerEmail ? `${askerName}（${askerEmail}）` : askerName;
  const intro = `${askerName} 在 ${reportDate} 的工作匯報提出以下疑問。${askerEmail ? `回覆這封信會送到 ${askerEmail}。` : ''}`;

  const rows = [
    metaRow('提問人', askerLine),
    metaRow('匯報日期', reportDate || '—'),
    workTitle ? metaRow('工作內容', workTitle) : '',
    relatedName ? metaRow('關聯項目', relatedName) : '',
  ].join('');

  const html = `<!doctype html>
<html lang="zh-Hant" dir="ltr">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
  <body style="margin:0;background:#f1f5f9;font-family:Arial,'Noto Sans TC',sans-serif;color:#0f172a;">
    <div lang="zh-Hant" dir="ltr">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:24px 12px;">
        <tr><td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:680px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
            <tr><td style="background:#075985;padding:12px 16px;color:#ffffff;">
              <h1 style="margin:0;font-size:16px;line-height:22px;">日報疑問</h1>
            </td></tr>
            <tr><td style="padding:12px 16px 16px;">
              <p style="margin:0 0 12px;font-size:14px;line-height:22px;color:#334155;">${escapeHtml(intro)}</p>
              <table width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-collapse:collapse;">${rows}</table>
              <h2 style="margin:16px 0 6px;font-size:14px;line-height:20px;color:#0f172a;">疑問</h2>
              <p style="margin:0;font-size:14px;line-height:22px;color:#0f172a;white-space:pre-wrap;">${escapeHtml(question)}</p>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </div>
  </body>
</html>`;

  const text = [
    '日報疑問',
    intro,
    '',
    `提問人：${askerLine}`,
    `匯報日期：${reportDate || '—'}`,
    workTitle ? `工作內容：${workTitle}` : '',
    relatedName ? `關聯項目：${relatedName}` : '',
    '',
    '疑問：',
    question,
  ].filter((line) => line !== '').join('\n');

  return { subject, html, text };
}
