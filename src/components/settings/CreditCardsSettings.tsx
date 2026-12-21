import { useMemo, useState } from 'react';
import { Pencil, Plus, Save, Search } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useCompanies } from '@/hooks/useCompanies';
import { useBrands } from '@/hooks/useBrands';
import { useActiveStaffOptions } from '@/hooks/useActiveStaffOptions';
import { useCreditCards } from '@/hooks/useCreditCards';
import {
  CREDIT_CARD_BANKS,
  CREDIT_CARD_MONTHS,
  cardTitle,
  creditCardYearOptions,
  formatBrandOptionLabel,
  formatCompanyOptionLabel,
  isCardExpiringSoon,
  isValidExpiry,
  isValidLastFour,
  joinExpiry,
  normalizeLastFour,
  splitExpiry,
  type CreditCardInput,
  type CreditCardRecord,
} from '@/lib/creditCards';
import { Button } from '@/components/ui/button';
import { CrudModal, CrudModalFooter } from '@/components/ui/crud-modal';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Switch } from '@/components/ui/switch';
import type { Brand, Company } from '@/types/app';
import { RequiredMark } from '@/components/ui/required-mark';

type StatusFilter = 'all' | 'active' | 'inactive';

type Draft = {
  label: string;
  companyListId: string;
  brandListId: string;
  lastFour: string;
  bank: string;
  purpose: string;
  holder: string;
  custodianId: string;
  expiryYear: string;
  expiryMonth: string;
  notes: string;
  isActive: boolean;
};

const emptyDraft = (): Draft => ({
  label: '',
  companyListId: '',
  brandListId: '',
  lastFour: '',
  bank: '',
  purpose: '',
  holder: '',
  custodianId: '',
  expiryYear: '',
  expiryMonth: '',
  notes: '',
  isActive: true,
});

function companyKey(company: Company) {
  return company.uuid || company.id;
}

function toInput(draft: Draft): CreditCardInput {
  return {
    label: draft.label,
    companyListId: draft.companyListId,
    brandListId: draft.brandListId,
    lastFour: draft.lastFour,
    bank: draft.bank,
    purpose: draft.purpose,
    holder: draft.holder,
    custodianId: draft.custodianId || null,
    expiry: joinExpiry(draft.expiryYear, draft.expiryMonth),
    notes: draft.notes,
    isActive: draft.isActive,
  };
}

