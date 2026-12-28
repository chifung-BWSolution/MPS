import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, FileText, Loader2, RefreshCw, Sparkles, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  buildAcceptanceFormFromImport,
  uploadAndParseAcceptanceFile,
  validateAcceptanceImportFile,
  type AcceptanceImportResult,
} from '@/lib/acceptanceImport';
import {
  acceptancePlatformForType,
  composeAcceptanceClient,
  resolveAcceptanceProjectType,
  type AcceptanceProjectType,
} from '@/lib/projectAcceptance';
import type { ProjectAcceptance, ProjectAcceptanceForm } from '@/types/projectAcceptance';

const PROJECT_TYPES: Array<{ value: AcceptanceProjectType; label: string }> = [
  { value: 'custom', label: '通用開發' },
  { value: 'erp', label: 'ERP 系統' },
  { value: 'pos', label: 'POS 系統' },
  { value: 'framer', label: 'Framer 網站' },
  { value: 'shopify', label: 'Shopify 電商' },
  { value: 'booking', label: '線上預約系統' },
];

interface Props {
  open: boolean;
  /** 已配給新草稿的驗收單編號。 */
  acceptanceNo: string;
  onClose: () => void;
  onCreate: (form: ProjectAcceptanceForm) => Promise<ProjectAcceptance>;
  onCreated: (acceptance: ProjectAcceptance) => void;
}

/**
 * 上傳客戶文件 → quote-studio 解析 → 核對欄位 → 建立全新驗收單草稿。
 * 照片歸檔／綁定不在這個對話框；照片走「上傳驗收照片」。
 */
