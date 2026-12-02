import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { validateBoardConfig } from '@/lib/hotspotEditorial';
import { cn } from '@/lib/utils';
import type { HotspotBoardInput, HotspotBoardRow } from '@/types/hotspotRadar';

/**
 * 榜單設定（計劃書 §四）
 *
 * 六項配置缺一項就不讓儲存：讀者問題、父子分類、搜尋詞與本地別名、種子來源、
 * 需要辨認的事實、正反樣本。與 Edge Function 的 validateBoardConfig 同一套規則，
 * 前端先擋一次，避免來回。
 */

const NEW_SLUG = '__new__';

interface FormState {
  slug: string;
  name: string;
  parent_slug: string;
  domain: string;
  reader_question: string;
  search_terms: string;
  seed_sources: string;
  facts_to_verify: string;
  positive_samples: string;
  negative_samples: string;
  active: boolean;
}

const EMPTY_FORM: FormState = {
  slug: '',
  name: '',
  parent_slug: '',
  domain: '',
  reader_question: '',
  search_terms: '',
  seed_sources: '',
  facts_to_verify: '',
  positive_samples: '',
  negative_samples: '',
  active: true,
};

function splitList(value: string): string[] {
  return value
    .split(/[\n,，、;；]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function joinList(value: readonly string[]): string {
  return value.join('、');
}

function toForm(board: HotspotBoardRow): FormState {
  return {
    slug: board.slug,
    name: board.name,
    parent_slug: board.parent_slug ?? '',
    domain: board.domain,
    reader_question: board.reader_question,
    search_terms: joinList(board.search_terms),
    seed_sources: joinList(board.seed_sources),
    facts_to_verify: joinList(board.facts_to_verify),
    positive_samples: joinList(board.positive_samples),
    negative_samples: joinList(board.negative_samples),
    active: board.active,
  };
}

export function HotspotBoardDialog({
  open,
  onClose,
  boards,
  saving,
  canManage,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  boards: readonly HotspotBoardRow[];
  saving: boolean;
  canManage: boolean;
  onSave: (input: HotspotBoardInput & { slug: string }) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string>(boards[0]?.slug ?? NEW_SLUG);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  const current = useMemo(
    () => boards.find((board) => board.slug === selected) ?? null,
    [boards, selected],
  );

  useEffect(() => {
    if (!open) return;
    if (current) {
      setForm(toForm(current));
    } else {
      setForm(EMPTY_FORM);
    }
    setError(null);
  }, [open, current]);

  const validation = useMemo(
    () =>
      validateBoardConfig({
        name: form.name,
        parent_slug: form.parent_slug,
        domain: form.domain || form.name,
        reader_question: form.reader_question,
        search_terms: splitList(form.search_terms),
        seed_sources: splitList(form.seed_sources),
        facts_to_verify: splitList(form.facts_to_verify),
        positive_samples: splitList(form.positive_samples),
        negative_samples: splitList(form.negative_samples),
      }),
    [form],
  );

  const slugValid = current ? true : /^[a-z0-9-]{2,60}$/.test(form.slug);
  const canSubmit = slugValid && validation.ok && canManage && !saving;

  const submit = async () => {
    setError(null);
    try {
      await onSave({
        slug: form.slug,
        name: form.name,
        parent_slug: form.parent_slug || null,
        domain: form.domain || form.name,
        reader_question: form.reader_question,
        search_terms: splitList(form.search_terms),
        seed_sources: splitList(form.seed_sources),
        facts_to_verify: splitList(form.facts_to_verify),
        positive_samples: splitList(form.positive_samples),
        negative_samples: splitList(form.negative_samples),
        active: form.active,
      });
      onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '儲存失敗');
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>榜單設定</DialogTitle>
          <DialogDescription>
            一條榜單＝一條讀者問題。六項配置缺一項就不能儲存，避免生出無法核對的卡片。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[180px] flex-1">
              <Label className="text-[12px]">選擇榜單</Label>
              <Select
                value={selected}
                onValueChange={(value) => setSelected(value)}
              >
                <SelectTrigger className="mt-1 h-8 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {boards.map((board) => (
                    <SelectItem key={board.slug} value={board.slug}>
                      {board.parent_slug ? `　${board.name}` : board.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_SLUG}>
                    <span className="inline-flex items-center gap-1">
                      <Plus size={11} />
                      新增榜單
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="min-w-[160px]">
              <Label className="text-[12px]">榜單代號（slug）</Label>
              <Input
                className="mt-1 h-8 text-[12px]"
                value={form.slug}
                disabled={Boolean(current)}
                placeholder="例：furniture-dining-table"
                onChange={(event) => setForm({ ...form, slug: event.target.value.trim().toLowerCase() })}
              />
              {!slugValid && <p className="mt-1 text-[11px] text-rose-600">只接受小寫英數與連字號（2–60 字）</p>}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-[12px]">名稱</Label>
              <Input
                className="mt-1 h-8 text-[12px]"
                value={form.name}
                placeholder="例：伸縮餐桌"
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </div>
            <div>
              <Label className="text-[12px]">父分類</Label>
              <Select
                value={form.parent_slug || 'root'}
                onValueChange={(value) => setForm({ ...form, parent_slug: value === 'root' ? '' : value })}
              >
                <SelectTrigger className="mt-1 h-8 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="root">（頂層領域）</SelectItem>
                  {boards
                    .filter((board) => board.slug !== form.slug)
                    .map((board) => (
                      <SelectItem key={board.slug} value={board.slug}>
                        {board.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label className="text-[12px]">讀者問題</Label>
            <Textarea
              className="mt-1 min-h-[52px] text-[12px]"
              value={form.reader_question}
              placeholder="例：一張可以收合又展開的餐桌，香港細單位值得買哪一款？"
              onChange={(event) => setForm({ ...form, reader_question: event.target.value })}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-[12px]">搜尋詞與本地別名</Label>
              <Textarea
                className="mt-1 min-h-[52px] text-[12px]"
                value={form.search_terms}
                placeholder="伸縮餐桌、摺疊餐桌、延伸餐桌"
                onChange={(event) => setForm({ ...form, search_terms: event.target.value })}
              />
            </div>
            <div>
              <Label className="text-[12px]">種子來源</Label>
              <Textarea
                className="mt-1 min-h-[52px] text-[12px]"
                value={form.seed_sources}
                placeholder="例：ikeahongkong、已核實的 Facebook 專頁 URL"
                onChange={(event) => setForm({ ...form, seed_sources: event.target.value })}
              />
            </div>
          </div>

          <div>
            <Label className="text-[12px]">需要辨認的事實</Label>
            <Textarea
              className="mt-1 min-h-[52px] text-[12px]"
              value={form.facts_to_verify}
              placeholder="收合尺寸、展開尺寸、材質、香港售價、門市展示"
              onChange={(event) => setForm({ ...form, facts_to_verify: event.target.value })}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-[12px]">正樣本</Label>
              <Textarea
                className="mt-1 min-h-[52px] text-[12px]"
                value={form.positive_samples}
                placeholder="餐桌由 80 cm 延伸至 140 cm，附展開示意"
                onChange={(event) => setForm({ ...form, positive_samples: event.target.value })}
              />
            </div>
            <div>
              <Label className="text-[12px]">反樣本</Label>
              <Textarea
                className="mt-1 min-h-[52px] text-[12px]"
                value={form.negative_samples}
                placeholder="二手放盤、沒有尺寸的「北歐風餐桌」招徠"
                onChange={(event) => setForm({ ...form, negative_samples: event.target.value })}
              />
            </div>
          </div>

          {!validation.ok && (
            <div className="flex items-start gap-1.5 rounded bg-amber-50 px-2 py-1.5 text-[11.5px] text-amber-800">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span>還缺：{validation.missing.join('、')}</span>
            </div>
          )}

          {error && (
            <div className="rounded bg-rose-50 px-2 py-1.5 text-[11.5px] text-rose-700">{error}</div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button
            className={cn('bg-teal-600 text-white hover:bg-teal-700')}
            onClick={() => void submit()}
            disabled={!canSubmit}
            title={canManage ? '儲存榜單' : '只有管理層可以改榜單設定'}
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : null}
            儲存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
