import { useCallback, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { RequiredMark } from '@/components/ui/required-mark';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DEVELOPMENT_COST_PAGE_SIZE, developmentCostErrorMessage, getDevelopmentCostOverview,
  previewDevelopmentRate, saveDevelopmentRate, saveDevelopmentCostExcel,
  type DevelopmentCostSummary, type DevelopmentRateImpact, type DevelopmentRateInput, type DevelopmentRateStatus,
} from '@/lib/development-cost';
import { DataStatus, DataTable, Pagination, Summary, duration, hkDate, hkTime, hkd, loadCapabilities, number, panelClass, usd, useDevelopmentData } from './shared';

const rateStatus: Record<DevelopmentRateStatus, string> = {
  current: '目前有效', scheduled: '未來生效', historical: '歷史', superseded: '已取代',
};

function hours(value: DevelopmentCostSummary) {
  return value.completedCount && value.missingDurationCount === value.completedCount ? '—' : duration(value.durationSeconds);
}

function labour(value: DevelopmentCostSummary) {
  if (value.pricedSeconds > 0 || value.rateCount > 0) return hkd.format(value.labourCostHkd);
  if (value.unpricedSeconds > 0) return '未定價';
  if (value.completedCount > value.missingDurationCount) return hkd.format(0);
  return '—';
}

function coverage(value: DevelopmentCostSummary) {
  return [
    value.unpricedSeconds > 0 && duration(value.unpricedSeconds) + '未定價',
    value.missingDurationCount > 0 && number.format(value.missingDurationCount) + ' 筆缺少耗時',
  ].filter(Boolean).join(' · ');
}

