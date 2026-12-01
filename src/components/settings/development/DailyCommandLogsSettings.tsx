import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  COMMAND_LOG_PAGE_SIZE, commandLogErrorMessage, commandLogStatusLabels, deleteCommandLog, emptyCommandLogFilters,
  getCommandLogAnalytics, getCommandLogs, saveCommandLogsCsv, saveCommandLogsExcel,
  type CommandLogFilters, type CommandLogRow,
} from '@/lib/development-command-logs';
import { DataStatus, DataTable, Pagination, Summary, duration, hkTime, loadCapabilities, number, panelClass, usd, useDevelopmentData } from './shared';

const selectClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const percent = (value: number) => number.format(value * 100) + '%';

export default function DailyCommandLogsSettings() {
  const [draft, setDraft] = useState(emptyCommandLogFilters);
  const [filters, setFilters] = useState(emptyCommandLogFilters);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [detail, setDetail] = useState<CommandLogRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const capabilities = useDevelopmentData(loadCapabilities);
  const load = useCallback(() => Promise.all([getCommandLogs(filters, page), getCommandLogAnalytics(filters)]),
    [filters, page, revision]);
  const result = useDevelopmentData(load);
  const [list, analytics] = result?.data ?? [];
  const retry = () => setRevision(value => value + 1);
  const validRange = !draft.from || !draft.to || draft.from <= draft.to;
  const update = (field: keyof CommandLogFilters, value: string) => setDraft(previous => ({ ...previous, [field]: value }));

  async function exportExcel() {
    setExporting(true);
    try {
      await saveCommandLogsExcel(filters);
    } catch {
      toast.error('未能匯出指令記錄，請稍後再試。');
    } finally {
      setExporting(false);
    }
  }

  async function removeRecord() {
    if (!detail || deleting) return;
    setDeleting(true);
    try {
      await deleteCommandLog(detail.id);
      toast.success('已刪除指令記錄。');
      setConfirmDelete(false);
      setDetail(null);
      if (list?.rows.length === 1 && page > 1) setPage(page - 1);
      retry();
    } catch (error) {
      toast.error(commandLogErrorMessage(error instanceof Error ? error.message : 'delete_failed').title);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      {analytics && <Summary items={[
        ['今日指令', number.format(analytics.top.todayCommandCount)],
        ['今日完成時間', duration(analytics.top.todayDurationSeconds)],
        ['本月完成時間', duration(analytics.top.monthDurationSeconds)],
        ['MPS 累計完成時間', duration(analytics.top.appDurationSeconds)],
      ]} />}
      <form className={panelClass + ' space-y-3 p-4'} onSubmit={event => {
        event.preventDefault();
        if (!validRange) return;
        setPage(1);
        setFilters({ ...draft });
      }}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <label className="space-y-1 text-sm">開始日期
            <Input type="date" value={draft.from} onChange={event => update('from', event.target.value)} />
          </label>
          <label className="space-y-1 text-sm">結束日期
            <Input type="date" value={draft.to} onChange={event => update('to', event.target.value)} />
          </label>
          <label className="space-y-1 text-sm">程式員
            <select className={selectClass} value={draft.developerId} onChange={event => update('developerId', event.target.value)}>
              <option value="">全部程式員</option>
              {analytics?.filterOptions.developers.filter(developer => developer.id).map(developer => (
                <option key={developer.id} value={developer.id}>{developer.name}（{developer.email}）</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">狀態
            <select className={selectClass} value={draft.status} onChange={event => update('status', event.target.value)}>
              <option value="">全部狀態</option>
              {Object.entries(commandLogStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">模型
            <select className={selectClass} value={draft.model} onChange={event => update('model', event.target.value)}>
              <option value="">全部模型</option>
              {analytics?.filterOptions.models.map(model => <option key={model}>{model}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">關鍵字
            <Input type="search" maxLength={200} value={draft.search} onChange={event => update('search', event.target.value)} />
          </label>
        </div>
        {!validRange && <p role="alert" className="text-sm text-destructive">結束日期須等於或遲於開始日期。</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={!validRange}>套用篩選</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => {
            setDraft(emptyCommandLogFilters); setFilters(emptyCommandLogFilters); setPage(1);
          }}>清除篩選</Button>
          <Button type="button" size="sm" variant="outline" disabled={!list?.total || exporting} onClick={exportExcel}>
            {exporting ? '匯出中…' : '匯出 Excel'}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!list?.rows.length}
            onClick={() => { if (list) saveCommandLogsCsv(list.rows); }}>匯出本頁 CSV</Button>
        </div>
        {!!list && list.total > 2000 && <p className="text-sm text-muted-foreground">Excel 明細最多匯出最新 2,000 筆。可縮短日期範圍再匯出。</p>}
      </form>
      {list && analytics ? (
        <Tabs defaultValue="details">
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="details">指令明細</TabsTrigger>
            <TabsTrigger value="daily">每日統計</TabsTrigger>
            <TabsTrigger value="developers">程式員表現</TabsTrigger>
          </TabsList>
          <TabsContent value="details" className="space-y-3">
            <DataTable columns={['開始時間（香港）', '指令', '程式員', '模型', '狀態', '耗時', '工具成本']}
              empty="目前篩選沒有指令記錄。"
              rows={list.rows.map(row => ({ key: row.id, cells: [
                <time className="whitespace-nowrap" dateTime={row.startedAt}>{hkTime.format(new Date(row.startedAt))}</time>,
                <button type="button" className="line-clamp-2 min-w-32 max-w-md break-all text-left text-primary underline-offset-2 hover:underline"
                  onClick={() => { setDetail(row); setConfirmDelete(false); }}>{row.instructionText}</button>,
                row.developerName, row.model ?? '—', commandLogStatusLabels[row.status], duration(row.durationSeconds),
                row.costUsd === null ? '—' : usd.format(row.costUsd),
              ] }))} />
            <Pagination page={page} size={COMMAND_LOG_PAGE_SIZE} total={list.total} onChange={setPage} />
          </TabsContent>
          <TabsContent value="daily">
            <DataTable columns={['日期', '程式員', '總指令', '完成', '失敗', '完成率', '記錄耗時', '平均耗時', '每小時完成量', '總 Credit', '每條 Credit', '工具成本 USD']}
              empty="目前篩選沒有每日統計。"
              rows={analytics.dailyStats.map(row => ({
                key: [row.businessDate, row.developerId, row.developerEmail, row.developerName].join('|'),
                cells: [row.businessDate, row.developerName, row.totalCommands, row.completedCount, row.failedCount,
                  percent(row.completionRate), duration(row.totalDurationSeconds), duration(row.avgCompletionSeconds), number.format(row.completionsPerHour),
                  number.format(row.totalCredits), number.format(row.avgCreditPerCommand), number.format(row.totalCostUsd)],
              }))} />
          </TabsContent>
          <TabsContent value="developers">
            <DataTable columns={['排名', '程式員', '總指令', '完成', '完成率', '平均耗時', '每日平均工時', '每小時完成量', '活躍日數', '失敗', '總 Credit', '每條 Credit', '表現分數']}
              empty="目前篩選沒有程式員統計。"
              rows={analytics.developers.map(row => ({
                key: [row.developerId, row.developerEmail, row.developerName].join('|'),
                cells: [row.rank, row.developerName, row.totalCommands, row.completedCount, percent(row.completionRate),
                  duration(row.avgCompletionSeconds), duration(row.dailyAvgSeconds), number.format(row.completionsPerHour),
                  row.activeDays, row.failedCount, number.format(row.totalCredits), number.format(row.avgCreditPerCommand), number.format(row.score)],
              }))} />
          </TabsContent>
        </Tabs>
      ) : <DataStatus error={result?.error && commandLogErrorMessage(result.error).title} retry={retry} />}
      <Dialog open={detail !== null} onOpenChange={open => { if (!open && !deleting) { setDetail(null); setConfirmDelete(false); } }}>
        {detail && (
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{confirmDelete ? '刪除指令記錄' : '指令明細'}</DialogTitle>
              <DialogDescription>
                {confirmDelete ? '刪除後，重新匯入同一筆來源記錄亦會略過。' : [detail.developerName, detail.model, commandLogStatusLabels[detail.status]].filter(Boolean).join(' · ')}
              </DialogDescription>
            </DialogHeader>
            {!confirmDelete && (
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                {([
                  ['工作編號', detail.taskReference], ['耗時', duration(detail.durationSeconds)],
                  ['開始時間（香港）', hkTime.format(new Date(detail.startedAt))],
                  ['完成時間（香港）', detail.completedAt && hkTime.format(new Date(detail.completedAt))],
                  ['輸入 Token', detail.inputTokens], ['快取輸入 Token', detail.cachedInputTokens],
                  ['輸出 Token', detail.outputTokens], ['Credit', detail.creditsUsed],
                  ['工具成本', detail.costUsd === null ? null : usd.format(detail.costUsd)],
                  ['指令', detail.instructionText], ['結果', detail.resultSummary], ['失敗原因', detail.failureReason],
                ] as const).map(([label, value], index) => (
                  <div key={label} className={index >= 9 ? 'sm:col-span-2' : ''}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="whitespace-pre-wrap break-words">{value ?? '—'}</dd>
                  </div>
                ))}
              </dl>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={deleting} onClick={() => {
                if (confirmDelete) setConfirmDelete(false); else setDetail(null);
              }}>{confirmDelete ? '取消' : '關閉'}</Button>
              {capabilities?.data?.canDeleteLogs && (
                <Button variant="destructive" disabled={deleting} onClick={() => {
                  if (confirmDelete) void removeRecord(); else setConfirmDelete(true);
                }}>{deleting ? '刪除中…' : confirmDelete ? '確認刪除' : '刪除'}</Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
