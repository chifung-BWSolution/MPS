import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Sparkles } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SingleLineValue } from '@/components/ui/single-line-value';
import { useBrands } from '@/hooks/useBrands';
import {
  AUDIENCE_AGE_OPTIONS,
  AUDIENCE_GENDER_OPTIONS,
  AUDIENCE_INTEREST_GROUPS,
  BRIEF_LIMITS,
  COPY_LANGUAGES,
  COPY_TONES,
  CTA_CUSTOM_ID,
  MAX_AUDIENCE_INTERESTS,
  PLATFORM_ORDER,
  PLATFORM_RULES,
  composeAudience,
  countChars,
  ctaMenuOptions,
  findCtaPreset,
  parseAudienceSelection,
  toggleAudienceInterest,
  type AudienceSelection,
  type CopyBrief,
} from '@/lib/crosspost';
import { cn } from '@/lib/utils';

export interface CrosspostComposerProps {
  value: CopyBrief;
  onChange: (next: CopyBrief) => void;
  onGenerate: () => void;
  generating: boolean;
  error: string | null;
}

const EXAMPLES = [
  {
    label: '早鳥優惠',
    text: '早鳥優惠｜{產品／療程名稱} 首次體驗價 ${金額}，優惠期至 {日期}，限 {名額} 位。包含：{內容}。',
  },
  {
    label: '新品介紹',
    text: '新品上市｜{產品名稱}：{3 個核心賣點}。適合 {適用對象}，{價格／優惠}。',
  },
  {
    label: '療程推廣',
    text: '療程推廣｜{療程名稱}（{時長}）：{體驗流程／效果描述，不可宣稱療效}，{價格／優惠}。',
  },
];

function ruleChip(platform: (typeof PLATFORM_ORDER)[number]): string {
  const rule = PLATFORM_RULES[platform];
  if (platform === 'edm') {
    return `eDM 主旨 ≤${rule.titleLimit}／內文 ≤${rule.bodyLimit}`;
  }
  return `${rule.label} ≤${rule.bodyLimit.toLocaleString()}`;
}

function counterClass(over: boolean, near: boolean): string {
  return cn(
    'text-[11px] tabular-nums',
    over ? 'font-semibold text-rose-600' : near ? 'font-medium text-amber-600' : 'text-muted-foreground',
  );
}

const controlClass =
  'h-9 w-full overflow-hidden rounded-md border border-border bg-white px-3 text-[13px] outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100';

function readAudience(audience: string): { pick: AudienceSelection; legacy: string | null } {
  const parsed = parseAudienceSelection(audience);
  if (parsed) return { pick: parsed, legacy: null };
  const trimmed = audience.trim();
  const blank: AudienceSelection = { ageId: '', genderId: '', interestIds: [] };
  if (trimmed) return { pick: blank, legacy: trimmed };
  return { pick: blank, legacy: null };
}