export function CreditCardsSettings() {
  const { cards, loading, error, addCard, updateCard } = useCreditCards();
  const { companies, loading: companiesLoading } = useCompanies();
  const { brands, loading: brandsLoading } = useBrands();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const visibleCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((card) => {
      if (statusFilter === 'active' && !card.isActive) return false;
      if (statusFilter === 'inactive' && card.isActive) return false;
      if (!q) return true;
      const company = companies.find((item) => companyKey(item) === card.companyListId);
      const brand = brands.find((item) => item.id === card.brandListId);
      const haystack = [
        cardTitle(card),
        card.lastFour,
        card.bank,
        card.purpose,
        card.holder,
        card.custodianName,
        company?.companyCode || card.companyCode,
        brand?.brandCode || card.brandCode,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [cards, search, statusFilter, companies, brands]);

  const handleAdd = () => {
    setEditingCard(null);
    setIsModalOpen(true);
  };

  const handleEdit = (card: CreditCardRecord) => {
    setEditingCard(card);
    setIsModalOpen(true);
  };

  const handleSave = async (draft: Draft) => {
    setSaving(true);
    const result = editingCard
      ? await updateCard(editingCard.id, toInput(draft))
      : await addCard(toInput(draft));
    setSaving(false);
    if (result.error) {
      toast.error(editingCard ? '儲存失敗' : '新增失敗', { description: result.error.message });
      return;
    }
    toast.success(editingCard ? '信用卡已更新' : '信用卡已新增');
    setIsModalOpen(false);
    setEditingCard(null);
  };

  const handleToggleActive = async (card: CreditCardRecord) => {
    const result = await updateCard(card.id, {
      label: card.label,
      companyListId: card.companyListId,
      brandListId: card.brandListId,
      lastFour: card.lastFour,
      bank: card.bank,
      purpose: card.purpose,
      holder: card.holder,
      custodianId: card.custodianId,
      expiry: card.expiry,
      notes: card.notes,
      isActive: !card.isActive,
    });
    if (result.error) {
      toast.error('更新狀態失敗', { description: result.error.message });
      return;
    }
    toast.success(card.isActive ? '已停用信用卡' : '已啟用信用卡');
  };

  const loadingAll = loading || companiesLoading || brandsLoading;

  return (
    <div className="space-y-5">
      <div className="page-filter-controls flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-[280px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜尋卡片名稱、末四位、銀行…"
            className="w-full pl-9 pr-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          className="h-9 px-3 border border-border rounded-md text-[13px] bg-white focus:outline-none focus:ring-1 focus:ring-teal-600"
        >
          <option value="all">全部狀態</option>
          <option value="active">啟用</option>
          <option value="inactive">停用</option>
        </select>
        <Button size="sm" className="ml-auto bg-teal-600 hover:bg-teal-700 text-white" onClick={handleAdd}>
          <Plus size={14} className="mr-1.5" />
          新增信用卡
        </Button>
      </div>
      <PageFilterResultBar
        filteredCount={visibleCards.length}
        totalCount={cards.length}
        onReset={() => {
          setSearch('');
          setStatusFilter('all');
        }}
      />

      {error && (
        <p className="text-[12px] text-rose-600 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
          無法載入信用卡：{error}
        </p>
      )}

      <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/30">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">卡片名稱</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">末四位</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">公司</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">品牌</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">銀行</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">到期</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">用途</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">保管人</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">狀態</th>
                <th className="text-right px-4 py-2.5 font-medium text-muted-foreground">操作</th>
              </tr>
            </thead>
            <tbody>
              {loadingAll && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-muted-foreground">
                    載入中…
                  </td>
                </tr>
              )}
              {!loadingAll && visibleCards.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-muted-foreground">
                    {search.trim() || statusFilter !== 'all'
                      ? '沒有符合的信用卡'
                      : '尚未建立信用卡。請按「新增信用卡」。'}
                  </td>
                </tr>
              )}
              {!loadingAll &&
                visibleCards.map((card) => {
                  const company = companies.find((item) => companyKey(item) === card.companyListId);
                  const brand = brands.find((item) => item.id === card.brandListId);
                  const companyCode = company?.companyCode || card.companyCode || '—';
                  const brandCode = brand?.brandCode || card.brandCode || '—';
                  const expiringSoon = card.isActive && isCardExpiringSoon(card.expiry);
                  return (
                    <tr key={card.id} className="border-t border-border/50 hover:bg-muted/10 transition-colors duration-200">
                      <td className="px-4 py-3 font-medium">{cardTitle(card)}</td>
                      <td className="px-4 py-3 font-mono text-[12px] text-muted-foreground">•••• {card.lastFour}</td>
                      <td className="px-4 py-3">{companyCode}</td>
                      <td className="px-4 py-3">{brandCode}</td>
                      <td className="px-4 py-3">{card.bank}</td>
                      <td className={cn('px-4 py-3', expiringSoon && 'text-amber-600 font-medium')}>
                        {card.expiry}
                        {expiringSoon ? <span className="ml-1 text-[11px]">即將到期</span> : null}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{card.purpose || '—'}</td>
                      <td className="px-4 py-3">{card.custodianName || '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={card.isActive}
                            onCheckedChange={() => void handleToggleActive(card)}
                          />
                          <span className={cn('text-[12px]', card.isActive ? 'text-teal-700' : 'text-amber-700')}>
                            {card.isActive ? '啟用' : '已停用'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleEdit(card)}
                            className="p-1 hover:bg-muted rounded transition-colors"
                            title="編輯"
                          >
                            <Pencil size={12} className="text-teal-600" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <CreditCardFormModal
          card={editingCard}
          companies={companies}
          brands={brands}
          saving={saving}
          onSave={handleSave}
          onClose={() => {
            if (saving) return;
            setIsModalOpen(false);
            setEditingCard(null);
          }}
        />
      )}
    </div>
  );
}

function CreditCardFormModal({
  card,
  companies,
  brands,
  saving,
  onSave,
  onClose,
}: {
  card: CreditCardRecord | null;
  companies: Company[];
  brands: Brand[];
  saving: boolean;
  onSave: (draft: Draft) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => {
    if (!card) return emptyDraft();
    const expiry = splitExpiry(card.expiry);
    return {
      label: card.label,
      companyListId: card.companyListId,
      brandListId: card.brandListId,
      lastFour: card.lastFour,
      bank: card.bank,
      purpose: card.purpose,
      holder: card.holder,
      custodianId: card.custodianId || '',
      expiryYear: expiry.year,
      expiryMonth: expiry.month,
      notes: card.notes,
      isActive: card.isActive,
    };
  });
  const { options: staffOptions } = useActiveStaffOptions([draft.custodianId]);
  const yearOptions = useMemo(
    () => creditCardYearOptions(new Date(), draft.expiryYear),
    [draft.expiryYear],
  );

  const companyOptions = useMemo(() => {
    return companies.filter((company) => {
      const id = companyKey(company);
      if (!id) return false;
      return company.isActive || id === draft.companyListId;
    });
  }, [companies, draft.companyListId]);

  const brandOptions = useMemo(() => {
    return brands.filter((brand) => brand.isActive || brand.id === draft.brandListId);
  }, [brands, draft.brandListId]);

  const canSave =
    Boolean(draft.label.trim()) &&
    Boolean(draft.companyListId) &&
    Boolean(draft.brandListId) &&
    isValidLastFour(draft.lastFour) &&
    Boolean(draft.bank) &&
    isValidExpiry(joinExpiry(draft.expiryYear, draft.expiryMonth));

  return (
    <CrudModal
      isOpen
      onClose={onClose}
      title={card ? '編輯信用卡' : '新增信用卡'}
      size="md"
      footer={
        <CrudModalFooter className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-border rounded-md text-[13px] font-medium hover:bg-muted/50 transition-colors duration-200"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            disabled={!canSave || saving}
            className="flex items-center gap-1.5 px-4 py-2 bg-teal-600 text-white rounded-md text-[13px] font-medium hover:bg-teal-700 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save size={13} /> {saving ? '儲存中…' : card ? '儲存' : '新增'}
          </button>
        </CrudModalFooter>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
          <div>
            <div className="text-[12px] font-medium">使用狀態</div>
            <div className="text-[11px] text-muted-foreground">
              {draft.isActive ? '使用中，可選作付款卡' : '已停用，仍會顯示在列表中'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={cn('text-[12px] font-medium', draft.isActive ? 'text-teal-700' : 'text-amber-700')}>
              {draft.isActive ? '使用中' : '已停用'}
            </span>
            <Switch
              checked={draft.isActive}
              onCheckedChange={(isActive) => setDraft({ ...draft, isActive })}
              aria-label={draft.isActive ? '停用信用卡' : '啟用信用卡'}
            />
          </div>
        </div>
        <div>
          <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">卡片名稱<RequiredMark /></label>
          <input
            className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="例：Franco's card - BWF"
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">所屬公司<RequiredMark /></label>
            <select
              className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
              value={draft.companyListId}
              onChange={(e) => setDraft({ ...draft, companyListId: e.target.value })}
            >
              <option value="">選擇公司</option>
              {companyOptions.map((company) => {
                const id = companyKey(company);
                return (
                  <option key={id} value={id}>
                    {formatCompanyOptionLabel(company)}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">品牌<RequiredMark /></label>
            <select
              className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
              value={draft.brandListId}
              onChange={(e) => setDraft({ ...draft, brandListId: e.target.value })}
            >
              <option value="">選擇品牌</option>
              {brandOptions.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {formatBrandOptionLabel(brand)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">銀行<RequiredMark /></label>
            <select
              className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
              value={draft.bank}
              onChange={(e) => setDraft({ ...draft, bank: e.target.value })}
            >
              <option value="">選擇銀行</option>
              {CREDIT_CARD_BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {bank}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">卡號末四位<RequiredMark /></label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
              value={draft.lastFour}
              onChange={(e) => setDraft({ ...draft, lastFour: normalizeLastFour(e.target.value) })}
              placeholder="0000"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">到期日<RequiredMark /></label>
            <div className="grid grid-cols-2 gap-2">
              <select
                className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
                value={draft.expiryYear}
                onChange={(e) => setDraft({ ...draft, expiryYear: e.target.value })}
              >
                <option value="">年</option>
                {yearOptions.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
              <select
                className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
                value={draft.expiryMonth}
                onChange={(e) => setDraft({ ...draft, expiryMonth: e.target.value })}
              >
                <option value="">月</option>
                {CREDIT_CARD_MONTHS.map((month) => (
                  <option key={month} value={month}>
                    {month}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">用途</label>
            <input
              className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
              value={draft.purpose}
              onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
              placeholder="例：廣告投放、工具訂閱"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">卡主</label>
            <input
              className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white"
              value={draft.holder}
              onChange={(e) => setDraft({ ...draft, holder: e.target.value })}
              placeholder="持卡人名稱"
            />
          </div>
          <div>
            <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">保管人</label>
            <SearchableSelect
              value={draft.custodianId}
              onValueChange={(custodianId) => setDraft({ ...draft, custodianId })}
              options={[{ value: '', label: '（未指定）' }, ...staffOptions]}
              placeholder="選擇保管人"
              searchPlaceholder="搜尋姓名或電郵..."
              emptyText="沒有可選同事"
            />
          </div>
        </div>
        <div>
          <label className="text-[12px] font-medium text-muted-foreground block mb-1.5">備註</label>
          <textarea
            className="w-full px-3 py-2 border border-border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600 bg-white min-h-[72px]"
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            placeholder="遺失、更換、續期等備註"
          />
        </div>
      </div>
    </CrudModal>
  );
}