export function AcceptanceParseDialog({ open, acceptanceNo, onClose, onCreate, onCreated }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const tokenRef = useRef(0);
  const [stage, setStage] = useState<'idle' | 'parsing' | 'review'>('idle');
  const [form, setForm] = useState<ProjectAcceptanceForm | null>(null);
  const [included, setIncluded] = useState<boolean[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [parser, setParser] = useState<AcceptanceImportResult['parser']>('acceptance');
  const [fileName, setFileName] = useState('');
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      tokenRef.current += 1;
      return;
    }
    setStage('idle');
    setForm(null);
    setIncluded([]);
    setWarnings([]);
    setFileName('');
    setDragging(false);
    setSaving(false);
    if (inputRef.current) inputRef.current.value = '';
  }, [open]);

  if (!open) return null;

  const close = () => {
    if (saving) return;
    tokenRef.current += 1;
    onClose();
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const validation = validateAcceptanceImportFile(file);
    if (validation) {
      toast.error(validation);
      return;
    }
    const token = ++tokenRef.current;
    setFileName(file.name);
    setStage('parsing');
    try {
      const result = await uploadAndParseAcceptanceFile(file);
      if (token !== tokenRef.current) return;
      const nextForm = buildAcceptanceFormFromImport(result.draft, acceptanceNo);
      const nextWarnings: string[] = [];
      if (result.parser === 'web-fallback') {
        nextWarnings.push('線上解析服務尚未更新，已用通用文件解析；交付日期等欄位請手動補齊。');
      }
      if (!result.draft.clientCompany) nextWarnings.push('未能識別客戶公司名稱，請手動填寫。');
      if (!result.draft.title) nextWarnings.push('未能識別項目名稱，請手動填寫。');
      if (!result.draft.deliveryDate) nextWarnings.push('未能識別完整交付日期，請手動選擇。');
      if (result.draft.warrantyMonths === null) nextWarnings.push('未能識別保用月數，已先帶入系統類型的預設值，請確認。');
      if (result.draft.items.length === 0) nextWarnings.push('未能識別交付項目，可建立草稿後再補上。');
      setForm(nextForm);
      setIncluded(result.draft.items.map(() => true));
      setWarnings(nextWarnings);
      setParser(result.parser);
      setStage('review');
    } catch (error) {
      if (token !== tokenRef.current) return;
      toast.error(error instanceof Error ? error.message : '文件解析失敗，請再試一次');
      setStage('idle');
    }
  };

  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    void handleFile(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files?.[0]);
  };

  const patch = (next: Partial<ProjectAcceptanceForm>) => {
    setForm((prev) => (prev ? { ...prev, ...next } : prev));
  };

  const updateClient = (company: string, person: string) => {
    setForm((prev) => (prev
      ? { ...prev, clientCompany: company, contactPerson: person, client: composeAcceptanceClient(company, person) }
      : prev));
  };

  const changeType = (value: string) => {
    const type = resolveAcceptanceProjectType(value);
    const profile = acceptancePlatformForType(type);
    setForm((prev) => (prev
      ? { ...prev, projectType: type, platformDesc: profile.platformDesc, warrantyMonths: profile.warrantyMonths }
      : prev));
  };

  const submit = async () => {
    if (!form || saving) return;
    if (!form.clientCompany.trim()) {
      toast.error('請填寫客戶公司名稱');
      return;
    }
    if (!form.title.trim()) {
      toast.error('請填寫項目名稱');
      return;
    }
    if (!form.deliveryDate) {
      toast.error('請選擇完整交付日期');
      return;
    }
    if (!form.no.trim()) {
      toast.error('缺少驗收單編號，請關閉後重試');
      return;
    }
    const finalForm: ProjectAcceptanceForm = {
      ...form,
      client: composeAcceptanceClient(form.clientCompany, form.contactPerson),
      items: form.items.filter((_, index) => included[index]),
    };
    setSaving(true);
    try {
      const saved = await onCreate(finalForm);
      toast.success(`已建立草稿 ${saved.acceptanceNo}`);
      onCreated(saved);
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '建立草稿失敗');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 inset-y-0 z-[110] flex items-center justify-center bg-[#0d1a2d]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="上傳文件解析"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-[960px] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-teal-200 bg-teal-50 text-teal-700">
              <Sparkles size={17} />
            </span>
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold tracking-tight text-[#0d1a2d]">上傳文件解析</h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">
                從客戶文件擷取驗收單欄位與交付項目，核對後建立新草稿。只想歸檔已簽回的照片，請用「上傳驗收照片」。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={saving}
            aria-label="關閉上傳文件解析"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0d1a2d] disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={onInputChange}
          />

          {stage === 'idle' && (
            <div
              role="button"
              tabIndex={0}
              aria-label="選擇客戶文件進行解析"
              onClick={() => inputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  inputRef.current?.click();
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex min-h-[320px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
                dragging ? 'border-teal-400 bg-teal-50/60' : 'border-slate-200 bg-[#fafafa] hover:border-teal-300 hover:bg-teal-50/30'
              }`}
            >
              <span className="grid h-12 w-12 place-items-center rounded-xl border border-teal-200 bg-teal-50 text-teal-700">
                <Upload size={22} />
              </span>
              <p className="mt-3 text-[15px] font-semibold text-[#0d1a2d]">把客戶文件拖放到這裡</p>
              <p className="mt-1 max-w-[460px] text-[12px] leading-relaxed text-slate-500">
                支援 PDF、JPG、PNG、WebP，單檔上限 15MB。系統先解析，確認後才建立草稿。
              </p>
              <span className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md border border-teal-200 bg-white px-3 text-[12px] font-medium text-teal-700">
                <Upload size={13} /> 選擇文件
              </span>
            </div>
          )}

          {stage === 'parsing' && (
            <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-teal-200 bg-teal-50">
                <Loader2 size={24} className="animate-spin text-teal-700" />
              </span>
              <p className="mt-4 text-[15px] font-semibold text-[#0d1a2d]">正在解析文件</p>
              <p className="mt-1 flex items-center gap-1.5 text-[12px] text-slate-500">
                <FileText size={14} /> {fileName}
              </p>
            </div>
          )}

          {stage === 'review' && form && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-[#fafafa] px-3 py-2">
                <FileText size={14} className="shrink-0 text-rose-600" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[#0d1a2d]">{fileName}</span>
                <span className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-700">
                  <Check size={11} /> 已解析
                </span>
                <span className="text-[11px] text-slate-500">{parser === 'web-fallback' ? '通用解析' : '驗收單解析'}</span>
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0d1a2d]"
                >
                  <RefreshCw size={12} /> 更換文件
                </button>
              </div>

              {warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-800">
                  <p className="font-semibold">核對時請留意</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {warnings.map((warning) => <li key={warning}>{warning}</li>)}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>客戶公司名稱 <span className="text-rose-600">*</span></span>
                  <Input value={form.clientCompany} onChange={(event) => updateClient(event.target.value, form.contactPerson)} placeholder="例：富興行" />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>聯絡人</span>
                  <Input value={form.contactPerson} onChange={(event) => updateClient(form.clientCompany, event.target.value)} placeholder="例：Bobo Lui" />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>聯絡方式</span>
                  <Input value={form.contact} onChange={(event) => patch({ contact: event.target.value })} placeholder="電話或電郵" />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>完整交付日期 <span className="text-rose-600">*</span></span>
                  <Input type="date" value={form.deliveryDate} onChange={(event) => patch({ deliveryDate: event.target.value })} />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600 sm:col-span-2">
                  <span>項目名稱 <span className="text-rose-600">*</span></span>
                  <Input value={form.title} onChange={(event) => patch({ title: event.target.value })} placeholder="例：進銷存系統開發" />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>系統類型</span>
                  <select
                    value={form.projectType}
                    onChange={(event) => changeType(event.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-500"
                  >
                    {PROJECT_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>保用月數</span>
                  <Input
                    type="number"
                    min={0}
                    className="text-right"
                    value={form.warrantyMonths === 0 ? '' : form.warrantyMonths}
                    placeholder="0"
                    onChange={(event) => patch({ warrantyMonths: Math.max(0, Math.floor(Number(event.target.value) || 0)) })}
                  />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>合約單號</span>
                  <Input value={form.sourceQuoteNo} onChange={(event) => patch({ sourceQuoteNo: event.target.value })} placeholder="來源報價單編號" />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>負責 PM</span>
                  <Input value={form.pm} onChange={(event) => patch({ pm: event.target.value })} placeholder="內部追蹤用" />
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 bg-[#fafafa] p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12.5px] font-semibold text-[#0d1a2d]">交付項目</p>
                  <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-500">
                    已識別 {form.items.length} 項
                  </span>
                </div>
                {form.items.length === 0 ? (
                  <p className="mt-2 rounded-md border border-dashed border-slate-200 bg-white px-3 py-4 text-center text-[12px] text-slate-500">
                    未能識別交付項目。建立草稿後可在抽屜內新增。
                  </p>
                ) : (
                  <div className="mt-2 overflow-hidden rounded-md border border-slate-200 bg-white">
                    {form.items.map((item, index) => (
                      <label
                        key={`${item.title}-${index}`}
                        className={`flex cursor-pointer items-start gap-2.5 px-3 py-2.5 ${index > 0 ? 'border-t border-slate-100' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={included[index] !== false}
                          onChange={(event) => {
                            const next = [...included];
                            next[index] = event.target.checked;
                            setIncluded(next);
                          }}
                          className="mt-0.5 h-4 w-4 accent-teal-600"
                        />
                        <span className={`min-w-0 flex-1 ${included[index] === false ? 'opacity-45' : ''}`}>
                          <span className="block text-[12.5px] font-semibold text-[#0d1a2d]">
                            {index + 1}. {item.title}
                          </span>
                          {item.bullets && (
                            <span className="mt-0.5 block whitespace-pre-line text-[11.5px] leading-relaxed text-slate-500">
                              {item.bullets}
                            </span>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-3.5">
          <p className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-slate-500">
            <Sparkles size={13} className="shrink-0 text-teal-700" />
            <span className="truncate">建立新草稿，不會覆寫既有驗收單</span>
          </p>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={close} disabled={saving}>取消</Button>
            {stage === 'review' && (
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={saving}>
                  <RefreshCw size={13} className="mr-1" /> 重新解析
                </Button>
                <Button type="button" size="sm" onClick={() => void submit()} disabled={saving} className="bg-teal-700 hover:bg-teal-800">
                  {saving ? <Loader2 size={13} className="mr-1 animate-spin" /> : <Sparkles size={13} className="mr-1" />}
                  建立草稿並開啟
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