function AudienceFields({
  audience,
  onAudience,
}: {
  audience: string;
  onAudience: (next: string) => void;
}) {
  const lastWritten = useRef(audience);
  const initial = readAudience(audience);
  const [pick, setPick] = useState<AudienceSelection>(initial.pick);
  const [legacy, setLegacy] = useState<string | null>(initial.legacy);
  const [stashedLegacy, setStashedLegacy] = useState<string | null>(null);
  const [interestOpen, setInterestOpen] = useState(false);

  useEffect(() => {
    if (audience === lastWritten.current) return;
    lastWritten.current = audience;
    const next = readAudience(audience);
    setPick(next.pick);
    setLegacy(next.legacy);
    setStashedLegacy(null);
  }, [audience]);

  const commit = (nextPick: AudienceSelection) => {
    const composed = composeAudience(nextPick);
    const canonical = composed ? parseAudienceSelection(composed) : null;
    if (legacy && !composed) setStashedLegacy(legacy);
    if (composed) setStashedLegacy(null);
    lastWritten.current = composed;
    setPick(canonical ?? { ...nextPick, interestIds: [...nextPick.interestIds] });
    setLegacy(null);
    onAudience(composed);
  };

  const restoreLegacy = () => {
    if (!stashedLegacy) return;
    lastWritten.current = stashedLegacy;
    setLegacy(stashedLegacy);
    setPick({ ageId: '', genderId: '', interestIds: [] });
    setStashedLegacy(null);
    onAudience(stashedLegacy);
  };

  const audienceCount = countChars(audience.trim());
  const ready = Boolean(parseAudienceSelection(audience));
  const missingParts = [
    !pick.ageId ? '年齡階段' : '',
    !pick.genderId ? '性別' : '',
    pick.interestIds.length === 0 ? '興趣關注' : '',
  ].filter(Boolean);
  const selectedLabels = pick.interestIds
    .map((id) => AUDIENCE_INTEREST_GROUPS.flatMap((group) => group.options).find((item) => item.id === id)?.label)
    .filter((label): label is string => Boolean(label));
  const atInterestLimit = pick.interestIds.length >= MAX_AUDIENCE_INTERESTS;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium">
          目標受眾 <span className="text-rose-600">*</span>
        </p>
        <span className={counterClass(audienceCount > BRIEF_LIMITS.audience, false)}>
          {audienceCount} / {BRIEF_LIMITS.audience}
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        按年齡、性別與關注篩選。三項都要選；文案只會對準你選的人，不會自行假設職業或家庭。
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="crosspost-audience-age" className="text-[12px] font-medium text-[#0d1a2d]/80">
            年齡階段
          </label>
          <select
            id="crosspost-audience-age"
            value={pick.ageId}
            onChange={(event) => commit({ ...pick, ageId: event.target.value })}
            className={controlClass}
          >
            <option value="">請選擇</option>
            {AUDIENCE_AGE_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="crosspost-audience-gender" className="text-[12px] font-medium text-[#0d1a2d]/80">
            性別
          </label>
          <select
            id="crosspost-audience-gender"
            value={pick.genderId}
            onChange={(event) => commit({ ...pick, genderId: event.target.value })}
            className={controlClass}
          >
            <option value="">請選擇</option>
            {AUDIENCE_GENDER_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5 sm:col-span-2 xl:col-span-1">
          <label htmlFor="crosspost-audience-interest" className="text-[12px] font-medium text-[#0d1a2d]/80">
            興趣關注
          </label>
          <Popover open={interestOpen} onOpenChange={setInterestOpen}>
            <PopoverTrigger asChild>
              <button
                id="crosspost-audience-interest"
                type="button"
                aria-expanded={interestOpen}
                className={cn(controlClass, 'flex items-center justify-between gap-2')}
                title={selectedLabels.length > 0 ? selectedLabels.join('、') : undefined}
              >
                <SingleLineValue
                  title={selectedLabels.length > 0 ? selectedLabels.join('、') : undefined}
                  textClassName={selectedLabels.length === 0 ? 'text-muted-foreground' : undefined}
                >
                  {selectedLabels.length > 0 ? selectedLabels.join('、') : '請選擇關注'}
                </SingleLineValue>
                <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-2"
              style={{ width: 'var(--radix-popover-trigger-width)' }}
            >
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {AUDIENCE_INTEREST_GROUPS.map((group) => (
                  <div key={group.id}>
                    <p className="px-2 py-1 text-[11px] font-semibold text-muted-foreground">{group.label}</p>
                    {group.options.map((option) => {
                      const selected = pick.interestIds.includes(option.id);
                      const disabled = !selected && atInterestLimit;
                      return (
                        <label
                          key={option.id}
                          className={cn(
                            'flex h-8 items-center gap-2 overflow-hidden rounded px-2 text-[13px]',
                            disabled ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer hover:bg-muted/40',
                          )}
                        >
                          <input
                            type="checkbox"
                            className="shrink-0"
                            checked={selected}
                            disabled={disabled}
                            onChange={() => {
                              const toggled = toggleAudienceInterest(pick.interestIds, option.id);
                              if (toggled.rejected) return;
                              commit({ ...pick, interestIds: toggled.interestIds });
                            }}
                          />
                          <SingleLineValue title={option.label}>{option.label}</SingleLineValue>
                        </label>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/70 px-2 pt-2">
                <p className="text-[11px] text-muted-foreground">
                  已選 {pick.interestIds.length}/{MAX_AUDIENCE_INTERESTS}
                  {atInterestLimit ? '，取消一項才能改選' : ''}
                </p>
                <button
                  type="button"
                  disabled={pick.interestIds.length === 0}
                  onClick={() => commit({ ...pick, interestIds: [] })}
                  className="text-[11px] font-medium text-teal-700 disabled:cursor-not-allowed disabled:text-muted-foreground"
                >
                  清除
                </button>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {legacy && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
          這是以往手寫的受眾，仍會用於這次生成。重新選擇後會改以分類結果取代。
          <span className="mt-1 block break-words text-amber-800">{legacy}</span>
        </p>
      )}

      {!legacy && !ready && missingParts.length > 0 && (
        <p className="text-[12px] text-muted-foreground">請選擇：{missingParts.join('、')}</p>
      )}

      {ready && <p className="text-[11px] leading-relaxed text-muted-foreground">生成時使用：{audience}</p>}

      {stashedLegacy && !legacy && (
        <button
          type="button"
          onClick={restoreLegacy}
          title={stashedLegacy}
          className="text-[12px] font-medium text-teal-700 hover:underline"
        >
          還原以往受眾
        </button>
      )}
    </div>
  );
}

function CtaField({ cta, onCta }: { cta: string; onCta: (next: string) => void }) {
  const lastWritten = useRef(cta);
  const customDraft = useRef(findCtaPreset(cta) ? '' : cta);
  const focusCustom = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [customArmed, setCustomArmed] = useState(() => {
    const trimmed = cta.trim();
    return trimmed.length > 0 && !findCtaPreset(trimmed);
  });

  useEffect(() => {
    if (cta === lastWritten.current) return;
    lastWritten.current = cta;
    const preset = findCtaPreset(cta);
    if (preset) {
      setCustomArmed(false);
      customDraft.current = '';
      return;
    }
    if (cta.trim()) {
      setCustomArmed(true);
      customDraft.current = cta;
      return;
    }
    setCustomArmed(false);
    customDraft.current = '';
  }, [cta]);

  const preset = customArmed ? null : findCtaPreset(cta);
  const showCustom = customArmed;
  const choice = showCustom ? CTA_CUSTOM_ID : (preset?.id ?? '');
  const customLabel = ctaMenuOptions().find((item) => item.id === CTA_CUSTOM_ID)?.label ?? '自定義…';
  const closedLabel = showCustom ? customLabel : (preset?.label ?? '');
  const ctaCount = countChars(cta.trim());

  const selectChoice = (next: string) => {
    if (next === CTA_CUSTOM_ID) {
      focusCustom.current = true;
      const restored = customArmed ? cta : customDraft.current;
      customDraft.current = restored;
      lastWritten.current = restored;
      setCustomArmed(true);
      onCta(restored);
      return;
    }
    focusCustom.current = false;
    if (customArmed) customDraft.current = cta;
    if (!next) {
      lastWritten.current = '';
      setCustomArmed(false);
      onCta('');
      return;
    }
    const selected = ctaMenuOptions().find((item) => item.id === next);
    if (!selected || selected.id === CTA_CUSTOM_ID) return;
    lastWritten.current = selected.label;
    setCustomArmed(false);
    onCta(selected.label);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="crosspost-cta" className="text-[13px] font-medium">
          CTA（行動號召） <span className="text-rose-600">*</span>
        </label>
        <span className={counterClass(ctaCount > BRIEF_LIMITS.cta, false)}>
          {ctaCount} / {BRIEF_LIMITS.cta}
        </span>
      </div>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild>
          <button
            id="crosspost-cta"
            type="button"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className={cn(controlClass, 'flex items-center justify-between gap-2')}
            title={closedLabel || undefined}
          >
            <SingleLineValue
              title={closedLabel || undefined}
              textClassName={!closedLabel ? 'text-muted-foreground' : undefined}
            >
              {closedLabel || '請選擇'}
            </SingleLineValue>
            <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-1"
          style={{ width: 'var(--radix-popover-trigger-width)' }}
          onCloseAutoFocus={(event) => {
            if (!focusCustom.current) return;
            event.preventDefault();
            focusCustom.current = false;
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        >
          <div role="menu" aria-label="行動號召" className="max-h-64 overflow-y-auto">
            {ctaMenuOptions().map((option) => {
              const selected = choice === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    selectChoice(option.id);
                    setMenuOpen(false);
                  }}
                  title={option.label}
                  className={cn(
                    'flex h-8 w-full items-center overflow-hidden rounded px-2 text-[13px] hover:bg-muted/50',
                    selected && 'bg-teal-50 font-medium text-teal-800',
                  )}
                >
                  <SingleLineValue title={option.label}>{option.label}</SingleLineValue>
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
      {!showCustom && !preset && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          打開清單後第一個是自定義。預設句不含優惠碼、價格、日期或連結。
        </p>
      )}
      {preset && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          生成時原句使用「{preset.label}」。優惠碼、日期或連結請改選「自定義」。
        </p>
      )}
      {showCustom && (
        <div className="space-y-1.5 rounded-md border border-teal-200 bg-teal-50/70 p-3">
          <label htmlFor="crosspost-cta-custom" className="text-[12px] font-medium text-teal-900">
            自定義行動號召
          </label>
          <input
            ref={inputRef}
            id="crosspost-cta-custom"
            value={cta}
            onChange={(event) => {
              customDraft.current = event.target.value;
              lastWritten.current = event.target.value;
              onCta(event.target.value);
            }}
            placeholder="例：立即預約並輸入優惠碼 EARLY20"
            className={controlClass}
          />
          <p className="text-[11px] leading-relaxed text-teal-900/80">
            這裡的優惠碼、價格、日期與連結會原句保留，不會被改成別的數字。
          </p>
        </div>
      )}
    </div>
  );
}

export function CrosspostComposer({
  value,
  onChange,
  onGenerate,
  generating,
  error,
}: CrosspostComposerProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { brands, loading: brandsLoading } = useBrands();

  const brandOptions = useMemo(
    () =>
      brands
        .filter((brand) => brand.isActive !== false)
        .slice()
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [brands],
  );

  const coreCount = countChars(value.coreInfo.trim());
  const notesCount = countChars((value.extraNotes ?? '').trim());

  const missing: string[] = [];
  if (!value.coreInfo.trim()) missing.push('活動／產品核心資訊');
  if (!value.audience.trim()) missing.push('目標受眾');
  if (!value.cta.trim()) missing.push('CTA');

  const canGenerate = missing.length === 0 && !generating;

  const handleBrandChange = (brandId: string) => {
    if (!brandId) {
      onChange({ ...value, brandId: null, brandName: undefined });
      return;
    }
    const brand = brandOptions.find((item) => item.id === brandId);
    onChange({ ...value, brandId: brand?.id ?? null, brandName: brand?.displayName });
  };

  return (
    <section className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[rgba(13,26,45,0.06)] px-5 py-3.5">
        <div className="flex min-w-0 items-start gap-2">
          <Sparkles size={18} className="mt-0.5 shrink-0 text-teal-600" />
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-[#0d1a2d]">輸入活動資料</h2>
            <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
              寫下活動或產品的重點，再選受眾與行動號召。生成後會開啟獨立結果頁，可隨時返回修改再生成。
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-[rgba(13,26,45,0.08)] bg-[#fbfdff] px-2.5 py-1 text-[11px] text-muted-foreground">
          IG · FB · Threads · 小紅書 · eDM
        </span>
      </div>

      <div className="space-y-6 p-5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="crosspost-core" className="text-[13px] font-medium">
            活動／產品核心資訊 <span className="text-rose-600">*</span>
          </label>
          <span className={counterClass(coreCount > BRIEF_LIMITS.coreInfo, false)}>
            {coreCount.toLocaleString()} / {BRIEF_LIMITS.coreInfo.toLocaleString()}
          </span>
        </div>
        <textarea
          id="crosspost-core"
          value={value.coreInfo}
          onChange={(event) => onChange({ ...value, coreInfo: event.target.value })}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              if (canGenerate) onGenerate();
            }
          }}
          rows={8}
          placeholder="例：早鳥優惠 $1,880 三十分鐘療程，優惠期至 12 月 31 日，名額 50 位。"
          className="min-h-[200px] w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">快速範例：</span>
          {EXAMPLES.map((example) => (
            <button
              key={example.label}
              type="button"
              onClick={() => onChange({ ...value, coreInfo: example.text })}
              title="會覆蓋目前的核心資訊"
              className="rounded border border-border bg-muted/20 px-2 py-0.5 text-[11px] text-[#0d1a2d]/70 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
            >
              {example.label}
            </button>
          ))}
        </div>
      </div>

      <AudienceFields
        audience={value.audience}
        onAudience={(audience) => onChange({ ...value, audience })}
      />

      <CtaField cta={value.cta} onCta={(cta) => onChange({ ...value, cta })} />

      <div className="rounded-md border border-[rgba(13,26,45,0.06)] bg-[#f5f8fc] p-3">
        <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">本次輸出（自動帶平台上限）</p>
        <div className="flex flex-wrap gap-1.5">
          {PLATFORM_ORDER.map((platform) => (
            <span
              key={platform}
              className="rounded border border-white bg-white px-2 py-0.5 text-[11px] font-medium text-[#0d1a2d]/75"
            >
              {ruleChip(platform)}
            </span>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setAdvancedOpen((open) => !open)}
        className="flex w-full items-center justify-between rounded-md border border-border/70 px-3 py-2 text-[12px] font-medium text-[#0d1a2d]/75 transition-colors hover:bg-muted/20"
        aria-expanded={advancedOpen}
      >
        <span>進階設定（品牌、語氣、語言、補充限制）</span>
        {advancedOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {advancedOpen && (
        <div className="space-y-3 rounded-md border border-border/60 p-3">
          <div className="space-y-1.5">
            <label htmlFor="crosspost-brand" className="text-[13px] font-medium">
              品牌（選填）
            </label>
            <select
              id="crosspost-brand"
              value={value.brandId ?? ''}
              onChange={(event) => handleBrandChange(event.target.value)}
              className="w-full rounded-md border border-border bg-white px-3 py-2 text-[13px] outline-none focus:border-teal-500"
            >
              <option value="">{brandsLoading ? '載入品牌中…' : '不指定'}</option>
              {brandOptions.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.displayName}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">只作語氣提示與歷史篩選，不會自動套用品牌資料。</p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="crosspost-tone" className="text-[13px] font-medium">
                語氣
              </label>
              <select
                id="crosspost-tone"
                value={value.tone ?? '專業可信'}
                onChange={(event) => onChange({ ...value, tone: event.target.value })}
                className="w-full rounded-md border border-border bg-white px-3 py-2 text-[13px] outline-none focus:border-teal-500"
              >
                {COPY_TONES.map((tone) => (
                  <option key={tone} value={tone}>
                    {tone}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="crosspost-language" className="text-[13px] font-medium">
                語言
              </label>
              <select
                id="crosspost-language"
                value={value.language ?? 'zh-HK'}
                onChange={(event) =>
                  onChange({
                    ...value,
                    language: event.target.value as CopyBrief['language'],
                  })
                }
                className="w-full rounded-md border border-border bg-white px-3 py-2 text-[13px] outline-none focus:border-teal-500"
              >
                {COPY_LANGUAGES.map((language) => (
                  <option key={language.id} value={language.id}>
                    {language.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="crosspost-notes" className="text-[13px] font-medium">
                補充限制（選填）
              </label>
              <span className={counterClass(notesCount > BRIEF_LIMITS.extraNotes, false)}>
                {notesCount} / {BRIEF_LIMITS.extraNotes.toLocaleString()}
              </span>
            </div>
            <textarea
              id="crosspost-notes"
              value={value.extraNotes ?? ''}
              onChange={(event) => onChange({ ...value, extraNotes: event.target.value })}
              rows={3}
              placeholder="例：不可宣稱療效；必須提及優惠期至 12 月 31 日；避免「最」字。"
              className="w-full resize-y rounded-md border border-border bg-white px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.06)] pt-4">
        <div className="min-w-0 space-y-1">
          {missing.length > 0 && (
            <p className="text-[12px] text-muted-foreground">
              還需填寫：<span className="font-medium text-[#0d1a2d]">{missing.join('、')}</span>
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
              {error}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            Ctrl／⌘ + Enter 也可生成；每次生成都會另行存入歷史。
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          disabled={!canGenerate}
          className={cn(
            'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md px-5 text-[13px] font-semibold text-white transition-colors',
            canGenerate ? 'bg-teal-600 hover:bg-teal-700 active:scale-[0.99]' : 'cursor-not-allowed bg-teal-600/50',
          )}
        >
          {generating ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {generating ? '生成中…（約 20–40 秒）' : '生成文案'}
        </button>
      </div>
      </div>
    </section>
  );
}