export default function DevelopmentCostSettings() {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const capabilities = useDevelopmentData(loadCapabilities);
  const load = useCallback(() => getDevelopmentCostOverview({ page }), [page, revision]);
  const result = useDevelopmentData(load);
  const data = result?.data;
  const retry = () => setRevision(value => value + 1);

  async function exportExcel() {
    setExporting(true);
    try {
      await saveDevelopmentCostExcel();
    } catch {
      toast.error('未能匯出開發成本，請稍後再試。');
    } finally {
      setExporting(false);
    }
  }

  if (!data) return <DataStatus error={result?.error && developmentCostErrorMessage(result.error).title} retry={retry} />;
  const current = data.currentRate;
  return (
    <div className="space-y-4">
      <section className={panelClass + ' flex flex-wrap items-start justify-between gap-4 p-4'}>
        <div className="space-y-1">
          <h2 className="font-semibold">每小時開發成本</h2>
          <p className="text-sm">{current ? <>{hkd.format(current.rate)} · {current.effectiveFrom} 起</> : '尚未設定生效時薪。'}</p>
          {data.nextScheduledRate && <p className="text-sm text-muted-foreground">
            下次生效 {data.nextScheduledRate.effectiveFrom} · {hkd.format(data.nextScheduledRate.rate)}
          </p>}
          {data.latestVersion && <p className="text-sm text-muted-foreground">
            最近更新 {hkTime.format(new Date(data.latestVersion.createdAt))} · {data.latestVersion.createdByName || data.latestVersion.createdByEmail}
          </p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {capabilities?.data?.canManageRates && <Button size="sm" onClick={() => setEditing(true)}>設定新時薪</Button>}
          <Button size="sm" variant="outline" onClick={() => setShowVersions(true)}>時薪版本紀錄</Button>
          <Button size="sm" variant="outline" disabled={exporting} onClick={exportExcel}>{exporting ? '匯出中…' : '匯出 Excel'}</Button>
        </div>
      </section>
      <Summary items={[
        ['本月完成時間', hours(data.monthSummary)],
        ['本月人工成本', labour(data.monthSummary)],
        ['MPS 累計完成時間', hours(data.appSummary)],
        ['MPS 累計人工成本', labour(data.appSummary)],
        ['本月工具成本', data.monthSummary.toolCostCount ? usd.format(data.monthSummary.toolCostUsd) : '—'],
        ['MPS 累計工具成本', data.appSummary.toolCostCount ? usd.format(data.appSummary.toolCostUsd) : '—'],
      ]} />
      {coverage(data.appSummary) && <p className="text-sm text-muted-foreground">累計記錄有 {coverage(data.appSummary)}。</p>}
      <section className="space-y-3" aria-labelledby="mps-monthly-cost">
        <h2 id="mps-monthly-cost" className="font-semibold">每月開發成本</h2>
        <DataTable columns={['月份（香港）', '完成指令', '完成時間', '已定價時間', '人工成本', '工具成本', '套用時薪', '計價備註']}
          empty="未有已完成的開發指令。"
          rows={data.monthlyRows.map(row => ({
            key: row.monthStart,
            cells: [row.monthStart.slice(0, 7), row.completedCount, hours(row), duration(row.pricedSeconds), labour(row),
              row.toolCostCount ? usd.format(row.toolCostUsd) : '—',
              row.rateMin === null ? '—' : row.rateCount === 1 || row.rateMax === null
                ? hkd.format(row.rateMin) : hkd.format(row.rateMin) + ' 至 ' + hkd.format(row.rateMax),
              coverage(row) || '—'],
          }))} />
        <Pagination page={page} size={DEVELOPMENT_COST_PAGE_SIZE} total={data.monthlyTotal} onChange={setPage} />
      </section>
      <Dialog open={showVersions} onOpenChange={setShowVersions}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader><DialogTitle>時薪版本紀錄</DialogTitle><DialogDescription>生效日期以香港時間為準。</DialogDescription></DialogHeader>
          <DataTable columns={['版本', '生效日期', '時薪', '狀態', '原因', '操作者', '建立時間（香港）']}
            empty="未有時薪版本。"
            rows={data.rateVersions.map(row => ({ key: String(row.revision), cells: [
              'R' + row.revision, row.effectiveFrom, hkd.format(row.rate), rateStatus[row.status], row.reason,
              row.createdByName || row.createdByEmail || '—', hkTime.format(new Date(row.createdAt)),
            ] }))} />
        </DialogContent>
      </Dialog>
      {editing && <RateDialog dataRevision={data.currentRevision} currentRate={current?.rate}
        onClose={() => setEditing(false)} onSaved={() => { setEditing(false); retry(); }} />}
    </div>
  );
}

function RateDialog({ dataRevision, currentRate, onClose, onSaved }: {
  dataRevision: number;
  currentRate?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [rate, setRate] = useState(currentRate?.toFixed(2) ?? '');
  const [date, setDate] = useState(() => hkDate.format(new Date()));
  const [reason, setReason] = useState('');
  const [revision, setRevision] = useState(dataRevision);
  const [preview, setPreview] = useState<{ input: DevelopmentRateInput; impact: DevelopmentRateImpact }>();
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState('');
  const rateValue = Number(rate);
  const valid = /^\d+(\.\d{1,2})?$/.test(rate) && rateValue > 0 && rateValue <= 9_999_999_999.99 && Boolean(date) && reason.trim().length >= 3;

  function handleError(cause: unknown) {
    const code = cause instanceof Error ? cause.message : 'save_failed';
    const message = developmentCostErrorMessage(code);
    setError(message.title + '。' + message.description);
    if (code === 'development_cost_revision_conflict') {
      setConflict(true);
      setPreview(undefined);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || pending || conflict) return;
    setError('');
    setPending(true);
    try {
      if (preview) {
        await saveDevelopmentRate(preview.input);
        toast.success('已儲存時薪版本。');
        onSaved();
      } else {
        const input = { hourlyRateHkd: rateValue, effectiveFrom: date, changeReason: reason, expectedRevision: revision };
        setPreview({ input, impact: await previewDevelopmentRate(input) });
      }
    } catch (cause) {
      handleError(cause);
    } finally {
      setPending(false);
    }
  }

  async function reloadRevision() {
    setPending(true);
    try {
      setRevision((await getDevelopmentCostOverview()).currentRevision);
      setConflict(false);
      setError('');
    } catch (cause) {
      handleError(cause);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>設定新時薪</DialogTitle><DialogDescription>儲存後會新增一個時薪版本。</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <label className="block space-y-1 text-sm">每小時成本（HKD）<RequiredMark />
            <Input required inputMode="decimal" value={rate} disabled={pending} onChange={event => { setRate(event.target.value); setPreview(undefined); }} />
          </label>
          <label className="block space-y-1 text-sm">生效日期（香港）<RequiredMark />
            <Input required type="date" value={date} disabled={pending} onChange={event => { setDate(event.target.value); setPreview(undefined); }} />
          </label>
          <label className="block space-y-1 text-sm">變更原因（至少 3 字）<RequiredMark />
            <Input required maxLength={300} value={reason} disabled={pending} onChange={event => { setReason(event.target.value); setPreview(undefined); }} />
          </label>
          {preview && (
            <section className="space-y-1 rounded-md border bg-muted/30 p-3 text-sm" aria-live="polite">
              <h3 className="font-semibold">時薪變更影響</h3>
              {preview.impact.startDate ? <>
                <p>{preview.impact.startDate} 至 {preview.impact.endDate}，共 {preview.impact.monthCount} 個月、{preview.impact.completedCount} 筆指令。</p>
                <p>已計價金額由 {hkd.format(preview.impact.currentCostHkd)} 變為 {hkd.format(preview.impact.proposedCostHkd)}。</p>
                {preview.impact.isHistoricalRecalc && <p>確認後會重新計算上述期間的工時成本。</p>}
              </> : <p>目前沒有受影響的已完成指令。</p>}
            </section>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>取消</Button>
            {conflict ? <Button type="button" disabled={pending} onClick={reloadRevision}>重新載入版本</Button>
              : <Button type="submit" disabled={!valid || pending}>{pending ? '處理中…' : preview ? '確認儲存' : '預覽影響'}</Button>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
