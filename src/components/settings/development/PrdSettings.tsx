import { useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { panelClass } from './shared';

const source = import.meta.glob<string>(
  ['/docs/05-Page-Specifications/*.md', '/docs/development_plan/*/PRD-*.md'],
  { eager: true, import: 'default', query: '?raw' },
);
const documents = Object.entries(source).map(([path, markdown]) => ({
  path,
  markdown,
  title: markdown.match(/^# (.+)/m)?.[1]?.replace(/^(Page Specification\s*[—–-]\s*|PRD\s*[—–-]\s*)/, '').trim() ??
    path.split('/').at(-1)!.replace(/\.md$/, ''),
  plan: path.includes('/development_plan/'),
})).sort((a, b) => a.path.localeCompare(b.path, 'zh-HK'));

export default function PrdSettings() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('/docs/05-Page-Specifications/README.md');
  const term = search.trim().toLowerCase();
  const matches = documents.filter(doc => doc.title.toLowerCase().includes(term) || doc.path.toLowerCase().includes(term));
  const document = matches.find(doc => doc.path === selected) ?? matches[0];

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className={panelClass + ' flex flex-col self-start p-3 lg:sticky lg:top-[calc(72px+var(--app-banner-h))] lg:max-h-[calc(100dvh-96px-var(--app-banner-h))]'}>
        <label htmlFor="prd-search" className="text-sm font-medium">搜尋文件</label>
        <Input id="prd-search" value={search} onChange={event => setSearch(event.target.value)} className="mt-1.5 shrink-0" />
        <nav aria-label="PRD 文件" className="mt-3 min-h-0 max-h-[40dvh] space-y-3 overflow-y-auto lg:max-h-none">
          {[false, true].map(plan => {
            const group = matches.filter(doc => doc.plan === plan);
            return group.length > 0 && (
              <div key={String(plan)}>
                <h2 className="px-2 py-1 text-sm font-semibold">{plan ? '歷史開發需求' : '頁面規格'}</h2>
                {group.map(doc => (
                  <button
                    key={doc.path}
                    type="button"
                    aria-current={document?.path === doc.path ? 'true' : undefined}
                    className={cn('block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      document?.path === doc.path && 'bg-muted font-semibold')}
                    onClick={() => setSelected(doc.path)}
                  >
                    {doc.title}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>
      <article className={panelClass + ' overflow-hidden p-4 sm:p-6'}>
        {document ? (
          <Markdown
            skipHtml
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => <h2 className="mb-4 text-2xl font-semibold">{children}</h2>,
              h2: ({ children }) => <h3 className="mb-2 mt-6 text-xl font-semibold">{children}</h3>,
              h3: ({ children }) => <h4 className="mb-2 mt-4 text-base font-semibold">{children}</h4>,
              p: ({ children }) => <p className="my-2 max-w-prose break-words text-sm leading-6">{children}</p>,
              pre: ({ children }) => <pre className="my-3 overflow-x-auto rounded-md bg-muted p-3 text-sm">{children}</pre>,
              ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-6 text-sm">{children}</ul>,
              ol: ({ children, start }) => <ol className="my-2 list-decimal space-y-1 pl-6 text-sm" start={start}>{children}</ol>,
              table: ({ children }) => <div className="my-3 overflow-x-auto"><table className="w-full border-collapse text-sm">{children}</table></div>,
              th: ({ children, style }) => <th className="border bg-muted p-2 text-left" scope="col" style={style}>{children}</th>,
              td: ({ children, style }) => <td className="border p-2 align-top" style={style}>{children}</td>,
              a: ({ href, children }) => {
                const directory = document.path.slice(0, document.path.lastIndexOf('/') + 1);
                const path = href?.startsWith('./') ? directory + href.slice(2).split('#')[0] : href;
                const linked = documents.find(doc => doc.path === path);
                if (linked) {
                  return <button type="button" className="text-primary underline" onClick={() => { setSearch(''); setSelected(linked.path); }}>{children}</button>;
                }
                return /^(https?:|mailto:)/i.test(href ?? '') ? <a className="text-primary underline" href={href}>{children}</a> : <span>{children}</span>;
              },
              img: ({ alt }) => alt ? <span>{alt}</span> : null,
              input: ({ checked }) => <input type="checkbox" checked={checked ?? false} disabled aria-label="清單狀態" />,
            }}
          >
            {document.markdown}
          </Markdown>
        ) : <p className="text-sm text-muted-foreground">找不到符合的文件。</p>}
      </article>
    </div>
  );
}
