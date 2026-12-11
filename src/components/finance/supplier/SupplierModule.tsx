import { useSupplierJumpContext } from '@/hooks/useSupplierJump';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { WebPageSupplierModule } from './WebPageSupplierModule';
import { SupplierTypesSettings } from './SupplierTypesSettings';
import { SupplierJumpBanner } from './SupplierJumpBanner';

export function SupplierModule({ subModule }: { subModule?: string }) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const active = subModule || 'suppliers';
  const jump = useSupplierJumpContext();
  // 跳轉目標改變時重新初始化子頁的搜尋／表單預填。
  const jumpKey = jump
    ? `${jump.name ?? ''}|${jump.type ?? ''}|${jump.returnTo}`
    : 'none';

  const getTitle = () => {
    switch (active) {
      case 'supplier-types':
        return {
          title: '供應商類型',
          subtitle: '管理供應商類型分類與顯示名稱，供供應商名單與支出選用。',
        };
      default:
        return {
          title: '供應商管理',
          subtitle: '管理可購買反向連結的網站／供應商名單。',
        };
    }
  };

  const { title, subtitle } = getTitle();

  return (
    <div className="space-y-6">
      <SupplierJumpBanner jump={jump} />
      {isModern ? (
        <PageHero kicker="會計財務" title={title} description={subtitle} />
      ) : (
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">{title}</h1>
          <p className="text-[14px] text-muted-foreground mt-1">{subtitle}</p>
        </div>
      )}
      {active === 'supplier-types' ? (
        <SupplierTypesSettings key={jumpKey} jump={jump} />
      ) : (
        <WebPageSupplierModule key={jumpKey} jump={jump} />
      )}
    </div>
  );
}
