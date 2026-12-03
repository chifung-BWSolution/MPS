import type { ReactNode } from 'react';

interface Props {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

/** 兩個報價編輯器共用的左側表單分區，確保視覺一致 */
export function QuoteSection({ title, children, action }: Props) {
  return (
    <section className="py-5 px-5 border-b border-slate-100 last:border-0">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h3 className="text-[11px] font-semibold tracking-[0.2em] text-slate-400">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
