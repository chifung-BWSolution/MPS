import { BellRing, CalendarClock, ShieldCheck } from 'lucide-react';
import { QUOTE_SHARE_DAYS, SIGNATURE_PDPO_NOTICE } from '@/lib/quoteEsign';

function Card({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof ShieldCheck;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white px-5 py-4">
      <div className="flex items-center gap-2">
        <Icon size={15} className="text-teal-600" />
        <h2 className="text-[14px] font-bold tracking-tight text-[#0d1a2d]">{title}</h2>
      </div>
      <div className="mt-3 space-y-3 text-[12.5px] leading-relaxed text-slate-600">{children}</div>
    </section>
  );
}

/**
 * 簽署設定（P1 唯讀）。
 *
 * 簽署主體與印章圖沿用 `01` 設計書的既有資產；上傳印章與提醒排程屬 P3，
 * 未接線前不提供假開關，只顯示現行行為。
 */
export function QuoteEsignSettings() {
  return (
    <div className="space-y-3">
      <Card title="簽署主體與公司章" icon={ShieldCheck}>
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-slate-100 text-[11px] text-slate-400">
              <th className="pb-2 font-medium">報價種類</th>
              <th className="pb-2 font-medium">公司主體</th>
              <th className="pb-2 font-medium">印章</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-50 align-top">
              <td className="py-3 pr-3 font-medium text-[#0d1a2d]">BWL 活動報價</td>
              <td className="py-3 pr-3">
                Branding Works Limited
                <br />
                <span className="text-[11px] text-slate-400">或 BW Solution Limited（按收款主體）</span>
              </td>
              <td className="flex items-center gap-2 py-3">
                <img src="/images/quotes/branding-stamp.png" alt="Branding Works 公章" className="h-12 w-12 object-contain" />
                <img src="/images/quotes/bw-event-stamp.png" alt="BW 活動報價公章" className="h-12 w-12 object-contain" />
              </td>
            </tr>
            <tr className="align-top">
              <td className="py-3 pr-3 font-medium text-[#0d1a2d]">BWT 開發報價</td>
              <td className="py-3 pr-3">BW Solution Limited</td>
              <td className="flex items-center gap-2 py-3">
                <img src="/images/quotes/bw-web-stamp.png" alt="BW 開發報價公章" className="h-12 w-12 object-contain" />
              </td>
            </tr>
          </tbody>
        </table>
        <p className="text-[11.5px] text-slate-400">
          補章時依報價種類自動套用；簽名與留檔 PDF 存於私有 bucket，只有登入同事可讀。
        </p>
      </Card>

      <Card title="客戶連結有效期" icon={CalendarClock}>
        <p>
          預設有效期 <strong className="text-[#0d1a2d]">{QUOTE_SHARE_DAYS} 天</strong>，由建立分享連結時套用；詳情抽屜可逐張延期 14 天或撤銷連結。
        </p>
        <p className="text-[11.5px] text-slate-400">
          逾期後客戶會看到「報價單已過期」，簽署台會把該張歸入「已逾期」。
        </p>
      </Card>

      <Card title="提醒規則" icon={BellRing}>
        <p>
          到期前 3 天、逾期後每 3 天提醒一次。<span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">P3 未啟用</span>
        </p>
        <p className="text-[11.5px] text-slate-400">
          現階段以「待辦 Inbox」代替自動通知；排程接上後會沿用同一批 quote_shares，不需改資料表。
        </p>
      </Card>

      <p className="px-1 text-[11px] text-slate-400">{SIGNATURE_PDPO_NOTICE}</p>
    </div>
  );
}
