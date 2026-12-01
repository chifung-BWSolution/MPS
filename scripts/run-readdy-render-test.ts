import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import ts from 'typescript';
import { captureRenderedPage, captureVisiblePage, discardProbeOverlays, extractInteractiveWidgets, extractSharedChromeFromScenes, formatBrowserlessError, mergeFooterAcrossViewports, mergeNavbarAcrossViewports, prepareNavigationForImport, prepareScrollReveals, publishCapturedImages, resolveRenderUrl } from '../supabase/functions/_shared/readdy-render.ts';
import { fitCapturedImage, splitCssLayers } from '../supabase/functions/_shared/readdy-image-layout.ts';
import { CAPTURE_DEVICES, comparePageLayouts, LAYOUT_MEASUREMENT_VERSION, type PageLayout } from '../supabase/functions/_shared/readdy-layout-score.ts';
import { inferContainerStackLayout } from '../supabase/functions/_shared/readdy-stack-layout.ts';
import { CODE_COMPONENTS, WIDGET_CONTROL_TITLES, buildCodeComponentForKind, buildFooterCodeComponent, buildNavbarCodeComponent } from '../supabase/functions/_shared/readdy-code-components.ts';
import { applyPaintedTextCase, mergePaintedText, readPaintedTextLines } from '../supabase/functions/_shared/readdy-text-layout.ts';
import { analyzeReaddyFileMap } from '../src/lib/readdyProjectAnalyzer.ts';

const path = '/design-center/';
const origin = 'https://officedesign.hk';
const url = resolveRenderUrl(origin, path);
assert.equal(url.href, origin + path);
assert.throws(() => resolveRenderUrl('https://127.0.0.1', '/'));
assert.throws(() => resolveRenderUrl(origin, '//example.com'));
assert.throws(
  () => resolveRenderUrl(origin, '/design-center/:slug'),
  /動態 id/,
);
assert.equal(analyzeReaddyFileMap({
  'index.html': '<title>Office Design</title>',
  'public/sitemap.xml': `<urlset><url><loc>${url.href}</loc></url></urlset>`,
}, { sourceType: 'upload' }).sourceOrigin, origin);

const title = 'OFFICE DESIGN & BUILD';
const text = { id: 'dom-0-0', type: 'text', text: title, htmlTag: 'h1', layout: { width: '380px' } };
const image = { id: 'dom-0-1', type: 'image', src: origin + '/desktop.jpg' };
const menu = { id: 'dom-0-2', type: 'text', text: '開啟選單' };
const root = { id: 'dom-0', type: 'section', name: 'PageBanner', children: [text, image], layout: { height: '720px' } };
const phone = {
  ...root,
  layout: { height: '600px' },
  children: [{ ...text, layout: { width: '350px' } }, { ...image, src: origin + '/phone.jpg' }, menu],
};
const devices = { desktop: 1440, tablet: 834, phone: 390 };
const widgetCaptures: number[] = [];
const revealCaptures: number[] = [];
let mirrorWebp: ((scenes: unknown[]) => Promise<unknown[]>) | undefined;
const provider: typeof fetch = async (input, init) => {
  assert.equal(new URL(String(input)).pathname, '/function');
  const { code, context } = JSON.parse(String(init?.body));
  assert.equal(context.url, url.href);
  assert.deepEqual(context.widths, devices);
  assert.ok(code.includes('globalThis.readPaintedTextLines ='), 'Browserless script must inject readPaintedTextLines into page context');
  assert.ok(code.includes('globalThis.fitCapturedImage ='), 'Browserless script must inject fitCapturedImage into page context');
  assert.ok(code.includes('globalThis.inferContainerStackLayout ='), 'Browserless script must inject inferContainerStackLayout into page context');
  assert.ok(code.includes('extractInteractiveWidgets'), 'Browserless script must include extractInteractiveWidgets');
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
  const program = await import(moduleUrl);
  let width = 0;
  const result = await program.default({
    context,
    page: {
      setRequestInterception: async () => {},
      on: () => {},
      setViewport: async (viewport: { width: number }) => { width = viewport.width; },
      goto: async () => ({ ok: () => true }),
      url: () => url.href,
      evaluate: async (fn: () => unknown) => {
        if (fn.name === 'mirrorCapturedWebp') {
          mirrorWebp = new Function('location', 'fetch', 'return (' + fn.toString() + ')')(
            new URL(origin),
            async (src: string, init: RequestInit) => {
              assert.equal(src, origin + '/ai/img_res/portrait.webp');
              assert.equal(init.mode, 'same-origin');
              assert.equal(init.redirect, 'error');
              return new Response('RIFF0000WEBPfixture');
            },
          );
          return;
        }
        if (fn.name === 'prepareImportReveals') {
          assert.match(fn.toString(), /await discardOverlays\(prepareReveals\)/);
          revealCaptures.push(width);
          return;
        }
        if (fn.name === 'prepareImportWidgets') {
          assert.match(fn.toString(), /discardProbeOverlays/);
          assert.match(fn.toString(), /await prepareNavigation\(\);[\s\S]*await extractWidgets\(\);/);
          widgetCaptures.push(width);
          return;
        }
        if (fn.name === 'captureVisiblePage') return { scenes: [width === devices.phone ? phone : root], limitations: [] };
        if (fn.name === 'measurePageLayout') return { version: context.measurementVersion, width, height: 800, regions: [{ key: 'text:' + title, x: 30, y: 40, width: 200, height: 35 }] };
        if (fn.toString().includes('scrollHeight')) return 800;
      },
      screenshot: async () => 'YQ==',
    },
  });
  return Response.json(result);
};
const capture = await captureRenderedPage(url, 1440, 'fixture-token', provider);
assert.equal(capture.images.phone, 'YQ==');
assert.deepEqual(capture.scenes.phone, [phone]);
const preview = await captureRenderedPage(url, 1440, 'fixture-token', provider, true);
assert.deepEqual(preview.scenes, {});
assert.deepEqual(widgetCaptures, Object.values(devices), 'Extract interactive widgets for every imported viewport only');
assert.deepEqual(revealCaptures, Object.values(devices), 'Probe scroll reveals before capturing each editable viewport');

{
  let scrollY = 0;
  const makeLayer = (reveals: boolean) => {
    const attrs = new Map<string, string>();
    const style = new Map<string, string>();
    return {
      reveals, attrs, style: Object.assign(style, { setProperty: style.set.bind(style) }),
      closest: () => null,
      getAnimations: () => [],
      getBoundingClientRect: () => ({ top: 1600 - scrollY, bottom: 1750 - scrollY, width: 500, height: 150 }),
      setAttribute: attrs.set.bind(attrs),
    };
  };
  const card = makeLayer(true);
  const hidden = makeLayer(false);
  const mockGlobals = {
    window: { get scrollY() { return scrollY; }, innerHeight: 900, scrollTo: ({ top }: { top: number }) => { scrollY = top; } },
    document: { documentElement: { scrollHeight: 2700 }, body: { querySelectorAll: () => [card, hidden] } },
    requestAnimationFrame: (fn: () => void) => fn(),
    getComputedStyle: (element: typeof card) => {
      const revealed = element.reveals && scrollY >= 900;
      return {
        display: 'block', position: 'relative', transform: 'none',
        visibility: 'visible', opacity: revealed ? '1' : '0', transitionProperty: 'opacity', transitionDuration: '0.3s',
      };
    },
  };
  const globals = globalThis as Record<string, unknown>;
  const previous = Object.fromEntries(Object.keys(mockGlobals).map((key) => [key, globals[key]]));
  Object.assign(globals, mockGlobals);
  try {
    await prepareScrollReveals();
    assert.equal(scrollY, 0, 'Capture returns to the top after probing');
    assert.deepEqual(JSON.parse(card.attrs.get('data-readdy-appear') || 'null'), { opacity: 0, y: '0px', delay: 0 });
    assert.equal(card.style.get('opacity'), '1', 'Replayable reveal remains visible during scene capture');
    assert.equal(hidden.attrs.has('data-readdy-appear'), false, 'Permanently hidden layers are not imported as reveals');
    assert.equal(hidden.style.size, 0);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globals[key];
      else globals[key] = value;
    }
  }
}

{
  const makeStyle = () => {
    const values = new Map<string, { value: string; priority: string }>();
    return {
      getPropertyValue: (key: string) => values.get(key)?.value ?? '',
      getPropertyPriority: (key: string) => values.get(key)?.priority ?? '',
      setProperty: (key: string, value: string, priority = '') => values.set(key, { value, priority }),
    };
  };
  const makeElement = (position: string, width: number, height: number, dialog = false) => {
    const attributes = new Map<string, string>();
    return {
      position,
      style: makeStyle(),
      matches: () => dialog,
      setAttribute: (key: string, value: string) => attributes.set(key, value),
      getAttribute: (key: string) => attributes.get(key),
      getBoundingClientRect: () => ({ left: 0, top: 0, right: width, bottom: height, width, height }),
    };
  };
  const fixedHeader = makeElement('fixed', 1440, 68);
  const originalDialog = makeElement('fixed', 320, 300, true);
  const tabPanel = makeElement('static', 1440, 900);
  const quoteBackdrop = makeElement('fixed', 1440, 900);
  const quoteDialog = makeElement('absolute', 768, 202, true);
  const bodyStyle = makeStyle();
  const htmlStyle = makeStyle();
  bodyStyle.setProperty('overflow', 'auto');
  let elements = [fixedHeader, originalDialog, tabPanel];
  const globals = globalThis as Record<string, unknown>;
  const previous = { document: globals.document, window: globals.window, getComputedStyle: globals.getComputedStyle };
  try {
    globals.window = { innerHeight: 900 };
    globals.document = {
      body: { style: bodyStyle, querySelectorAll: () => elements },
      documentElement: { clientWidth: 1440, style: htmlStyle },
    };
    globals.getComputedStyle = (element: typeof quoteBackdrop) => ({
      position: element.position,
      display: element.style.getPropertyValue('display') || 'block',
      visibility: 'visible',
      opacity: '1',
    });
    await discardProbeOverlays(async () => {
      elements = [...elements, quoteBackdrop, quoteDialog];
      bodyStyle.setProperty('overflow', 'hidden');
      tabPanel.setAttribute('data-readdy-widget', 'tabs');
    });
    for (const overlay of [quoteBackdrop, quoteDialog]) {
      assert.equal(overlay.getAttribute('data-readdy-skip'), '1');
      assert.equal(overlay.style.getPropertyValue('display'), 'none');
    }
    for (const element of [fixedHeader, originalDialog, tabPanel]) {
      assert.equal(element.getAttribute('data-readdy-skip'), undefined);
    }
    assert.equal(tabPanel.getAttribute('data-readdy-widget'), 'tabs');
    assert.equal(bodyStyle.getPropertyValue('overflow'), 'auto');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globals[key];
      else globals[key] = value;
    }
  }
}
const iconSource = 'data:image/png;base64,YQ==';
const iconInHeader = { src: iconSource };
const iconOnPhone = { src: iconSource };
let iconUploads = 0;
await publishCapturedImages({ desktop: [{ children: [iconInHeader] }], tablet: [], phone: [iconOnPhone] }, async (name, data) => {
  assert.equal(Buffer.from(data).toString(), 'a');
  iconUploads++;
  return `https://example.com/${name}`;
});
assert.equal(iconUploads, 1);
assert.equal(iconInHeader.src, 'https://example.com/visual-0.png');
assert.equal(iconOnPhone.src, iconInHeader.src);
assert.ok(mirrorWebp, 'Browserless runs the same-origin image capture before returning scenes');
const portraitUrl = origin + '/ai/img_res/portrait.webp';
const portraitLayer = { src: portraitUrl };
const paintedPortrait = { style: { backgroundImage: portraitUrl } };
const externalPortrait = { src: 'https://cdn.example.com/ai/img_res/portrait.webp' };
const portraitScenes = await mirrorWebp([portraitLayer, paintedPortrait, externalPortrait]);
assert.match(portraitLayer.src, /^data:image\/webp;base64,/);
assert.equal(paintedPortrait.style.backgroundImage, portraitLayer.src);
assert.equal(externalPortrait.src, 'https://cdn.example.com/ai/img_res/portrait.webp');
let portraitUploads = 0;
await publishCapturedImages({ desktop: portraitScenes, tablet: [], phone: [] }, async (name, data, contentType) => {
  assert.equal(contentType, 'image/webp');
  assert.equal(Buffer.from(data).toString(), 'RIFF0000WEBPfixture');
  portraitUploads++;
  return 'https://storage.example.com/' + name;
});
assert.equal(portraitUploads, 1);
assert.equal(portraitLayer.src, 'https://storage.example.com/visual-0.webp');
assert.equal(paintedPortrait.style.backgroundImage, portraitLayer.src);
assert.deepEqual(splitCssLayers('linear-gradient(180deg, rgba(0,0,0,.4), transparent), url("https://example.com/a,b.png")'), [
  'linear-gradient(180deg, rgba(0,0,0,.4), transparent)', 'url("https://example.com/a,b.png")',
]);
assert.deepEqual(fitCapturedImage(1200, 650, 1200, 900, 'cover', '50% 0%'), { x: 0, y: 0, width: 1200, height: 900 });
assert.deepEqual(fitCapturedImage(390, 600, 1200, 650, 'cover', '100% 50%'), {
  x: 390 - 1200 * (600 / 650), y: 0, width: 1200 * (600 / 650), height: 600,
});
assert.deepEqual(fitCapturedImage(200, 400, 300, 300, 'contain', '50% calc(100% - 10px)'), { x: 0, y: 190, width: 200, height: 200 });
assert.deepEqual(fitCapturedImage(900, 180, 520, 260, '50% auto', '0px 0px'), { x: 0, y: 0, width: 450, height: 225 });
assert.deepEqual(fitCapturedImage(640, 400, 400, 250, 'auto auto', 'right 12px bottom 6px'), { x: 228, y: 144, width: 400, height: 250 });
const wholeHeadline = { text: '讓現場音樂 成為賓客記得住的部分', left: 20, top: 30, right: 162, bottom: 46 };
assert.equal(applyPaintedTextCase('Office Design & Build', 'uppercase'), 'OFFICE DESIGN & BUILD');
assert.equal(applyPaintedTextCase('event music services', 'capitalize'), 'Event Music Services');
assert.deepEqual(mergePaintedText([
  { ...wholeHeadline, text: '讓現場音樂', right: 82 },
  { ...wholeHeadline, text: '成為賓客記得住的部分', left: 85 },
]), mergePaintedText([wholeHeadline]));
assert.equal(mergePaintedText([
  { ...wholeHeadline, text: '關於我們', right: 82 },
  { ...wholeHeadline, text: '查看服務', left: 108 },
]).length, 2);
let rangeStart = 0;
let rangeEnd = 0;
const wrapText = '現場音樂婚宴演出';
const wrappingRange = {
  setStart: (_node: unknown, offset: number) => { rangeStart = offset; },
  setEnd: (_node: unknown, offset: number) => { rangeEnd = offset; },
  getClientRects: () => Array.from({ length: rangeEnd - rangeStart }, (_, index) => {
    const indexInText = rangeStart + index;
    const left = 10 + indexInText % 4 * 12;
    const top = indexInText < 4 ? 20 : 44;
    return { left, top, right: left + 12, bottom: top + 20, width: 12, height: 20 };
  }),
};
assert.deepEqual(readPaintedTextLines({ textContent: wrapText } as ChildNode, wrappingRange as unknown as Range), [
  { text: '現場音樂', left: 10, right: 58, top: 20, bottom: 40 },
  { text: '婚宴演出', left: 10, right: 58, top: 44, bottom: 64 },
]);
assert.equal(comparePageLayouts(capture.geometry, preview.geometry).meetsTarget, true);
await assert.rejects(() => captureRenderedPage(url, 1440, 'fixture-token', async () => Response.json({})), /不完整/);

// Load the production Edge functions without serving HTTP or loading remote dependencies.
const file = 'supabase/functions/framer-mcp-sync/index.ts';
const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const codeCompSource = readFileSync('supabase/functions/_shared/readdy-code-components.ts', 'utf8');
const mapper = [
  codeCompSource.replace(/\bexport\s+/g, ''),
  ...source.statements
    .filter((statement) => !ts.isImportDeclaration(statement) && !statement.getText(source).startsWith('Deno.serve('))
    .map((statement) => statement.getText(source)),
].join('\n');
const output = ts.transpileModule(mapper + '\nexport { buildRenderedOps, buildSectionOps, buildFramerProgram, buildSharedChromeSyncProgram, canUseFlowRoots, collectCodeComponents };', {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { buildRenderedOps, buildSectionOps, buildFramerProgram, buildSharedChromeSyncProgram, canUseFlowRoots, collectCodeComponents } = await import('data:text/javascript;base64,' + Buffer.from(output).toString('base64'));
const ops = buildRenderedOps({ id: 'dom-0', renderedScenes: { desktop: root, tablet: root, phone } });
{
  const vertical = { position: 'relative', mode: 'stack', direction: 'vertical', height: 'auto' } as const;
  const menu = {
    id: 'nav', type: 'section', htmlTag: 'nav',
    layout: { ...vertical, width: '1050.4px' },
    children: [{
      id: 'nav-list', type: 'stack', htmlTag: 'ul',
      layout: { ...vertical, direction: 'horizontal', width: '100%', gap: '28px' },
      children: ['主頁', '關於我們'].map((text, i) => ({
        id: 'li-' + i, type: 'stack', htmlTag: 'li',
        layout: { ...vertical, width: i === 0 ? '26.3px' : '52.6px' },
        children: [{
          id: 'link-' + i, type: 'stack', htmlTag: 'a', href: i === 0 ? '/' : '/about',
          layout: { ...vertical, width: '100%' },
          children: [{ id: 'text-' + i, type: 'text', text, layout: { position: 'relative', width: '100%', height: 'auto' } }],
        }],
      })),
    }],
  };
  const phoneMenu = {
    ...menu,
    children: [{ ...menu.children[0], layout: { ...vertical, width: '100%' as const } }],
  };
  const navOps = buildRenderedOps({
    id: 'test-navbar', renderedScenes: {
      desktop: { id: 'header', type: 'section', htmlTag: 'header', layout: vertical, children: [menu] },
      phone: { id: 'header', type: 'section', htmlTag: 'header', layout: vertical, children: [phoneMenu] },
    },
  });
  const about = navOps.find((op: { attrs: Record<string, unknown> }) => op.attrs.text === '關於我們');
  assert.equal(about?.attrs.width, 'auto');
  assert.equal(about?.responsive?.phone?.width, '100%');
  let current = about;
  for (let layer = 0; layer < 4; layer++) {
    current = navOps.find((op: { id: string }) => op.id === current?.parent);
    assert.equal(current?.attrs.width, 'auto', 'desktop menu wrapper fits its content');
  }
  assert.equal(navOps.find((op: { attrs: Record<string, unknown> }) => op.attrs.link === '/about')?.attrs.width, 'auto');
}
assert.equal(ops[0].attrs.elementId, 'readdy-dom-0');
assert.equal(ops[0].responsive.phone.height, '600px');
assert.equal(ops[1].attrs.text, title);
assert.equal(ops[1].responsive.phone.width, '350px');
const styledText = buildRenderedOps({
  id: 'dom-type',
  renderedScenes: {
    desktop: {
      id: 'dom-type', type: 'section',
      layout: { width: '100%', height: '80px' },
      children: [{
        id: 't', type: 'text', text: '標題',
        style: {
          color: 'rgb(16, 27, 45)',
          fontSize: '32px',
          fontWeight: 700,
          lineHeight: '40px',
          letterSpacing: '0.5px',
          textAlign: 'justify',
          fontFamily: 'Inter, "Noto Sans TC", sans-serif',
        },
        layout: { position: 'absolute', left: '0px', top: '0px', width: '200px', height: 'auto' },
      }],
    },
    phone: {
      id: 'dom-type', type: 'section',
      layout: { width: '100%', height: '80px' },
      children: [{
        id: 't', type: 'text', text: '標題',
        style: { fontSize: '20px', lineHeight: '28px', fontFamily: '"Noto Sans TC", sans-serif' },
        layout: { position: 'absolute', left: '0px', top: '0px', width: '180px', height: 'auto' },
      }],
    },
  },
});
const styledOp = styledText.find((op: { op?: string }) => op.op === 'text');
assert.equal(styledOp.attrs.fontSize, '32px');
assert.equal(styledOp.attrs.lineHeight, '40px');
assert.equal(styledOp.attrs.letterSpacing, '0.5px');
assert.equal(styledOp.attrs.textAlignment, 'justify');
assert.equal(styledOp.attrs.textColor, 'rgb(16, 27, 45)');
assert.equal(styledOp.attrs.fontName, undefined);
assert.deepEqual(styledOp.fontNames, ['Inter', 'Noto Sans TC']);
assert.equal(styledOp.responsive.phone.fontSize, '20px');
assert.equal(styledOp.responsive.phone.lineHeight, '28px');
assert.deepEqual(styledOp.responsiveFonts.phone, ['Noto Sans TC']);
assert.equal(ops[2].replicaImages.phone, origin + '/phone.jpg');
assert.equal(ops[3].attrs.visible, false);
assert.equal(ops[3].responsive.phone.visible, true);
const absolute = buildRenderedOps({
  id: 'dom-1',
  renderedScenes: { desktop: { ...root, layout: { width: '1112px', left: '164px', top: '103px', height: '720px' } } },
}, true);
assert.equal(absolute[0].attrs.position, 'absolute');
assert.equal(absolute[0].attrs.left, '164px');
assert.equal(absolute[0].attrs.top, '103px');
const centered = buildRenderedOps({
  id: 'dom-hero',
  renderedScenes: {
    desktop: {
      id: 'dom-hero', type: 'section', htmlTag: 'section',
      layout: { width: '100%', height: '720px', left: '0px', top: '0px' },
      style: { background: '#111111' },
      children: [
        { id: 'bg', type: 'image', src: origin + '/hero.jpg', layout: { position: 'absolute', left: '0px', top: '0px', width: '100%', height: '720px' } },
        {
          id: 'bar', type: 'stack', htmlTag: 'nav',
          layout: { position: 'absolute', left: '0px', top: '0px', width: '100%', height: '64px' },
          style: { background: '#000000' },
          children: [{
            id: 'lnk', type: 'stack', htmlTag: 'a', href: '/office-design/',
            layout: { position: 'absolute', left: '120px', top: '20px', width: '80px', height: '24px' },
            children: [{ id: 't1', type: 'text', text: '辦公室設計', layout: { position: 'absolute', left: '0px', top: '0px', width: '80px', height: 'auto' } }],
          }],
        },
      ],
    },
    phone: {
      id: 'dom-hero', type: 'section', htmlTag: 'section',
      layout: { width: '100%', height: '600px', left: '0px', top: '0px' },
      style: { background: '#111111' },
      children: [
        { id: 'bg', type: 'image', src: origin + '/hero.jpg', layout: { position: 'absolute', left: '0px', top: '0px', width: '100%', height: '600px' } },
      ],
    },
  },
}, true, { desktop: '1600px', tablet: '834px', phone: '390px' });
assert.equal(centered[0].attrs.stackAlignment, 'center');
assert.equal(centered[1].parent, centered[0].id);
assert.equal(centered[1].attrs.width, '100%');
const backdropOp = centered.find((op: { attrs: { name?: string } }) => String(op.attrs.name || '').includes('Backdrop'));
assert.ok(backdropOp, 'Full-width colored bar emits a 100% backdrop');
assert.equal(backdropOp.parent, centered[0].id);
assert.equal(backdropOp.attrs.width, '100%');
assert.equal(backdropOp.attrs.fill, '#000000');
const stageOp = centered.find((op: { attrs: { name?: string } }) => op.attrs.name === 'Content Stage');
assert.ok(stageOp, 'Full-width section creates a centered Content Stage');
assert.equal(stageOp.parent, centered[0].id);
assert.equal(stageOp.attrs.width, '1600px');
assert.equal(stageOp.attrs.maxWidth, undefined);
assert.equal(stageOp.responsive.phone.width, '390px');
assert.equal(stageOp.responsive.phone.maxWidth, undefined);
const linkOp = centered.find((op: { attrs: { link?: string } }) => Boolean(op.attrs.link));
assert.ok(linkOp, 'Rendered anchor keeps its link');
assert.equal(linkOp.attrs.link, '/office-design');
assert.equal(linkOp.attrs.htmlTag, 'a');
assert.equal(linkOp.attrs.width, '80px');
assert.equal(linkOp.attrs.left, '120px');
for (const op of centered) {
  for (const left of [op.attrs?.left, op.responsive?.tablet?.left, op.responsive?.phone?.left]) {
    assert.ok(typeof left !== 'string' || !left.endsWith('%'), `Framer left pin must not use %: ${String(left)}`);
  }
}
const breakpointReset = buildRenderedOps({
  id: 'dom-reset',
  renderedScenes: {
    desktop: { ...root, style: { background: '#fff', radius: '24px', opacity: 0.5 }, layout: { clip: true, zIndex: 3 } },
    phone: root,
  },
});
assert.equal(breakpointReset[0].responsive.phone.fill, 'rgba(0, 0, 0, 0)');
assert.equal(breakpointReset[0].responsive.phone.radius, '0px');
assert.equal(breakpointReset[0].responsive.phone.overflow, 'visible');
assert.equal(breakpointReset[0].responsive.phone.zIndex, 0);
assert.equal(breakpointReset[0].responsive.phone.opacity, 1);

const legacy = { id: 'legacy', elementId: 'readdy-sec-1' };
const authored = { id: 'authored', elementId: 'custom-footer' };
const desktop = { id: 'desktop', name: 'Desktop', type: 'FrameNode', layout: 'stack', width: '1440px', children: [authored, legacy] };
const tablet = { id: 'tablet', name: 'Tablet', type: 'FrameNode', width: '834px' };
const mobile = { id: 'phone', name: 'Phone', type: 'FrameNode', width: '390px' };
const page = { id: 'page', path, type: 'WebPageNode', children: [desktop, tablet, mobile] };
const nodes = new Map<string, unknown>([['page', page], ['desktop', desktop]]);
const patches = new Map<string, unknown>();
const tree = {
  get: (id: string) => nodes.get(id),
  getNodesOfTypes: () => [page],
  insert: (type: string, id: string, attrs: { parent?: string; elementId?: string }) => {
    const node = { id, type, ...attrs };
    nodes.set(id, node);
    if (attrs.parent === 'desktop') desktop.children.push({ id, elementId: attrs.elementId || '' });
    return node;
  },
  remove: (id: string) => { desktop.children = desktop.children.filter((child) => child.id !== id); },
  setParent: (id: string, _parent: string, index: number) => {
    const child = desktop.children.find((item) => item.id === id)!;
    desktop.children = desktop.children.filter((item) => item !== child);
    desktop.children.splice(index, 0, child);
  },
  patch: (id: string, attrs: object) => { patches.set(id, attrs); },
  assetReference: async (url: string) => ({ url }),
};
const program = buildFramerProgram({
  stamp: 'fixture', pagePath: path, pageTitle: 'Design Center',
  pageNodeId: 'page', desktopWidth: '1440px', rendered: true, ops, marker: 'readdy-dom-0',
  expectedMarkers: ['readdy-dom-0'],
});
const run = new Function('api', `return (async () => { ${program} })();`);
assert.deepEqual((await run({ tree })).warnings, []);
assert.deepEqual(desktop.children.map((child) => child.elementId), ['custom-footer', 'readdy-dom-0']);
assert.deepEqual([...patches.entries()].find(([id]) => id.startsWith('phone') && id.endsWith(ops[2].id))?.[1], {
  ...ops[2].responsive.phone, fill: { url: origin + '/phone.jpg' },
});
const previouslyWritten = desktop.children.slice();
await assert.rejects(() => run({ tree: {
  ...tree,
  assetReference: async () => { throw new Error('fixture asset unavailable'); },
} }), /圖片未能載入：readdy-dom-0 · .* \(officedesign\.hk\)/);
assert.deepEqual(desktop.children, previouslyWritten);
await assert.rejects(() => run({ tree: {
  ...tree,
  get: (id: string) => {
    if (id.endsWith(ops[1].id)) return { id, text: 'incorrect text' };
    return tree.get(id);
  },
} }), /讀回不一致/);
assert.deepEqual(desktop.children, previouslyWritten);
// Framer RichTextNode normalizes straight quotes/apostrophes to typographic quotes on readback
const smartQuoteOps = buildRenderedOps({
  id: 'dom-quote',
  renderedScenes: {
    desktop: {
      id: 'dom-quote', type: 'section', htmlTag: 'section', layout: { height: '100px' },
      children: [{ id: 'q1', type: 'text', text: "Manager's Office", layout: { width: '180px' } }],
    },
  },
});
const smartQuoteProgram = buildFramerProgram({
  stamp: 'quote', pagePath: path, pageTitle: 'Design Center',
  pageNodeId: 'page', desktopWidth: '1440px', rendered: true, ops: smartQuoteOps, marker: 'readdy-dom-quote',
});
const smartQuoteResult = await new Function('api', `return (async () => { ${smartQuoteProgram} })();`)({
  tree: {
    ...tree,
    get: (id: string) => (id.endsWith(smartQuoteOps[1].id) ? { id, text: 'Manager\u2019s Office' } : tree.get(id)),
  },
});
assert.ok(smartQuoteResult.sectionId, 'Smart apostrophe normalization on readback should pass');
desktop.children = desktop.children.filter((child) => child.elementId !== 'readdy-dom-quote');
const missingProgram = buildFramerProgram({
  stamp: 'missing', pagePath: path, pageTitle: 'Design Center',
  pageNodeId: 'page', desktopWidth: '1440px', rendered: true, ops: [],
  expectedMarkers: ['readdy-dom-0', 'readdy-dom-99'],
});
assert.deepEqual((await new Function('api', `return (async () => { ${missingProgram} })();`)({ tree })).missingMarkers, ['readdy-dom-99']);
assert.deepEqual(desktop.children, previouslyWritten);
Object.assign(desktop, { width: '1200px' });
Object.assign(tablet, { width: '810px' });
const misaligned = await run({ tree });
assert.deepEqual(patches.get('desktop'), { width: '1440px' });
assert.deepEqual(patches.get('tablet'), { width: '834px', left: '1520px' });
assert.match(misaligned.warnings.join('\n'), /834px/);
Object.assign(desktop, { width: '1440px' });
Object.assign(tablet, { width: '834px', left: '1520px' });
Object.assign(mobile, { width: '390px', left: '2434px' });
const imported = desktop.children.filter((child) => child.elementId === 'readdy-dom-0');
assert.equal(imported.length, 1);
assert.notEqual(imported[0].id, previouslyWritten.find((child) => child.elementId === 'readdy-dom-0')?.id);

const mounted = { id: 'captured-page', elementId: 'readdy-rendered-content', children: [] as { id: string; elementId: string }[] };
desktop.children.push(mounted);
nodes.set(mounted.id, mounted);
const mountTree = {
  ...tree,
  insert: (type: string, id: string, attrs: { parent: string; elementId?: string }) => {
    const inserted = tree.insert(type, id, attrs);
    if (attrs.parent === mounted.id) mounted.children.push({ id, elementId: attrs.elementId || '' });
    return inserted;
  },
  setParent: () => {},
};
const mountProgram = buildFramerProgram({
  stamp: 'geometry', pagePath: path, pageTitle: 'Design Center',
  pageNodeId: 'page', desktopWidth: '1440px', rendered: true, ops: absolute,
  pageGeometry: {
    desktop: { height: 1110, background: '#eeeeee' },
    tablet: { height: 1300 },
    phone: { height: 1680 },
  },
  expectedMarkers: ['readdy-dom-1'],
});
await new Function('api', `return (async () => { ${mountProgram} })();`)({ tree: mountTree });
assert.deepEqual(patches.get(mounted.id), { height: '1110px', fill: '#eeeeee' });
assert.deepEqual(patches.get('phone' + mounted.id), { height: '1680px' });
assert.deepEqual(mounted.children.map((child) => child.elementId), ['readdy-dom-1']);
assert.deepEqual(desktop.children.map((child) => child.elementId), ['custom-footer', mounted.elementId]);

const atDevices = (regions: PageLayout['regions']): typeof capture.geometry => Object.fromEntries(
  CAPTURE_DEVICES.map((device) => [device, { version: LAYOUT_MEASUREMENT_VERSION, width: devices[device], height: 800, regions }]),
) as typeof capture.geometry;
const region = (key: string, y: number) => ({ key, x: 25, y, width: 200, height: 45 });
for (const heading of ['OFFICE DESIGN & BUILD', '讓現場音樂，成為賓客記得住的部分']) {
  const regions = [region('text:' + heading, 85), region('image', 190), region('image', 310), region('text:查看服務', 470)];
  const source = atDevices(regions);
  const target = atDevices(regions.map((item) => ({ ...item, x: item.x + 2 })));
  assert.equal(comparePageLayouts(source, target).meetsTarget, true);
  target.phone.regions = target.phone.regions.filter((_, index) => index !== 0);
  const missingTitle = comparePageLayouts(source, target);
  assert.equal(missingTitle.devices.desktop.percent, 100);
  assert.equal(missingTitle.devices.phone.missing, 1);
  assert.equal(missingTitle.meetsTarget, false);
  target.phone.regions = regions.map((item, index) => index === 1 ? region('image', 310) : item);
  assert.equal(comparePageLayouts(source, target).meetsTarget, false);
}

// Verify captureVisiblePage unwraps full-page flex/bg/relative shells and <main> into distinct sections,
// while preserving Hero relative+absolute containers and padded content divs as single blocks.
{
  type MockStyle = Record<string, string>;
  interface MockEl {
    tagName: string;
    styleMap: MockStyle;
    rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
    children: MockEl[];
    childNodes: Array<MockEl | { nodeType: number; textContent: string }>;
    matches: (sel: string) => boolean;
    closest: (sel: string) => MockEl | null;
    querySelector: (sel: string) => MockEl | null;
    querySelectorAll: () => MockEl[];
    getAttribute: (attr: string) => string | null;
    getBoundingClientRect: () => MockEl['rect'];
  }
  const makeEl = (
    tag: string,
    styleOverrides: MockStyle,
    children: MockEl[] = [],
    text?: string,
    attrs: Record<string, string> = {},
    width = 1440,
    height = 200,
  ): MockEl => {
    const childNodes: MockEl['childNodes'] = [
      ...children,
      ...(text ? [{ nodeType: 3, textContent: text }] : []),
    ];
    return {
      tagName: tag.toUpperCase(),
      styleMap: {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        position: 'static',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        backgroundImage: 'none',
        borderRadius: '0px',
        borderWidth: '0px',
        borderTopWidth: '0px',
        padding: '0px',
        margin: '0px',
        maxWidth: 'none',
        overflow: 'visible',
        color: 'rgb(24, 24, 24)',
        fontFamily: 'Inter',
        fontSize: '16px',
        fontWeight: '400',
        lineHeight: '24px',
        letterSpacing: '0px',
        textAlign: 'left',
        textTransform: 'none',
        ...styleOverrides,
      },
      rect: { left: 0, top: 0, right: width, bottom: height, width, height },
      children,
      childNodes,
      matches: (sel: string) => sel.split(',').map((s) => s.trim().toLowerCase()).includes(tag.toLowerCase()),
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      getAttribute: (attr: string) => attrs[attr] ?? null,
      getBoundingClientRect() { return this.rect; },
    };
  };

  const navEl = makeEl('header', { position: 'fixed', zIndex: '50', backgroundColor: 'rgba(0, 0, 0, 0)' }, [
    makeEl('span', {}, [], 'BW Event Music'),
  ], undefined, {}, 1440, 80);
  const heroAbsBg = makeEl('div', { position: 'absolute', backgroundColor: 'rgb(10, 10, 10)' }, [], undefined, {}, 1440, 720);
  const heroContent = makeEl('div', { position: 'relative', padding: '80px 32px' }, [
    makeEl('h1', { fontWeight: '700', fontSize: '48px' }, [], '讓現場音樂，成為賓客記得住的部分'),
  ], undefined, {}, 1440, 400);
  // Hero built with <div class="relative"> + absolute background child must NOT be unwrapped into 2 blocks
  const heroDivSection = makeEl('div', { position: 'relative', overflow: 'hidden' }, [heroAbsBg, heroContent], undefined, {}, 1440, 720);
  const servicesSection = makeEl('section', { padding: '96px 24px', backgroundColor: 'rgb(250, 248, 245)' }, [
    makeEl('h2', { fontWeight: '700', fontSize: '36px' }, [], '我們可以為您統籌甚麼？'),
  ], undefined, {}, 1440, 600);
  const paddedBodyDiv = makeEl('div', { padding: '64px 24px' }, [
    makeEl('h2', { fontWeight: '700', fontSize: '32px' }, [], '活動流程'),
  ], undefined, {}, 1440, 480);
  const mainEl = makeEl('main', { display: 'block' }, [heroDivSection, servicesSection, paddedBodyDiv], undefined, {}, 1440, 1800);
  const footerEl = makeEl('footer', { padding: '48px 24px', backgroundColor: 'rgb(243, 238, 228)' }, [
    makeEl('h3', { fontWeight: '600' }, [], '聯絡我們'),
  ], undefined, {}, 1440, 360);
  const floatingQuote = makeEl('a', { position: 'fixed', backgroundColor: 'rgb(240, 140, 40)' }, [], '快速報價', {}, 160, 48);
  floatingQuote.rect = { left: 1240, top: 720, right: 1400, bottom: 768, width: 160, height: 48 };
  const floatingWhatsapp = makeEl('a', { position: 'fixed', backgroundColor: 'rgb(59, 108, 168)' }, [], 'WhatsApp 聯絡我們', {}, 200, 48);
  floatingWhatsapp.rect = { left: 1200, top: 780, right: 1400, bottom: 828, width: 200, height: 48 };
  const pageShell = makeEl(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      position: 'relative',
      overflow: 'hidden auto',
      backgroundColor: 'rgb(250, 248, 245)',
    },
    [navEl, mainEl, footerEl, floatingQuote, floatingWhatsapp],
    undefined,
    {},
    1440,
    2240,
  );
  const appRoot = makeEl('div', {}, [pageShell], undefined, { id: 'root' }, 1440, 2240);

  const prevGlobals = {
    document: (globalThis as Record<string, unknown>).document,
    getComputedStyle: (globalThis as Record<string, unknown>).getComputedStyle,
    Node: (globalThis as Record<string, unknown>).Node,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLImageElement: (globalThis as Record<string, unknown>).HTMLImageElement,
  };
  class DummyElement {}
  class DummyHTMLImageElement extends DummyElement {}
  const attachProto = (el: MockEl) => {
    Object.setPrototypeOf(el, DummyElement.prototype);
    el.children.forEach(attachProto);
  };
  attachProto(appRoot);

  try {
    (globalThis as Record<string, unknown>).Element = DummyElement;
    (globalThis as Record<string, unknown>).HTMLImageElement = DummyHTMLImageElement;
    (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
    (globalThis as Record<string, unknown>).getComputedStyle = (el: MockEl) => ({
      ...el.styleMap,
      getPropertyValue: (k: string) => el.styleMap[k] || '',
    });
    (globalThis as Record<string, unknown>).document = {
      documentElement: { clientWidth: 1440, scrollHeight: 2240 },
      body: appRoot,
      querySelector: (sel: string) => (sel.includes('#root') ? appRoot : null),
      createElement: () => ({ width: 1, height: 1, getContext: () => null }),
      createRange: () => ({
        setStart: () => {},
        setEnd: () => {},
        getClientRects: () => [{ left: 0, top: 0, right: 120, bottom: 24, width: 120, height: 24 }],
      }),
    };

    const desktopCaptured = await captureVisiblePage(null);
    assert.deepEqual(desktopCaptured.unwrapped, ['dom-0', 'dom-0-1']);
    assert.deepEqual(
      (desktopCaptured.scenes as Array<{ id: string; htmlTag: string }>).map((s) => `${s.id}:${s.htmlTag}`),
      ['dom-0-0:header', 'dom-0-1-0:div', 'dom-0-1-1:section', 'dom-0-1-2:div', 'dom-0-2:footer'],
    );
    const phoneCaptured = await captureVisiblePage(desktopCaptured.unwrapped);
    assert.deepEqual(
      (phoneCaptured.scenes as Array<{ id: string }>).map((s) => s.id),
      (desktopCaptured.scenes as Array<{ id: string }>).map((s) => s.id),
    );
  } finally {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
      else (globalThis as Record<string, unknown>)[k] = v;
    }
  }
}

// A wrapped paragraph keeps one text node when its parent is not a flow container.
{
  const paragraph = '效果圖先模擬從走廊望入會議室的視線，決定玻璃高度與磨砂腰線；完工後私隱度與通透感同時保留。';
  const textNode = { nodeType: 3, textContent: paragraph };
  const paragraphEl = {
    tagName: 'P',
    styleMap: {
      display: 'block', visibility: 'visible', opacity: '1', position: 'static',
      backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', borderRadius: '0px',
      borderWidth: '0px', padding: '0px', margin: '0px', maxWidth: 'none', overflow: 'visible',
      color: 'rgb(24, 24, 24)', fontFamily: 'Noto Sans TC', fontSize: '16px', fontWeight: '400',
      lineHeight: '24px', letterSpacing: '0px', textAlign: 'left', textTransform: 'none',
    },
    rect: { left: 25, top: 158, right: 408, bottom: 226, width: 383, height: 68 },
    children: [] as unknown[],
    childNodes: [textNode],
    matches: (sel: string) => sel.split(',').map((part) => part.trim().toLowerCase()).includes('p'),
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getAttribute: () => null,
    getBoundingClientRect() { return this.rect; },
  };
  const appRoot = {
    tagName: 'DIV',
    styleMap: paragraphEl.styleMap,
    rect: { left: 0, top: 0, right: 1440, bottom: 400, width: 1440, height: 400 },
    children: [paragraphEl],
    childNodes: [paragraphEl],
    matches: () => false,
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getAttribute: (attr: string) => attr === 'id' ? 'root' : null,
    getBoundingClientRect() { return this.rect; },
  };
  class ParagraphElement {}
  Object.setPrototypeOf(paragraphEl, ParagraphElement.prototype);
  Object.setPrototypeOf(appRoot, ParagraphElement.prototype);
  const previous = {
    document: (globalThis as Record<string, unknown>).document,
    getComputedStyle: (globalThis as Record<string, unknown>).getComputedStyle,
    Node: (globalThis as Record<string, unknown>).Node,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLImageElement: (globalThis as Record<string, unknown>).HTMLImageElement,
  };
  try {
    (globalThis as Record<string, unknown>).Element = ParagraphElement;
    (globalThis as Record<string, unknown>).HTMLImageElement = class extends ParagraphElement {};
    (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
    (globalThis as Record<string, unknown>).getComputedStyle = (el: typeof paragraphEl) => el.styleMap;
    (globalThis as Record<string, unknown>).document = {
      documentElement: { clientWidth: 1440, scrollHeight: 400 },
      body: appRoot,
      querySelector: () => appRoot,
      createElement: () => ({ width: 1, height: 1, getContext: () => null }),
      createRange: () => ({
        setStart: () => {},
        setEnd: () => {},
        getClientRects: () => [
          { left: 25, top: 158, right: 405, bottom: 182, width: 380, height: 24 },
          { left: 25, top: 182, right: 405, bottom: 206, width: 380, height: 24 },
        ],
      }),
    };
    const captured = await captureVisiblePage(null);
    const scene = (captured.scenes as Array<{ children?: Array<{ type?: string; text?: string }> }>)[0];
    const texts = (scene.children || []).filter((child) => child.type === 'text');
    assert.equal(texts.length, 1);
    assert.equal(texts[0].text, paragraph);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
      else (globalThis as Record<string, unknown>)[key] = value;
    }
  }
}

// Adjacent text of one font size stays one block. A different size stays separate.
{
  class SameSizeElement {}
  const make = (
    tag: string,
    text: string,
    rect: { left: number; top: number; width: number; height: number },
    fontSize: string,
  ) => {
    const el = {
      tagName: tag.toUpperCase(),
      styleMap: {
        display: 'inline', visibility: 'visible', opacity: '1', position: 'static',
        backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', borderRadius: '0px',
        borderWidth: '0px', padding: '0px', margin: '0px', maxWidth: 'none', overflow: 'visible',
        color: 'rgb(24, 24, 24)', fontFamily: 'Noto Sans TC', fontSize, fontWeight: '400',
        lineHeight: '24px', letterSpacing: '0px', textAlign: 'left', textTransform: 'none',
      },
      rect: { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height },
      children: [] as unknown[],
      childNodes: text ? [{ nodeType: 3, textContent: text }] : [],
      textContent: text,
      matches: (sel: string) => sel.split(',').some((part) => part.trim().toLowerCase() === tag.toLowerCase()),
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      getAttribute: () => null,
      getBoundingClientRect() { return this.rect; },
    };
    Object.setPrototypeOf(el, SameSizeElement.prototype);
    return el;
  };
  const room = make('span', '玻璃會議室', { left: 25, top: 80, width: 72, height: 20 }, '16px');
  const place = make('span', '尖沙咀', { left: 105, top: 80, width: 80, height: 20 }, '16px');
  const title = make('h3', '玻璃分區與會議室視線', { left: 25, top: 112, width: 220, height: 28 }, '20px');
  const card = make('div', '', { left: 20, top: 40, width: 400, height: 160 }, '16px');
  card.children = [room, place, title];
  card.childNodes = [room, place, title];
  card.styleMap.display = 'block';
  const appRoot = make('div', '', { left: 0, top: 0, width: 1440, height: 400 }, '16px');
  appRoot.children = [card];
  appRoot.childNodes = [card];
  appRoot.getAttribute = (attr: string) => attr === 'id' ? 'root' : null;
  const previous = {
    document: (globalThis as Record<string, unknown>).document,
    getComputedStyle: (globalThis as Record<string, unknown>).getComputedStyle,
    Node: (globalThis as Record<string, unknown>).Node,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLImageElement: (globalThis as Record<string, unknown>).HTMLImageElement,
  };
  try {
    (globalThis as Record<string, unknown>).Element = SameSizeElement;
    (globalThis as Record<string, unknown>).HTMLImageElement = class extends SameSizeElement {};
    (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
    (globalThis as Record<string, unknown>).getComputedStyle = (el: { styleMap: Record<string, string> }) => el.styleMap;
    (globalThis as Record<string, unknown>).document = {
      documentElement: { clientWidth: 1440, scrollHeight: 400 },
      body: appRoot,
      querySelector: () => appRoot,
      createElement: () => ({ width: 1, height: 1, getContext: () => null }),
      createRange: () => ({ setStart: () => {}, setEnd: () => {}, getClientRects: () => [] }),
    };
    const captured = await captureVisiblePage(null);
    const scene = (captured.scenes as Array<{ children?: Array<{ type?: string; text?: string; style?: { fontSize?: string } }> }>)[0];
    const texts = (scene.children || []).filter((child) => child.type === 'text');
    assert.equal(texts.length, 2);
    assert.equal(texts[0].text, '玻璃會議室 尖沙咀');
    assert.equal(texts[0].style?.fontSize, '16px');
    assert.equal(texts[1].text, '玻璃分區與會議室視線');
    assert.equal(texts[1].style?.fontSize, '20px');
    const sceneLayout = (scene as { layout?: { mode?: string } }).layout;
    if (sceneLayout?.mode !== 'stack') {
      assert.equal(texts[0].layout?.position, 'absolute');
      assert.equal(texts[1].layout?.position, 'absolute');
      assert.notEqual(texts[0].layout?.top, texts[1].layout?.top);
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
      else (globalThis as Record<string, unknown>)[key] = value;
    }
  }
}

// Verify fixed header mounts directly on Breakpoint (not inside overflow:clip Readdy Content),
// internal page links resolve to existing WebPageNode without invalid htmlTag="a", and appear/shadow propagate.
{
  const fixedNavOps = buildRenderedOps({
    id: 'dom-nav',
    renderedScenes: {
      desktop: {
        id: 'dom-nav', type: 'section', htmlTag: 'header',
        layout: { position: 'fixed', width: '100%', height: '80px', left: '0px', top: '0px', zIndex: 50 },
        style: { shadow: '0px 4px 12px rgba(0, 0, 0, 0.12)' },
        appear: { opacity: 0, y: '18px', delay: 0.15 },
        children: [{
          id: 'nav-lnk', type: 'stack', name: 'a', htmlTag: 'a', href: '/Services/',
          layout: { position: 'absolute', left: '200px', top: '24px', width: '80px', height: '24px' },
          children: [{ id: 'nav-t1', type: 'text', text: '服務一覽', layout: { position: 'absolute', left: '0px', top: '0px', width: '80px', height: 'auto' } }],
        }],
      },
    },
  }, true, { desktop: '1536px', tablet: '834px', phone: '390px' });
  assert.equal(fixedNavOps[0].attrs.position, 'fixed');
  assert.equal(fixedNavOps[0].attrs.zIndex, 50);
  assert.equal(fixedNavOps[0].attrs.shadow, '0px 4px 12px rgba(0, 0, 0, 0.12)');
  assert.deepEqual(fixedNavOps[0].appear, { opacity: 0, y: '18px', delay: 0.15 });

  const bpDesktop = { id: 'bp-d', name: 'Desktop', type: 'FrameNode', layout: 'stack', width: '1536px', children: [] as Array<{ id: string; elementId: string }> };
  const bpTablet = { id: 'bp-t', name: 'Tablet', type: 'FrameNode', width: '834px', left: '1616px' };
  const bpPhone = { id: 'bp-p', name: 'Phone', type: 'FrameNode', width: '390px', left: '2530px' };
  const homePage = { id: 'pg-home', path: '/', type: 'WebPageNode', children: [bpDesktop, bpTablet, bpPhone] };
  const servicesPage = { id: 'pg-services', path: '/services', type: 'WebPageNode', children: [] };
  const localNodes = new Map<string, Record<string, unknown>>([['pg-home', homePage], ['bp-d', bpDesktop]]);
  bpDesktop.children.push({ id: 'placeholder-title', elementId: '' }, { id: 'other-title', elementId: '' });
  localNodes.set('placeholder-title', { id: 'placeholder-title', type: 'RichTextNode', text: '學校培訓' });
  localNodes.set('other-title', { id: 'other-title', type: 'RichTextNode', text: '保留文字' });
  let linkFrameId = '';
  const patchedLinks: Array<{ id: string; attrs: Record<string, unknown> }> = [];
  const localTree = {
    get: (id: string) => localNodes.get(id),
    getNodesOfTypes: (type: string) => (type === 'WebPageNode' ? [homePage, servicesPage] : []),
    insert: (type: string, id: string, attrs: Record<string, unknown>) => {
      const node: Record<string, unknown> = { id, type, ...attrs, children: [] };
      assert.equal(attrs.link, undefined, 'Framer ignores string link attributes');
      if (attrs.name === 'a') {
        linkFrameId = id;
        assert.equal(attrs.htmlTag, undefined, 'Framer supplies the anchor tag for linked frames');
      }
      localNodes.set(id, node);
      const pNode = localNodes.get(String(attrs.parent || '')) as { children?: Array<{ id: string; elementId: string }> } | undefined;
      if (pNode && Array.isArray(pNode.children)) pNode.children.push({ id, elementId: String(attrs.elementId || '') });
      return node;
    },
    remove: (id: string) => {
      for (const n of localNodes.values()) {
        if (Array.isArray(n.children)) n.children = (n.children as Array<{ id: string }>).filter((c) => c.id !== id);
      }
      localNodes.delete(id);
    },
    setParent: () => {},
    patch: (id: string, attrs: Record<string, unknown>) => {
      patchedLinks.push({ id, attrs });
      const n = localNodes.get(id);
      if (n) {
        Object.assign(n, attrs);
        if ('link.href' in attrs) n.link = { href: attrs['link.href'] };
      }
    },
    assetReference: async (u: string) => ({ url: u }),
  };
  const fixedProgram = buildFramerProgram({
    stamp: 'fixednav', pagePath: '/', pageTitle: 'Home', pageNodeId: 'pg-home',
    desktopWidth: '1536px', rendered: true,
    pageGeometry: { desktop: { height: 2400 }, tablet: { height: 2600 }, phone: { height: 3000 } },
    sections: [{ marker: 'readdy-dom-nav', ops: fixedNavOps }],
    expectedMarkers: ['readdy-dom-nav'],
    redundantPageTitle: '學校培訓',
  });
  const fixedRes = await new Function('api', `return (async () => { ${fixedProgram} })();`)({ tree: localTree });
  assert.deepEqual(fixedRes.missingMarkers, []);
  assert.equal(localNodes.has('placeholder-title'), false);
  assert.equal(localNodes.has('other-title'), true);
  assert.ok(bpDesktop.children.some((c) => c.elementId === 'readdy-dom-nav'), 'Fixed header must mount directly on Breakpoint');
  assert.ok(linkFrameId);
  assert.deepEqual(localNodes.get(linkFrameId)?.link, { href: '/services' }, 'Framer exposes native links through link.href');
  assert.ok(patchedLinks.some((p) => p.attrs['appearEffect.enter.opacity'] === 0), 'Appear effect should be patched on rendered node');
}

// Verify Browserless transient retry & clean error diagnostics
assert.equal(
  formatBrowserlessError(JSON.stringify({
    error: 'Source page unavailable (desktop: HTTP 503)\ndefault (http://0.0.0.0:3000/function/browserless-function-abc.js:638:46) (requestId: req-1)',
  })),
  'Source page unavailable (desktop: HTTP 503)',
);
assert.equal(
  formatBrowserlessError('Source page unavailable (tablet: net::ERR_RESET) (requestId: req-2)'),
  'Source page unavailable (tablet: net::ERR_RESET)',
);

{
  let capturedCode = '';
  let capturedCtx: unknown = null;
  await captureRenderedPage(url, 1440, 'fixture-token', async (_input, init) => {
    const parsed = JSON.parse(String(init?.body));
    capturedCode = parsed.code;
    capturedCtx = parsed.context;
    return Response.json({
      url: url.href,
      images: { desktop: 'YQ==', tablet: 'YQ==', phone: 'YQ==' },
      scenes: { desktop: [root], tablet: [root], phone: [phone] },
      geometry: atDevices([region('text:' + title, 85)]),
      limitations: [],
    });
  });
  const program = (await import('data:text/javascript;base64,' + Buffer.from(capturedCode).toString('base64'))).default;
  let desktopGotoCalls = 0;
  const retryRes = await program({
    context: capturedCtx,
    page: {
      setRequestInterception: async () => {},
      on: () => {},
      setViewport: async () => {},
      goto: async () => {
        desktopGotoCalls += 1;
        if (desktopGotoCalls === 1) return { ok: () => false, status: () => 503 };
        return { ok: () => true, status: () => 200 };
      },
      url: () => url.href,
      evaluate: async (fn: () => unknown) => {
        if (fn.name === 'captureVisiblePage') return { scenes: [root], limitations: [] };
        if (fn.name === 'measurePageLayout') return { version: LAYOUT_MEASUREMENT_VERSION, width: 1440, height: 800, regions: [{ key: 'text:' + title, x: 30, y: 40, width: 200, height: 35 }] };
        if (fn.toString().includes('scrollHeight')) return 800;
      },
      screenshot: async () => 'YQ==',
    },
  });
  assert.equal(desktopGotoCalls, 4, 'Retries transient 503 once on desktop and completes tablet+phone');
  assert.equal(retryRes.images.phone, 'YQ==');

  let permCalls = 0;
  await assert.rejects(
    () => program({
      context: capturedCtx,
      page: {
        setRequestInterception: async () => {},
        on: () => {},
        setViewport: async () => {},
        goto: async () => {
          permCalls += 1;
          return { ok: () => false, status: () => 404 };
        },
        url: () => url.href,
        evaluate: async () => ({}),
        screenshot: async () => 'YQ==',
      },
    }),
    /Source page unavailable \(desktop: HTTP 404\)/,
  );
  assert.equal(permCalls, 1, 'Permanent 404 does not retry');
}

{
  let outer502Calls = 0;
  const res502 = await captureRenderedPage(
    url,
    1440,
    'fixture-token',
    async () => {
      outer502Calls += 1;
      if (outer502Calls === 1) return new Response('Bad Gateway', { status: 502 });
      return Response.json({
        url: url.href,
        images: { desktop: 'YQ==', tablet: 'YQ==', phone: 'YQ==' },
        scenes: { desktop: [root], tablet: [root], phone: [phone] },
        geometry: atDevices([region('text:' + title, 85)]),
        limitations: [],
      });
    },
    false,
    0,
  );
  assert.equal(outer502Calls, 2);
  assert.equal(res502.images.desktop, 'YQ==');

  let outer400Calls = 0;
  const res400 = await captureRenderedPage(
    url,
    1440,
    'fixture-token',
    async () => {
      outer400Calls += 1;
      if (outer400Calls === 1) {
        return new Response(
          JSON.stringify({
            error: 'Source page unavailable\ndefault (http://0.0.0.0:3000/function/browserless-function-abc.js:638:46) (requestId: xyz)',
          }),
          { status: 400 },
        );
      }
      return Response.json({
        url: url.href,
        images: { desktop: 'YQ==', tablet: 'YQ==', phone: 'YQ==' },
        scenes: { desktop: [root], tablet: [root], phone: [phone] },
        geometry: atDevices([region('text:' + title, 85)]),
        limitations: [],
      });
    },
    false,
    0,
  );
  assert.equal(outer400Calls, 2);
  assert.equal(res400.images.tablet, 'YQ==');

  let permanent400Calls = 0;
  await assert.rejects(
    () => captureRenderedPage(
      url,
      1440,
      'fixture-token',
      async () => {
        permanent400Calls += 1;
        return new Response(
          JSON.stringify({
            error: 'Source page unavailable (desktop: HTTP 404)\ndefault (http://0.0.0.0:3000/function/browserless-function-abc.js:638:46) (requestId: xyz)',
          }),
          { status: 400 },
        );
      },
      false,
      0,
    ),
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return msg.includes('Source page unavailable (desktop: HTTP 404)') && !msg.includes('browserless-function-');
    },
  );
  assert.equal(permanent400Calls, 1, 'Permanent HTTP 404 error from Browserless does not retry');
}

// --- Scheme A: inferContainerStackLayout unit tests ---
{
  const rect = (left: number, top: number, width: number, height: number) => ({
    left, top, right: left + width, bottom: top + height, width, height,
  });

  // 1. Equal-column CSS grid -> Framer grid
  assert.deepEqual(
    inferContainerStackLayout(
      rect(0, 0, 1200, 400),
      {
        display: 'grid',
        gridTemplateColumns: '368px 368px 368px',
        rowGap: '24px',
        columnGap: '24px',
        padding: '16px 24px',
      },
      [
        rect(24, 16, 368, 170),
        rect(416, 16, 368, 170),
        rect(808, 16, 368, 170),
        rect(24, 210, 368, 170),
      ],
      false,
    ),
    { mode: 'grid', columns: 3, gap: '24px', padding: '16px 24px 16px 24px' },
  );

  // 2. 1-column CSS grid -> vertical stack
  assert.deepEqual(
    inferContainerStackLayout(
      rect(0, 0, 390, 500),
      { display: 'grid', gridTemplateColumns: '358px', rowGap: '16px', padding: '16px' },
      [rect(16, 16, 358, 220), rect(16, 252, 358, 220)],
      false,
    ),
    { mode: 'stack', direction: 'vertical', align: 'start', justify: 'start', gap: '16px', padding: '16px 16px 28px 16px' },
  );

  // 3. Unequal / spanning grid -> null fallback
  assert.equal(
    inferContainerStackLayout(
      rect(0, 0, 1200, 400),
      { display: 'grid', gridTemplateColumns: '280px 880px', rowGap: '24px', columnGap: '24px' },
      [rect(0, 0, 280, 180), rect(304, 0, 880, 180), rect(0, 204, 280, 180)],
      false,
    ),
    null,
  );
  assert.equal(
    inferContainerStackLayout(
      rect(0, 0, 1200, 400),
      { display: 'grid', gridTemplateColumns: '384px 384px 384px', gap: '24px' },
      [rect(0, 0, 792, 180), rect(816, 0, 384, 180)],
      false,
    ),
    null,
  );

  // 4. Flex row (space-between, center) -> horizontal stack without gap
  assert.deepEqual(
    inferContainerStackLayout(
      rect(0, 0, 1280, 72),
      { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: '0px 24px' },
      [rect(24, 18, 160, 36), rect(800, 22, 456, 28)],
      false,
    ),
    { mode: 'stack', direction: 'horizontal', align: 'center', justify: 'space-between', gap: undefined, padding: '0px 24px 0px 24px' },
  );

  // 5. Wrapped multi-row flex -> null fallback
  assert.equal(
    inferContainerStackLayout(
      rect(0, 0, 400, 120),
      { display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '12px' },
      [rect(0, 0, 180, 40), rect(192, 0, 180, 40), rect(0, 52, 180, 40)],
      false,
    ),
    null,
  );

  // 6. Vertical block with centered .max-w-7xl child -> vertical stack align: 'center'
  assert.deepEqual(
    inferContainerStackLayout(
      rect(0, 0, 1440, 720),
      { display: 'block', padding: '0px' },
      [rect(80, 96, 1280, 528)],
      false,
    ),
    { mode: 'stack', direction: 'vertical', align: 'center', justify: 'start', gap: undefined, padding: '96px 0px 96px 0px' },
  );

  // 7. Overlapping children, mixed text+elements, non-uniform gaps -> null fallback
  assert.equal(
    inferContainerStackLayout(
      rect(0, 0, 400, 200),
      { display: 'block' },
      [rect(0, 0, 200, 100), rect(150, 50, 200, 100)],
      false,
    ),
    null,
  );
  assert.equal(
    inferContainerStackLayout(
      rect(0, 0, 400, 200),
      { display: 'block' },
      [rect(0, 0, 400, 40)],
      true,
    ),
    null,
  );
  assert.equal(
    inferContainerStackLayout(
      rect(0, 0, 400, 300),
      { display: 'block' },
      [rect(0, 0, 400, 40), rect(0, 44, 400, 40), rect(0, 140, 400, 40)],
      false,
    ),
    null,
  );
}

// --- Scheme A: captureVisiblePage with realistic hybrid stack/grid/overlay DOM ---
{
  type MockFlowStyle = Record<string, string>;
  interface MockFlowEl {
    tagName: string;
    styleMap: MockFlowStyle;
    rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
    children: MockFlowEl[];
    childNodes: Array<MockFlowEl | { nodeType: number; textContent: string }>;
    matches: (sel: string) => boolean;
    closest: (sel: string) => MockFlowEl | null;
    querySelector: (sel: string) => MockFlowEl | null;
    querySelectorAll: () => MockFlowEl[];
    getAttribute: (attr: string) => string | null;
    getBoundingClientRect: () => MockFlowEl['rect'];
  }
  const makeFlowEl = (
    tag: string,
    rect: { left: number; top: number; width: number; height: number },
    styleOverrides: MockFlowStyle,
    children: MockFlowEl[] = [],
    text?: string,
    attrs: Record<string, string> = {},
  ): MockFlowEl => ({
    tagName: tag.toUpperCase(),
    styleMap: {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      position: 'static',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      backgroundImage: 'none',
      borderRadius: '0px',
      borderWidth: '0px',
      borderTopWidth: '0px',
      padding: '0px',
      margin: '0px',
      maxWidth: 'none',
      minHeight: '0px',
      overflow: 'visible',
      color: 'rgb(24, 24, 24)',
      fontFamily: 'Inter',
      fontSize: '16px',
      fontWeight: '400',
      lineHeight: '24px',
      letterSpacing: '0px',
      textAlign: 'left',
      textTransform: 'none',
      flexGrow: '0',
      ...styleOverrides,
    },
    rect: { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height },
    children,
    childNodes: [...children, ...(text ? [{ nodeType: 3, textContent: text }] : [])],
    matches: (sel: string) => sel.split(',').map((s) => s.trim().toLowerCase()).includes(tag.toLowerCase()),
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getAttribute: (attr: string) => attrs[attr] ?? null,
    getBoundingClientRect() { return this.rect; },
  });

  const heroBgOverlay = makeFlowEl(
    'div',
    { left: 0, top: 0, width: 1440, height: 720 },
    { position: 'absolute', backgroundColor: 'rgb(17, 17, 17)' },
  );
  const heroTitle = makeFlowEl(
    'h1',
    { left: 80, top: 200, width: 1280, height: 56 },
    { fontSize: '48px', lineHeight: '56px', fontWeight: '700', color: 'rgb(255, 255, 255)' },
    [],
    '讓品牌在香港真正被看見',
  );
  const heroCta = makeFlowEl(
    'a',
    { left: 80, top: 280, width: 160, height: 48 },
    { display: 'inline-block', padding: '12px 24px', backgroundColor: 'rgb(198, 40, 40)', borderRadius: '999px', color: 'rgb(255, 255, 255)', textAlign: 'center' },
    [],
    '索取活動報價',
    { href: '/contact' },
  );
  const heroContainer = makeFlowEl(
    'div',
    { left: 80, top: 160, width: 1280, height: 400 },
    { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', maxWidth: '1280px' },
    [heroTitle, heroCta],
  );
  const heroSection = makeFlowEl(
    'section',
    { left: 0, top: 0, width: 1440, height: 720 },
    { position: 'relative', display: 'block', overflow: 'hidden', minHeight: '720px' },
    [heroBgOverlay, heroContainer],
  );

  const card = (left: number, label: string) => makeFlowEl(
    'div',
    { left, top: 768, width: 384, height: 220 },
    { display: 'flex', flexDirection: 'column', padding: '24px', backgroundColor: 'rgb(255, 255, 255)' },
    [makeFlowEl('h3', { left: left + 24, top: 792, width: 336, height: 28 }, { fontSize: '20px', lineHeight: '28px' }, [], label)],
  );
  const cardsGrid = makeFlowEl(
    'div',
    { left: 120, top: 768, width: 1200, height: 220 },
    { display: 'grid', gridTemplateColumns: '384px 384px 384px', rowGap: '24px', columnGap: '24px', maxWidth: '1200px' },
    [card(120, '服務一'), card(528, '服務二'), card(936, '服務三')],
  );
  const cardsSection = makeFlowEl(
    'section',
    { left: 0, top: 720, width: 1440, height: 316 },
    { display: 'block', padding: '48px 120px', backgroundColor: 'rgb(250, 248, 245)' },
    [cardsGrid],
  );
  const rootDiv = makeFlowEl('div', { left: 0, top: 0, width: 1440, height: 1036 }, {}, [heroSection, cardsSection], undefined, { id: 'root' });

  const prevGlobals = {
    document: (globalThis as Record<string, unknown>).document,
    getComputedStyle: (globalThis as Record<string, unknown>).getComputedStyle,
    Node: (globalThis as Record<string, unknown>).Node,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLImageElement: (globalThis as Record<string, unknown>).HTMLImageElement,
  };
  class DummyFlowElement {}
  class DummyFlowImageElement extends DummyFlowElement {}
  const attachFlowProto = (el: MockFlowEl) => {
    Object.setPrototypeOf(el, DummyFlowElement.prototype);
    el.children.forEach(attachFlowProto);
  };
  attachFlowProto(rootDiv);
  try {
    (globalThis as Record<string, unknown>).Element = DummyFlowElement;
    (globalThis as Record<string, unknown>).HTMLImageElement = DummyFlowImageElement;
    (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
    (globalThis as Record<string, unknown>).getComputedStyle = (el: MockFlowEl) => ({
      ...el.styleMap,
      getPropertyValue: (k: string) => el.styleMap[k] || '',
    });
    (globalThis as Record<string, unknown>).document = {
      documentElement: { clientWidth: 1440, scrollHeight: 1036 },
      body: rootDiv,
      querySelector: (sel: string) => (sel.includes('#root') ? rootDiv : null),
      createElement: () => ({
        width: 1,
        height: 1,
        getContext: () => ({
          createLinearGradient: () => ({ addColorStop: () => {} }),
          fillRect: () => {},
        }),
        toDataURL: () => 'data:image/png;base64,AA==',
      }),
      createRange: () => ({
        setStart: () => {},
        setEnd: () => {},
        getClientRects: () => [{ left: 40, top: 200, right: 160, bottom: 224, width: 120, height: 24 }],
      }),
    };

    const flowCapture = await captureVisiblePage(null);
    const [capHero, capCards] = flowCapture.scenes as Array<Record<string, unknown>>;
    const capHeroLayout = capHero.layout as Record<string, unknown>;
    assert.equal(capHeroLayout.mode, 'stack');
    assert.equal(capHeroLayout.align, 'center');
    assert.equal(capHeroLayout.height, 'auto');
    assert.equal(capHeroLayout.minHeight, '720px');
    const heroKids = capHero.children as Array<Record<string, unknown>>;
    assert.ok(!heroKids.some((node) => node.name === 'Text Contrast Overlay'), 'solid-only backgrounds keep their original layers');
    assert.equal((heroKids[0].layout as Record<string, unknown>).position, 'absolute');
    const capContainer = heroKids[1];
    assert.equal((capContainer.layout as Record<string, unknown>).position, 'relative');
    assert.equal((capContainer.layout as Record<string, unknown>).width, '100%');
    assert.equal((capContainer.layout as Record<string, unknown>).maxWidth, '1280px');
    const capTitle = (capContainer.children as Array<Record<string, unknown>>)[0];
    assert.equal((capTitle.layout as Record<string, unknown>).mode, 'stack');
    const capTitleText = (capTitle.children as Array<Record<string, unknown>>)[0];
    heroSection.styleMap.backgroundImage = 'url("https://cdn.example/hero.jpg")';
    const [alreadyShaded] = (await captureVisiblePage(null)).scenes as Array<{ children: Array<{ name: string }> }>;
    assert.ok(!alreadyShaded.children.some((node) => node.name === 'Text Contrast Overlay'), 'existing full-cover source paint is preserved');
    heroBgOverlay.styleMap.backgroundColor = 'rgba(0, 0, 0, 0)';
    heroBgOverlay.styleMap.backgroundImage = heroSection.styleMap.backgroundImage;
    heroSection.styleMap.backgroundImage = 'none';
    const capturedOverlay = await captureVisiblePage(null);
    const [unshaded] = capturedOverlay.scenes as Array<{ children: Array<{ name: string; src?: string }> }>;
    assert.equal(unshaded.children[1].name, 'Text Contrast Overlay', 'mask is between the full-bleed photo and the foreground');
    await publishCapturedImages({ desktop: capturedOverlay.scenes, tablet: [], phone: [] }, async () => 'https://cdn.example/overlay.png');
    const shadedOps = buildRenderedOps({
      id: 'contrast-hero',
      renderedScenes: { desktop: unshaded, tablet: unshaded, phone: unshaded },
    });
    const maskOp = shadedOps.find((op: { attrs: Record<string, unknown> }) => op.attrs.name === 'Text Contrast Overlay');
    assert.equal(maskOp?.backgroundUrl, 'https://cdn.example/overlay.png');
    assert.equal(maskOp?.replicaImages?.phone, 'https://cdn.example/overlay.png');
    heroBgOverlay.styleMap.backgroundImage = 'none';
    heroBgOverlay.getAttribute = (attr) => attr === 'data-readdy-widget' ? JSON.stringify({
      kind: 'carousel', slides: [{ src: 'https://cdn.example/hero.jpg' }],
    }) : null;
    const sourceGradient = makeFlowEl('div', heroBgOverlay.rect, {
      position: 'absolute',
      backgroundImage: 'linear-gradient(to right, oklch(0.15 0.006 40 / 0.95), oklch(0.15 0.006 40 / 0.05))',
    });
    attachFlowProto(sourceGradient);
    heroSection.childNodes = [heroBgOverlay, sourceGradient, heroContainer];
    heroSection.children = [heroBgOverlay, sourceGradient, heroContainer];
    const [carouselHero] = (await captureVisiblePage(null)).scenes as Array<{
      children: Array<{ name: string; widget?: { contrastOverlay?: boolean } }>;
    }>;
    assert.equal(carouselHero.children[0].widget?.contrastOverlay, true, 'the Hero carousel shades its own slides');
    assert.ok(!carouselHero.children.some((node) => node.name === 'Text Contrast Overlay'), 'the carousel does not need a separate image layer over its controls');
    const carouselOps = buildRenderedOps({ id: 'carousel-hero', renderedScenes: { desktop: carouselHero } });
    assert.equal(carouselOps.find((op: { op: string }) => op.op === 'widget')?.widgetProps?.contrastOverlay, true);
    heroTitle.styleMap.color = 'rgb(24, 24, 24)';
    heroCta.styleMap.color = 'rgb(24, 24, 24)';
    const [darkText] = (await captureVisiblePage(null)).scenes as Array<{
      children: Array<{ name: string; widget?: { contrastOverlay?: boolean } }>;
    }>;
    assert.ok(!darkText.children.some((node) => node.name === 'Text Contrast Overlay'), 'dark foreground text is not dimmed');
    assert.equal(darkText.children[0].widget?.contrastOverlay, undefined);
    assert.equal(capTitleText.type, 'text');
    assert.equal((capTitleText.layout as Record<string, unknown>).position, 'relative');
    assert.equal(capTitleText.text, '讓品牌在香港真正被看見');

    const capGridContainer = (capCards.children as Array<Record<string, unknown>>)[0];
    assert.equal((capGridContainer.layout as Record<string, unknown>).mode, 'grid');
    assert.equal((capGridContainer.layout as Record<string, unknown>).columns, 3);
    assert.equal(((capGridContainer.children as Array<Record<string, unknown>>)[0].layout as Record<string, unknown>).width, '1fr');
  } finally {
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
      else (globalThis as Record<string, unknown>)[k] = v;
    }
  }
}

// --- Scheme A: buildRenderedOps, canUseFlowRoots, and buildFramerProgram hybrid tests ---
{
  const makeFlowHero = (width: string, height: string, top: string) => ({
    id: 'sec-hero',
    type: 'section' as const,
    htmlTag: 'section',
    layout: {
      mode: 'stack' as const,
      direction: 'vertical' as const,
      align: 'center' as const,
      justify: 'start' as const,
      width: '100%',
      height: 'auto',
      measuredHeight: height,
      minHeight: height,
      left: '0px',
      top,
    },
    children: [
      {
        id: 'hero-bg',
        type: 'image' as const,
        src: origin + '/hero.jpg',
        layout: { position: 'absolute' as const, left: '0px', top: '0px', width: '100%', height },
      },
      {
        id: 'hero-inner',
        type: 'stack' as const,
        layout: {
          mode: 'stack' as const,
          direction: 'vertical' as const,
          align: 'start' as const,
          justify: 'start' as const,
          position: 'relative' as const,
          width: '100%',
          maxWidth: width,
          height: 'auto',
          gap: '16px',
        },
        children: [
          {
            id: 'hero-h1',
            type: 'text' as const,
            text: '讓品牌被看見',
            htmlTag: 'h1',
            layout: { position: 'relative' as const, width: '100%', height: 'auto' },
          },
        ],
      },
    ],
  });

  const makeGridSection = (columns: number, top: string, height: string) => ({
    id: 'sec-grid',
    type: 'section' as const,
    htmlTag: 'section',
    layout: {
      mode: 'stack' as const,
      direction: 'vertical' as const,
      align: 'center' as const,
      padding: '48px 24px 48px 24px',
      width: '100%',
      height: 'auto',
      measuredHeight: height,
      left: '0px',
      top,
    },
    children: [
      {
        id: 'cards-grid',
        type: 'stack' as const,
        layout: {
          mode: columns >= 2 ? ('grid' as const) : ('stack' as const),
          direction: columns >= 2 ? undefined : ('vertical' as const),
          columns: columns >= 2 ? columns : undefined,
          gap: '24px',
          position: 'relative' as const,
          width: '100%',
          maxWidth: '1200px',
          height: 'auto',
        },
        children: [
          {
            id: 'card-1',
            type: 'stack' as const,
            layout: { mode: 'stack' as const, direction: 'vertical' as const, position: 'relative' as const, width: columns >= 2 ? '1fr' : '100%', height: 'auto', padding: '24px 24px 24px 24px' },
            children: [{ id: 'c1-t', type: 'text' as const, text: '卡片一', layout: { position: 'relative' as const, width: '100%', height: 'auto' } }],
          },
        ],
      },
    ],
  });

  const flowHeroSec = {
    id: 'sec-hero',
    renderedScenes: {
      desktop: makeFlowHero('1280px', '720px', '0px'),
      tablet: makeFlowHero('786px', '640px', '0px'),
      phone: makeFlowHero('358px', '560px', '0px'),
    },
  };
  const flowGridSec = {
    id: 'sec-grid',
    renderedScenes: {
      desktop: makeGridSection(3, '720px', '400px'),
      tablet: makeGridSection(2, '640px', '520px'),
      phone: makeGridSection(1, '560px', '840px'),
    },
  };
  const fixedNavSec = {
    id: 'sec-nav',
    renderedScenes: {
      desktop: { id: 'sec-nav', type: 'section', htmlTag: 'header', layout: { position: 'fixed', width: '100%', height: '72px', left: '0px', top: '0px' } },
      tablet: { id: 'sec-nav', type: 'section', htmlTag: 'header', layout: { position: 'fixed', width: '100%', height: '72px', left: '0px', top: '0px' } },
      phone: { id: 'sec-nav', type: 'section', htmlTag: 'header', layout: { position: 'fixed', width: '100%', height: '72px', left: '0px', top: '0px' } },
    },
  };

  const flowMap = new Map<string, Record<string, unknown>>([
    ['sec-nav', fixedNavSec.renderedScenes],
    ['sec-hero', flowHeroSec.renderedScenes],
    ['sec-grid', flowGridSec.renderedScenes],
  ]);
  assert.equal(
    canUseFlowRoots([{ id: 'sec-nav' }, { id: 'sec-hero' }, { id: 'sec-grid' }], flowMap),
    true,
    'Contiguous Stack sections across all devices enable flowRoots (ignoring fixed navbar)',
  );

  const overlappingMap = new Map<string, Record<string, unknown>>([
    ['sec-hero', flowHeroSec.renderedScenes],
    ['sec-grid', { ...flowGridSec.renderedScenes, desktop: makeGridSection(3, '500px', '400px') }],
  ]);
  assert.equal(
    canUseFlowRoots([{ id: 'sec-hero' }, { id: 'sec-grid' }], overlappingMap),
    false,
    'Overlapping root sections disable flowRoots and fall back to absoluteRoots',
  );

  const legacyOnlyMap = new Map<string, Record<string, unknown>>([
    ['dom-0', { desktop: root, tablet: root, phone }],
  ]);
  assert.equal(
    canUseFlowRoots([{ id: 'dom-0' }], legacyOnlyMap),
    false,
    'Legacy scenes without stack/grid mode keep absoluteRoots for backwards compatibility',
  );

  const heroOps = buildRenderedOps(flowHeroSec, false, { desktop: '1440px', tablet: '834px', phone: '390px' });
  assert.equal(heroOps.some((op: { attrs: { name?: string } }) => op.attrs.name === 'Content Stage'), false, 'Flow root skips synthetic Content Stage');
  assert.equal(heroOps[0].attrs.position, 'relative');
  assert.equal(heroOps[0].attrs.layout, 'stack');
  assert.equal(heroOps[0].attrs.minHeight, '720px');
  assert.equal(heroOps[0].attrs.left, undefined);
  assert.equal(heroOps[0].attrs.top, undefined);
  assert.equal(heroOps[1].attrs.position, 'absolute', 'Backdrop image stays absolute inside flow Hero');
  assert.equal(heroOps[2].attrs.position, 'relative');
  assert.equal(heroOps[2].attrs.maxWidth, '1280px');
  assert.equal(heroOps[3].attrs.position, 'relative');
  assert.equal(heroOps[3].attrs.left, undefined);

  const gridOps = buildRenderedOps(flowGridSec, false, { desktop: '1440px', tablet: '834px', phone: '390px' });
  assert.equal(gridOps[1].attrs.layout, 'grid');
  assert.equal(gridOps[1].attrs.gridColumnCount, 3);
  assert.equal(gridOps[1].responsive.tablet.gridColumnCount, 2);
  assert.equal(gridOps[1].responsive.phone.layout, 'stack');
  assert.equal(gridOps[2].attrs.width, '1fr');
  assert.equal(gridOps[2].responsive.phone.width, '100%');
  for (const op of [...heroOps, ...gridOps]) {
    for (const left of [op.attrs?.left, op.responsive?.tablet?.left, op.responsive?.phone?.left]) {
      assert.ok(typeof left !== 'string' || !left.endsWith('%'), `Flow op left must never use %: ${String(left)}`);
    }
  }

  // Verify buildFramerProgram patches Readdy Content height to "auto" when flowRoots is true
  const flowPatches = new Map<string, Record<string, unknown>>();
  const flowBpDesktop = { id: 'fbp-d', name: 'Desktop', type: 'FrameNode', layout: 'stack', width: '1440px', children: [] as Array<{ id: string; elementId: string }> };
  const flowBpTablet = { id: 'fbp-t', name: 'Tablet', type: 'FrameNode', width: '834px', left: '1520px' };
  const flowBpPhone = { id: 'fbp-p', name: 'Phone', type: 'FrameNode', width: '390px', left: '2434px' };
  const flowPage = { id: 'fpg', path: '/flow', type: 'WebPageNode', children: [flowBpDesktop, flowBpTablet, flowBpPhone] };
  const flowNodes = new Map<string, Record<string, unknown>>([['fpg', flowPage], ['fbp-d', flowBpDesktop]]);
  const flowTree = {
    get: (id: string) => flowNodes.get(id),
    getNodesOfTypes: () => [flowPage],
    insert: (type: string, id: string, attrs: Record<string, unknown>) => {
      const n = { id, type, ...attrs, children: [] };
      flowNodes.set(id, n);
      const p = flowNodes.get(String(attrs.parent || '')) as { children?: Array<{ id: string; elementId: string }> } | undefined;
      if (p && Array.isArray(p.children)) p.children.push({ id, elementId: String(attrs.elementId || '') });
      return n;
    },
    remove: () => {},
    setParent: () => {},
    patch: (id: string, attrs: Record<string, unknown>) => { flowPatches.set(id, attrs); },
    assetReference: async (u: string) => ({ url: u }),
  };
  const flowProgram = buildFramerProgram({
    stamp: 'flowtest',
    pagePath: '/flow',
    pageTitle: 'Flow',
    pageNodeId: 'fpg',
    desktopWidth: '1440px',
    rendered: true,
    flowRoots: true,
    pageGeometry: {
      desktop: { height: 1120, background: '#faf8f5' },
      tablet: { height: 1160 },
      phone: { height: 1400 },
    },
    ops: [],
  });
  await new Function('api', `return (async () => { ${flowProgram} })();`)({ tree: flowTree });
  const contentContainer = flowBpDesktop.children.find((c) => c.elementId === 'readdy-rendered-content');
  assert.ok(contentContainer, 'Readdy Content wrapper created');
  assert.deepEqual(flowPatches.get(contentContainer!.id), { height: 'auto', stackAlignment: 'center', fill: '#faf8f5' });
  assert.deepEqual(flowPatches.get('fbp-p' + contentContainer!.id), { height: 'auto', stackAlignment: 'center' });
}

// --- Scheme A wide-screen fixes: centered maxWidth roots, horizontal Stack minHeight, absolute fallback cap, centered flex-col ---
{
  const rect = (left: number, top: number, width: number, height: number, centered = false) => ({
    left, top, right: left + width, bottom: top + height, width, height, centered,
  });
  assert.deepEqual(
    inferContainerStackLayout(
      rect(0, 0, 1440, 200),
      { display: 'block' },
      [rect(0, 0, 1440, 200, true)],
      false,
    ),
    { mode: 'stack', direction: 'vertical', align: 'center', justify: 'start', gap: undefined, padding: undefined },
  );
  assert.deepEqual(
    inferContainerStackLayout(
      rect(0, 0, 1440, 200),
      { display: 'flex', flexDirection: 'column', alignItems: 'stretch' },
      [rect(0, 0, 1440, 200, true)],
      false,
    ),
    { mode: 'stack', direction: 'vertical', align: 'center', justify: 'start', gap: undefined, padding: undefined },
  );

  type MockWideStyle = Record<string, string>;
  interface MockWideEl {
    tagName: string;
    styleMap: MockWideStyle;
    rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
    children: MockWideEl[];
    childNodes: Array<MockWideEl | { nodeType: number; textContent: string }>;
    matches: (sel: string) => boolean;
    closest: (sel: string) => MockWideEl | null;
    querySelector: (sel: string) => MockWideEl | null;
    querySelectorAll: () => MockWideEl[];
    getAttribute: (attr: string) => string | null;
    getBoundingClientRect: () => MockWideEl['rect'];
  }
  const makeWideEl = (
    tag: string,
    r: { left: number; top: number; width: number; height: number },
    styleOverrides: MockWideStyle,
    children: MockWideEl[] = [],
    text?: string,
  ): MockWideEl => ({
    tagName: tag.toUpperCase(),
    styleMap: {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      position: 'static',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      backgroundImage: 'none',
      borderRadius: '0px',
      borderWidth: '0px',
      borderTopWidth: '0px',
      padding: '0px',
      margin: '0px',
      maxWidth: 'none',
      minHeight: '0px',
      overflow: 'visible',
      color: 'rgb(24, 24, 24)',
      fontFamily: 'Inter',
      fontSize: '16px',
      fontWeight: '400',
      lineHeight: '24px',
      letterSpacing: '0px',
      textAlign: 'left',
      textTransform: 'none',
      flexGrow: '0',
      ...styleOverrides,
    },
    rect: { ...r, right: r.left + r.width, bottom: r.top + r.height },
    children,
    childNodes: [...children, ...(text ? [{ nodeType: 3, textContent: text }] : [])],
    matches: (sel: string) => sel.split(',').map((s) => s.trim().toLowerCase()).includes(tag.toLowerCase()),
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getAttribute: () => null,
    getBoundingClientRect() { return this.rect; },
  });

  // 1) Full-bleed header with horizontal flex bar (height 72px, child height 36px, transparent inner bar)
  const navLogo = makeWideEl('div', { left: 40, top: 18, width: 140, height: 36 }, { display: 'inline-block' }, [], 'HK EVENT SHOW');
  const navLinks = makeWideEl('div', { left: 900, top: 22, width: 500, height: 28 }, { display: 'inline-block' }, [], '主頁 關於我們');
  const headerBar = makeWideEl(
    'div',
    { left: 0, top: 0, width: 1440, height: 72 },
    { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: '0px 40px' },
    [navLogo, navLinks],
  );
  const headerSec = makeWideEl(
    'header',
    { left: 0, top: 0, width: 1440, height: 72 },
    { display: 'block', backgroundColor: 'rgb(253, 249, 246)' },
    [headerBar],
  );

  // 2) Full-bleed Hero with overlapping absolute-fallback inner container (width 1440)
  const heroBg = makeWideEl('div', { left: 0, top: 72, width: 1440, height: 460 }, { position: 'absolute', backgroundColor: 'rgb(13, 10, 9)' });
  const overlapA = makeWideEl('div', { left: 40, top: 200, width: 600, height: 80 }, {}, [], '舞台設計');
  const overlapB = makeWideEl('div', { left: 100, top: 220, width: 500, height: 80 }, {}, [], '重疊標語');
  const heroFallbackInner = makeWideEl(
    'div',
    { left: 0, top: 72, width: 1440, height: 460 },
    { display: 'block' },
    [overlapA, overlapB],
  );
  const heroWideSec = makeWideEl(
    'section',
    { left: 0, top: 72, width: 1440, height: 460 },
    { display: 'block' },
    [heroBg, heroFallbackInner],
  );

  // 3) Root <section class="max-w-7xl mx-auto"> (left: 80, width: 1280, maxWidth: '1280px')
  const centeredRootChild = makeWideEl('div', { left: 80, top: 532, width: 1280, height: 120 }, {}, [], '置中主區塊');
  const centeredRootSec = makeWideEl(
    'section',
    { left: 80, top: 532, width: 1280, height: 120 },
    { display: 'block', maxWidth: '1280px', margin: '0px 80px' },
    [centeredRootChild],
  );

  const wideRoot = makeWideEl('div', { left: 0, top: 0, width: 1440, height: 652 }, {}, [headerSec, heroWideSec, centeredRootSec]);
  const prevWideGlobals = {
    document: (globalThis as Record<string, unknown>).document,
    getComputedStyle: (globalThis as Record<string, unknown>).getComputedStyle,
    Node: (globalThis as Record<string, unknown>).Node,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLImageElement: (globalThis as Record<string, unknown>).HTMLImageElement,
  };
  class DummyWideElement {}
  class DummyWideImageElement extends DummyWideElement {}
  const attachWideProto = (el: MockWideEl) => {
    Object.setPrototypeOf(el, DummyWideElement.prototype);
    el.children.forEach(attachWideProto);
  };
  attachWideProto(wideRoot);
  try {
    (globalThis as Record<string, unknown>).Element = DummyWideElement;
    (globalThis as Record<string, unknown>).HTMLImageElement = DummyWideImageElement;
    (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
    (globalThis as Record<string, unknown>).getComputedStyle = (el: MockWideEl) => ({
      ...el.styleMap,
      getPropertyValue: (k: string) => el.styleMap[k] || '',
    });
    (globalThis as Record<string, unknown>).document = {
      documentElement: { clientWidth: 1440, scrollHeight: 652 },
      body: wideRoot,
      querySelector: () => wideRoot,
      createElement: () => ({ width: 1, height: 1, getContext: () => null }),
      createRange: () => ({
        setStart: () => {},
        setEnd: () => {},
        getClientRects: () => [{ left: 40, top: 200, right: 160, bottom: 224, width: 120, height: 24 }],
      }),
    };

    const wideCaptured = await captureVisiblePage(null);
    const [capHeader, capWideHero, capCenteredRoot] = wideCaptured.scenes as Array<Record<string, unknown>>;

    const capHeaderLayout = capHeader.layout as Record<string, unknown>;
    assert.equal(capHeaderLayout.align, 'center', 'Header centers full-width inner bar on wide screens');
    const capHeaderBar = (capHeader.children as Array<Record<string, unknown>>)[0];
    const capHeaderBarLayout = capHeaderBar.layout as Record<string, unknown>;
    assert.equal(capHeaderBarLayout.maxWidth, '1440px', 'Transparent full-width horizontal bar gets 1440px maxWidth');
    assert.equal(capHeaderBarLayout.minHeight, '72px', 'Horizontal bar keeps measured minHeight so height does not collapse');

    const capWideHeroLayout = capWideHero.layout as Record<string, unknown>;
    assert.equal(capWideHeroLayout.align, 'center', 'Hero centers full-width inner container');
    assert.equal(capWideHeroLayout.maxWidth, undefined, 'Hero with full-bleed backdrop overlay stays 100% full-bleed');
    const capFallbackInner = (capWideHero.children as Array<Record<string, unknown>>)[1];
    assert.equal((capFallbackInner.layout as Record<string, unknown>).position, 'relative');
    assert.equal((capFallbackInner.layout as Record<string, unknown>).maxWidth, '1440px', 'Absolute-fallback inner container capped at 1440px');

    const capCenteredRootLayout = capCenteredRoot.layout as Record<string, unknown>;
    assert.equal(capCenteredRootLayout.width, '100%');
    assert.equal(capCenteredRootLayout.maxWidth, '1280px');
    const wideFlowMap = new Map<string, Record<string, unknown>>([
      ['dom-0', { desktop: capHeader, tablet: capHeader, phone: capHeader }],
      ['dom-1', { desktop: capWideHero, tablet: capWideHero, phone: capWideHero }],
      ['dom-2', { desktop: capCenteredRoot, tablet: capCenteredRoot, phone: capCenteredRoot }],
    ]);
    assert.equal(
      canUseFlowRoots([{ id: 'dom-0' }, { id: 'dom-1' }, { id: 'dom-2' }], wideFlowMap),
      true,
      'Centered maxWidth root section with left=80px still qualifies for flowRoots',
    );
  } finally {
    for (const [k, v] of Object.entries(prevWideGlobals)) {
      if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
      else (globalThis as Record<string, unknown>)[k] = v;
    }
  }
}

// --- Interactive Code Components (Accordion, Carousel, Mobile Menu, Tabs, Marquee, State-Switch, Form, Card Slider, Embed) ---
{
  for (const kind of ['accordion', 'carousel', 'mobile-menu', 'nav-dropdown', 'tabs', 'marquee', 'state-switch', 'form', 'card-slider', 'embed'] as const) {
    const bundle = CODE_COMPONENTS[kind];
    assert.ok(bundle, `CODE_COMPONENTS has ${kind}`);
    assert.ok(bundle.filePath.endsWith('.tsx'), `${kind} filePath ends with .tsx`);
    assert.match(bundle.source, /export default function /, `${kind} exports default component`);
    assert.match(bundle.source, /addPropertyControls\(/, `${kind} registers Framer property controls`);
    assert.match(bundle.source, /@framerSupportedLayoutHeight/, `${kind} declares Framer layout height annotation`);
    assert.ok(!/dangerouslySetInnerHTML/.test(bundle.source), `${kind} has zero dangerouslySetInnerHTML`);
    const tsxCheck = ts.transpileModule(bundle.source, {
      fileName: bundle.filePath,
      compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      reportDiagnostics: true,
    });
    const tsxErrors = (tsxCheck.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    assert.equal(tsxErrors.length, 0, `${kind} compiles cleanly as TSX`);
  }
  assert.match(CODE_COMPONENTS['mobile-menu'].source, /createPortal\(/, 'Mobile menu drawer portals to document.body');
  assert.match(CODE_COMPONENTS['nav-dropdown'].source, /createPortal\(/, 'Nav dropdown menu portals to document.body');

  // A pointer press on a portaled link must leave it mounted until the click.
  const dropdown = CODE_COMPONENTS['nav-dropdown'];
  const { outputText } = ts.transpileModule(dropdown.source, {
    fileName: dropdown.filePath,
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  class MenuNode {
    constructor(readonly parent?: MenuNode) {}
    contains(target: MenuNode): boolean {
      return this === target || Boolean(target.parent && this.contains(target.parent));
    }
    getBoundingClientRect() { return { left: 0, bottom: 40, width: 100 }; }
  }
  let open = true;
  const listeners = new Map<string, (event: { target?: MenuNode; key?: string }) => void>();
  const effects: Array<() => void> = [];
  type MenuElement = {
    props: {
      ref?: { current: MenuNode };
      href?: string;
      onClick?: () => void;
      children: MenuElement[];
    };
  };
  const react = {
    createElement: (_tag: string, props: object | null, ...children: unknown[]) => ({
      props: { ...props, children: children.flat() },
    }),
    useState: (initial: unknown) => initial === false
      ? [open, (value: boolean) => { open = value; }]
      : [{ left: 0, top: 48, width: 180 }, () => {}],
    useRef: (current: unknown) => ({ current }),
    useMemo: (read: () => unknown) => read(),
    useEffect: (effect: () => void) => effects.push(effect),
  };
  const modules = {
    react,
    'react-dom': { createPortal: (menu: unknown) => menu },
    framer: { addPropertyControls: () => {}, ControlType: {} },
  };
  const exports: { default?: (props: { itemsJson: string }) => MenuElement } = {};
  new Function('require', 'exports', 'document', 'window', 'Node', outputText)(
    (name: keyof typeof modules) => modules[name], exports, { body: new MenuNode() },
    { addEventListener: (name: string, listener: () => void) => listeners.set(name, listener) }, MenuNode,
  );
  assert.ok(exports.default);
  const rendered = exports.default({ itemsJson: JSON.stringify([{ label: '商業室內設計', href: '/office-design' }]) });
  const [trigger, menuPanel] = rendered.props.children;
  const [menuLink] = menuPanel.props.children;
  const triggerNode = new MenuNode();
  const panelNode = new MenuNode();
  const linkNode = new MenuNode(panelNode);
  if (trigger.props.ref) trigger.props.ref.current = triggerNode;
  if (menuPanel.props.ref) menuPanel.props.ref.current = panelNode;
  effects.forEach((effect) => effect());
  assert.equal(menuLink.props.href, '/office-design');
  const pointerDown = listeners.get('pointerdown');
  assert.ok(pointerDown);
  pointerDown({ target: linkNode });
  assert.equal(open, true, 'Pressing a dropdown link keeps the anchor mounted for native navigation');
  menuLink.props.onClick?.();
  assert.equal(open, false, 'Clicking the link dismisses the dropdown');
  open = true;
  pointerDown({ target: triggerNode });
  assert.equal(open, true, 'Pressing the trigger leaves dismissal to its click handler');
  pointerDown({ target: new MenuNode() });
  assert.equal(open, false, 'Pressing outside dismisses the dropdown');
  open = true;
  listeners.get('keydown')?.({ key: 'Escape' });
  assert.equal(open, false, 'Escape dismisses the dropdown');

  // Verify captureVisiblePage converts data-readdy-widget into widget nodes and skips data-readdy-skip
  type MockWidgetStyle = Record<string, string>;
  interface MockWidgetEl {
    tagName: string;
    styleMap: MockWidgetStyle;
    rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
    children: MockWidgetEl[];
    childNodes: Array<MockWidgetEl | { nodeType: number; textContent: string }>;
    matches: (sel: string) => boolean;
    closest: (sel: string) => MockWidgetEl | null;
    querySelector: (sel: string) => MockWidgetEl | null;
    querySelectorAll: () => MockWidgetEl[];
    getAttribute: (attr: string) => string | null;
    hasAttribute: (attr: string) => boolean;
    getBoundingClientRect: () => MockWidgetEl['rect'];
  }
  const makeWEl = (
    tag: string,
    r: { left: number; top: number; width: number; height: number },
    styleOverrides: MockWidgetStyle,
    children: MockWidgetEl[] = [],
    attrs: Record<string, string> = {},
  ): MockWidgetEl => ({
    tagName: tag.toUpperCase(),
    styleMap: {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      position: 'static',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      backgroundImage: 'none',
      borderRadius: '0px',
      borderWidth: '0px',
      borderTopWidth: '0px',
      padding: '0px',
      margin: '0px',
      maxWidth: 'none',
      minHeight: '0px',
      overflow: 'visible',
      color: 'rgb(45, 39, 37)',
      fontFamily: 'Noto Sans TC',
      fontSize: '16px',
      fontWeight: '400',
      lineHeight: '24px',
      letterSpacing: '0px',
      textAlign: 'left',
      textTransform: 'none',
      flexGrow: '0',
      ...styleOverrides,
    },
    rect: { ...r, right: r.left + r.width, bottom: r.top + r.height },
    children,
    childNodes: children,
    matches: (sel: string) => sel.split(',').map((s) => s.trim().toLowerCase()).includes(tag.toLowerCase()),
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getAttribute: (attr: string) => attrs[attr] ?? null,
    hasAttribute: (attr: string) => Object.prototype.hasOwnProperty.call(attrs, attr),
    getBoundingClientRect() { return this.rect; },
  });

  const faqWidgetJson = JSON.stringify({
    kind: 'accordion',
    items: [
      { question: '最少要幾耐前預約？', answer: '一般活動建議最少四至六星期前聯絡我們。' },
      { question: '預算不多，可以只找一位司儀或模特兒嗎？', answer: '可以。' },
    ],
    defaultOpenIndex: 0,
  });
  const carouselWidgetJson = JSON.stringify({
    kind: 'carousel',
    slides: [{ src: origin + '/s1.jpg' }, { src: origin + '/s2.jpg' }],
    autoplay: true,
    showDots: true,
  });
  const menuWidgetJson = JSON.stringify({
    kind: 'mobile-menu',
    links: [{ label: '主頁', href: '/' }, { label: '關於我們', href: '/about' }],
    ctaLabel: '網上報價',
    ctaHref: '/contact',
  });
  const tabsWidgetJson = JSON.stringify({
    kind: 'tabs',
    tabs: [
      { label: 'Models', blocks: [{ tag: 'p', text: 'Runway & editorial models' }] },
      { label: 'MCs', blocks: [{ tag: 'p', text: 'Bilingual event hosts' }] },
    ],
    layout: 'horizontal',
    activeTabBg: '#ac2536',
  });
  const marqueeWidgetJson = JSON.stringify({
    kind: 'marquee',
    items: [
      { text: 'Brand A', imageSrc: origin + '/a.png' },
      { text: 'Brand B', imageSrc: origin + '/b.png' },
      { text: 'Brand C', imageSrc: origin + '/c.png' },
    ],
    speedSec: 24,
    gap: 40,
  });
  const stateSwitchWidgetJson = JSON.stringify({
    kind: 'state-switch',
    states: [
      { label: 'Monthly', blocks: [{ tag: 'h3', text: '$99 / mo' }] },
      { label: 'Yearly', blocks: [{ tag: 'h3', text: '$890 / yr' }] },
    ],
    activeTriggerBg: '#2d2725',
  });
  const formWidgetJson = JSON.stringify({
    kind: 'form',
    columns: 2,
    fields: [
      { name: 'name', label: '姓名', type: 'text', placeholder: '您的稱呼', required: true, span: 1 },
      { name: 'email', label: '電郵', type: 'email', placeholder: 'name@company.com', required: true, span: 1 },
      { name: 'service', label: '服務類型', type: 'select', options: ['司儀', '模特兒', '舞台設計'], span: 2 },
      { name: 'notes', label: '備註', type: 'textarea', rows: 4, span: 2 },
    ],
    submitLabel: '立即預約',
    actionUrl: 'https://example.com/api/lead',
  });
  const cardSliderWidgetJson = JSON.stringify({
    kind: 'card-slider',
    cardWidth: 340,
    cardHeight: 420,
    cards: [
      { kind: 'media', imageSrc: origin + '/case1.jpg', badgeLeft: 'Central', badgeRight: '影片製作', title: '品牌影片外景 · 中環石板街', ctaLabel: '查看影片製作服務 ↗', href: '/video' },
      { kind: 'media', imageSrc: origin + '/case2.jpg', badgeLeft: 'Tsim Sha Tsui', badgeRight: '造型師', title: '新娘化妝 · 尖沙咀酒店房', ctaLabel: '查看造型師服務 ↗', href: '/styling' },
      { kind: 'cta', title: '想看看你的活動可以怎樣呈現？', ctaLabel: '與我們談談', href: '/contact' },
    ],
    showArrows: true,
  });
  const embedWidgetJson = JSON.stringify({
    kind: 'embed',
    src: 'https://www.google.com/maps/embed?pb=demo',
    title: 'Google Maps',
  });

  const wHeader = makeWEl(
    'header',
    { left: 0, top: 0, width: 390, height: 64 },
    { position: 'fixed', backgroundColor: 'rgb(253, 249, 246)' },
    [makeWEl('button', { left: 334, top: 12, width: 40, height: 40 }, { display: 'inline-flex' }, [], { 'data-readdy-widget': menuWidgetJson })],
  );
  const wHero = makeWEl(
    'section',
    { left: 0, top: 0, width: 390, height: 500 },
    { position: 'relative' },
    [
      makeWEl('div', { left: 0, top: 0, width: 390, height: 500 }, { position: 'absolute' }, [], { 'data-readdy-widget': carouselWidgetJson }),
      makeWEl('div', { left: 300, top: 460, width: 60, height: 12 }, { position: 'absolute' }, [], { 'data-readdy-skip': '1' }),
    ],
  );
  const wFaq = makeWEl(
    'section',
    { left: 0, top: 500, width: 390, height: 420 },
    { display: 'block', padding: '32px 16px' },
    [makeWEl('div', { left: 16, top: 532, width: 358, height: 356 }, {}, [], { 'data-readdy-widget': faqWidgetJson })],
  );
  const wTabs = makeWEl(
    'section',
    { left: 0, top: 920, width: 390, height: 380 },
    { display: 'block', padding: '32px 16px' },
    [makeWEl('div', { left: 16, top: 952, width: 358, height: 316 }, {}, [], { 'data-readdy-widget': tabsWidgetJson })],
  );
  const wMarquee = makeWEl(
    'section',
    { left: 0, top: 1300, width: 390, height: 110 },
    { display: 'block', padding: '16px 0' },
    [makeWEl('div', { left: 0, top: 1316, width: 390, height: 78 }, {}, [], { 'data-readdy-widget': marqueeWidgetJson })],
  );
  const wSwitch = makeWEl(
    'section',
    { left: 0, top: 1410, width: 390, height: 320 },
    { display: 'block', padding: '24px 16px' },
    [makeWEl('div', { left: 16, top: 1434, width: 358, height: 272 }, {}, [], { 'data-readdy-widget': stateSwitchWidgetJson })],
  );
  const wForm = makeWEl(
    'section',
    { left: 0, top: 1730, width: 390, height: 460 },
    { display: 'block', padding: '24px 16px' },
    [makeWEl('form', { left: 16, top: 1754, width: 358, height: 412 }, {}, [], { 'data-readdy-widget': formWidgetJson })],
  );
  const wCardSlider = makeWEl(
    'section',
    { left: 0, top: 2190, width: 390, height: 480 },
    { display: 'block', padding: '24px 16px', backgroundColor: 'rgb(13, 10, 9)' },
    [makeWEl('div', { left: 16, top: 2214, width: 358, height: 432 }, {}, [], { 'data-readdy-widget': cardSliderWidgetJson })],
  );
  const wContactMap = makeWEl(
    'section',
    { left: 0, top: 2670, width: 390, height: 360 },
    { display: 'flex', flexDirection: 'row', gap: '24px', padding: '24px 16px' },
    [
      makeWEl('div', { left: 16, top: 2694, width: 160, height: 312 }, { backgroundColor: 'rgb(245, 240, 235)' }, []),
      makeWEl('iframe', { left: 200, top: 2694, width: 174, height: 312 }, {}, [], { 'data-readdy-widget': embedWidgetJson }),
    ],
  );
  const wRoot = makeWEl('div', { left: 0, top: 0, width: 390, height: 3030 }, {}, [wHeader, wHero, wFaq, wTabs, wMarquee, wSwitch, wForm, wCardSlider, wContactMap]);

  const prevWGlobals = {
    document: (globalThis as Record<string, unknown>).document,
    getComputedStyle: (globalThis as Record<string, unknown>).getComputedStyle,
    Node: (globalThis as Record<string, unknown>).Node,
    Element: (globalThis as Record<string, unknown>).Element,
    HTMLImageElement: (globalThis as Record<string, unknown>).HTMLImageElement,
  };
  class DummyWEl {}
  class DummyWImg extends DummyWEl {}
  const attachW = (el: MockWidgetEl) => {
    Object.setPrototypeOf(el, DummyWEl.prototype);
    el.children.forEach(attachW);
  };
  attachW(wRoot);
  let capturedWidgets: Array<Record<string, unknown>> = [];
  try {
    (globalThis as Record<string, unknown>).Element = DummyWEl;
    (globalThis as Record<string, unknown>).HTMLImageElement = DummyWImg;
    (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
    (globalThis as Record<string, unknown>).getComputedStyle = (el: MockWidgetEl) => ({
      ...el.styleMap,
      getPropertyValue: (k: string) => el.styleMap[k] || '',
    });
    (globalThis as Record<string, unknown>).document = {
      documentElement: { clientWidth: 390, scrollHeight: 920 },
      body: wRoot,
      querySelector: () => wRoot,
      createElement: () => ({ width: 1, height: 1, getContext: () => null }),
      createRange: () => ({ setStart: () => {}, setEnd: () => {}, getClientRects: () => [] }),
    };
    const wCap = await captureVisiblePage(null);
    capturedWidgets = wCap.scenes as Array<Record<string, unknown>>;
    assert.equal(wCap.limitations.length, 0, 'Converted widget buttons do not emit static-control limitations');
    const [capWHeader, capWHero, capWFaq, capWTabs, capWMarquee, capWSwitch, capWForm, capWCardSlider, capWContactMap] = capturedWidgets;
    assert.equal(((capWHeader.children as Array<Record<string, unknown>>)[0]).type, 'widget');
    assert.equal(((capWHero.children as Array<Record<string, unknown>>).length), 1, 'data-readdy-skip static dots are omitted');
    assert.equal(((capWHero.children as Array<Record<string, unknown>>)[0]).type, 'widget');
    const capFaqNode = (capWFaq.children as Array<Record<string, unknown>>)[0];
    assert.equal(capFaqNode.type, 'widget');
    assert.equal((capFaqNode.layout as Record<string, unknown>).height, 'auto');
    const capTabsNode = (capWTabs.children as Array<Record<string, unknown>>)[0];
    assert.equal(capTabsNode.type, 'widget');
    assert.equal((capTabsNode.layout as Record<string, unknown>).height, 'auto');
    assert.equal(capTabsNode.name, 'Interactive Tabs');
    const capMarqueeNode = (capWMarquee.children as Array<Record<string, unknown>>)[0];
    assert.equal(capMarqueeNode.type, 'widget');
    assert.equal(capMarqueeNode.name, 'Infinite Marquee');
    const capSwitchNode = (capWSwitch.children as Array<Record<string, unknown>>)[0];
    assert.equal(capSwitchNode.type, 'widget');
    assert.equal((capSwitchNode.layout as Record<string, unknown>).height, 'auto');
    assert.equal(capSwitchNode.name, 'Interactive Switcher');
    const capFormNode = (capWForm.children as Array<Record<string, unknown>>)[0];
    assert.equal(capFormNode.type, 'widget');
    assert.equal((capFormNode.layout as Record<string, unknown>).height, 'auto');
    assert.equal(capFormNode.name, 'Interactive Form');
    const capSliderNode = (capWCardSlider.children as Array<Record<string, unknown>>)[0];
    assert.equal(capSliderNode.type, 'widget');
    assert.equal((capSliderNode.layout as Record<string, unknown>).height, 'auto');
    assert.equal(capSliderNode.name, 'Card Slider');
    const capEmbedNode = (capWContactMap.children as Array<Record<string, unknown>>)[1];
    assert.equal(capEmbedNode.type, 'widget');
    assert.equal(capEmbedNode.name, 'Google Maps');
    assert.equal((capEmbedNode.layout as Record<string, unknown>).width, '1fr', 'Horizontal stack widget uses 1fr width instead of overflowing 100%');
  } finally {
    for (const [k, v] of Object.entries(prevWGlobals)) {
      if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
      else (globalThis as Record<string, unknown>)[k] = v;
    }
  }

  // Test buildRenderedOps + collectCodeComponents + buildFramerProgram with ComponentInstanceNode
  const [capWHeader, capWHero, capWFaq, capWTabs, capWMarquee, capWSwitch, capWForm, capWCardSlider, capWContactMap] = capturedWidgets;
  const desktopNoMenuHeader = {
    id: 'dom-0',
    type: 'section',
    htmlTag: 'header',
    layout: { position: 'fixed', width: '100%', height: '80px', left: '0px', top: '0px' },
    children: [],
  };
  const headerWidgetOps = buildRenderedOps({
    id: 'dom-0',
    renderedScenes: { desktop: desktopNoMenuHeader, phone: capWHeader },
  });
  const menuOp = headerWidgetOps.find((op: { op: string }) => op.op === 'widget');
  assert.ok(menuOp, 'Phone-only mobile menu emits widget op');
  assert.equal(menuOp.attrs.visible, false, 'Mobile menu hidden on desktop');
  assert.equal(menuOp.responsive.phone.visible, true, 'Mobile menu visible on phone');

  const heroWidgetOps = buildRenderedOps({ id: 'dom-1', renderedScenes: { desktop: capWHero, phone: capWHero } });
  const faqWidgetOps = buildRenderedOps({ id: 'dom-2', renderedScenes: { desktop: capWFaq, phone: capWFaq } });
  const tabsWidgetOps = buildRenderedOps({ id: 'dom-3', renderedScenes: { desktop: capWTabs, phone: capWTabs } });
  const marqueeWidgetOps = buildRenderedOps({ id: 'dom-4', renderedScenes: { desktop: capWMarquee, phone: capWMarquee } });
  const switchWidgetOps = buildRenderedOps({ id: 'dom-5', renderedScenes: { desktop: capWSwitch, phone: capWSwitch } });
  const formWidgetOps = buildRenderedOps({ id: 'dom-6', renderedScenes: { desktop: capWForm, phone: capWForm } });
  const sliderWidgetOps = buildRenderedOps({ id: 'dom-7', renderedScenes: { desktop: capWCardSlider, phone: capWCardSlider } });
  const embedWidgetOps = buildRenderedOps({ id: 'dom-8', renderedScenes: { desktop: capWContactMap, phone: capWContactMap } });
  const allWidgetOps = [...headerWidgetOps, ...heroWidgetOps, ...faqWidgetOps, ...tabsWidgetOps, ...marqueeWidgetOps, ...switchWidgetOps, ...formWidgetOps, ...sliderWidgetOps, ...embedWidgetOps];
  const codeBundle = collectCodeComponents(allWidgetOps);
  assert.deepEqual(
    Object.keys(codeBundle || {}).sort(),
    ['accordion', 'card-slider', 'carousel', 'embed', 'form', 'marquee', 'mobile-menu', 'state-switch', 'tabs'],
  );

  const createdFiles: string[] = [];
  const insertedNodes: Array<{ type: string; id: string; attrs: Record<string, unknown> }> = [];
  const wBpDesktop = { id: 'wbp-d', name: 'Desktop', type: 'FrameNode', layout: 'stack', width: '1440px', children: [] as Array<{ id: string; elementId: string }> };
  const wBpTablet = { id: 'wbp-t', name: 'Tablet', type: 'FrameNode', width: '834px', left: '1520px' };
  const wBpPhone = { id: 'wbp-p', name: 'Phone', type: 'FrameNode', width: '390px', left: '2434px' };
  const wPage = { id: 'wpg', path: '/widgets', type: 'WebPageNode', children: [wBpDesktop, wBpTablet, wBpPhone] };
  const wNodeMap = new Map<string, Record<string, unknown>>([['wpg', wPage], ['wbp-d', wBpDesktop]]);
  const makeMockWidgetApi = (canManageCodeFiles: boolean) => ({
    getCapabilities: async () => ({ canManageCodeFiles }),
    components: { list: async () => ({ project: { canvas: [], code: {} }, external: [], additional: [] }) },
    files: {
      create: async (filePath: string) => {
        createdFiles.push(filePath);
        const id = 'code_' + filePath.replace(/\W+/g, '_');
        return { components: [{ id, displayName: filePath, type: 'component' }], diagnostics: [] };
      },
      write: async (filePath: string) => {
        const id = 'code_' + filePath.replace(/\W+/g, '_');
        return { components: [{ id, displayName: filePath, type: 'component' }], diagnostics: [] };
      },
    },
    controls: {
      components: async (ids: string[]) => Object.fromEntries(ids.map((id) => {
        if (id.includes('ReaddyAccordion')) {
          return [id, { controls: { ctrl_items: { id: 'ctrl_items', title: 'Items JSON' }, ctrl_open: { id: 'ctrl_open', title: 'Default Open' } } }];
        }
        if (id.includes('ReaddyCarousel')) {
          return [id, { controls: { ctrl_slides: { id: 'ctrl_slides', title: 'Slides JSON' }, ctrl_auto: { id: 'ctrl_auto', title: 'Autoplay' } } }];
        }
        if (id.includes('ReaddyTabs')) {
          return [id, { controls: { ctrl_tabs: { id: 'ctrl_tabs', title: 'Tabs JSON' }, ctrl_layout: { id: 'ctrl_layout', title: 'Layout' } } }];
        }
        if (id.includes('ReaddyMarquee')) {
          return [id, { controls: { ctrl_m_items: { id: 'ctrl_m_items', title: 'Items JSON' }, ctrl_speed: { id: 'ctrl_speed', title: 'Speed (sec)' } } }];
        }
        if (id.includes('ReaddyStateSwitch')) {
          return [id, { controls: { ctrl_states: { id: 'ctrl_states', title: 'States JSON' }, ctrl_trig_bg: { id: 'ctrl_trig_bg', title: 'Active Trigger Background' } } }];
        }
        if (id.includes('ReaddyForm')) {
          return [id, { controls: { ctrl_fields: { id: 'ctrl_fields', title: 'Fields JSON' }, ctrl_submit: { id: 'ctrl_submit', title: 'Submit Label' }, ctrl_action: { id: 'ctrl_action', title: 'Webhook / Action URL' }, ctrl_cols: { id: 'ctrl_cols', title: 'Columns' } } }];
        }
        if (id.includes('ReaddyCardSlider')) {
          return [id, { controls: { ctrl_cards: { id: 'ctrl_cards', title: 'Cards JSON' }, ctrl_arrows: { id: 'ctrl_arrows', title: 'Show Arrows' } } }];
        }
        if (id.includes('ReaddyEmbed')) {
          return [id, { controls: { ctrl_src: { id: 'ctrl_src', title: 'Embed URL' }, ctrl_title: { id: 'ctrl_title', title: 'Title' } } }];
        }
        return [id, { controls: { ctrl_links: { id: 'ctrl_links', title: 'Links JSON' }, ctrl_cta: { id: 'ctrl_cta', title: 'CTA Label' } } }];
      })),
    },
    tree: {
      get: (id: string) => wNodeMap.get(id),
      getNodesOfTypes: () => [wPage],
      insert: (type: string, id: string, attrs: Record<string, unknown>) => {
        insertedNodes.push({ type, id, attrs });
        const n = { id, type, ...attrs, children: [] };
        wNodeMap.set(id, n);
        const p = wNodeMap.get(String(attrs.parent || '')) as { children?: Array<{ id: string; elementId: string }> } | undefined;
        if (p && Array.isArray(p.children)) p.children.push({ id, elementId: String(attrs.elementId || '') });
        return n;
      },
      remove: () => {},
      setParent: () => {},
      patch: (id: string, attrs: Record<string, unknown>) => {
        const existing = wNodeMap.get(id);
        if (existing) Object.assign(existing, attrs);
      },
      assetReference: async (u: string) => ({ url: u }),
    },
  });

  const widgetProgram = buildFramerProgram({
    stamp: 'wtest',
    pagePath: '/widgets',
    pageTitle: 'Widgets',
    pageNodeId: 'wpg',
    desktopWidth: '1440px',
    rendered: true,
    flowRoots: true,
    codeComponents: codeBundle,
    controlTitles: WIDGET_CONTROL_TITLES,
    pageGeometry: { desktop: { height: 3030 }, tablet: { height: 3030 }, phone: { height: 3030 } },
    sections: [
      { marker: 'readdy-dom-0', ops: headerWidgetOps },
      { marker: 'readdy-dom-1', ops: heroWidgetOps },
      { marker: 'readdy-dom-2', ops: faqWidgetOps },
      { marker: 'readdy-dom-3', ops: tabsWidgetOps },
      { marker: 'readdy-dom-4', ops: marqueeWidgetOps },
      { marker: 'readdy-dom-5', ops: switchWidgetOps },
      { marker: 'readdy-dom-6', ops: formWidgetOps },
      { marker: 'readdy-dom-7', ops: sliderWidgetOps },
      { marker: 'readdy-dom-8', ops: embedWidgetOps },
    ],
    expectedMarkers: ['readdy-dom-0', 'readdy-dom-1', 'readdy-dom-2', 'readdy-dom-3', 'readdy-dom-4', 'readdy-dom-5', 'readdy-dom-6', 'readdy-dom-7', 'readdy-dom-8'],
  });
  assert.match(widgetProgram, /const titleMap = spec\.controlTitles \|\| \{\};/, 'Generated program resolves control titles dynamically');
  const widgetRes = await new Function('api', `return (async () => { ${widgetProgram} })();`)(makeMockWidgetApi(true));
  assert.deepEqual(widgetRes.missingMarkers, []);
  assert.deepEqual(
    createdFiles.sort(),
    ['ReaddyAccordion.tsx', 'ReaddyCardSlider.tsx', 'ReaddyCarousel.tsx', 'ReaddyEmbed.tsx', 'ReaddyForm.tsx', 'ReaddyMarquee.tsx', 'ReaddyMobileMenu.tsx', 'ReaddyStateSwitch.tsx', 'ReaddyTabs.tsx'],
  );
  const instances = insertedNodes.filter((n) => n.type === 'ComponentInstanceNode');
  assert.equal(instances.length, 9, 'All 9 interactive widgets insert as ComponentInstanceNode');
  const faqInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyAccordion'));
  assert.ok(faqInstance, 'Accordion ComponentInstanceNode inserted');
  assert.ok(typeof faqInstance!.attrs.$control__ctrl_items === 'string' && String(faqInstance!.attrs.$control__ctrl_items).includes('最少要幾耐前預約？'));
  assert.equal(faqInstance!.attrs.$control__ctrl_open, 0);
  assert.equal(faqInstance!.attrs.itemsJson, undefined, 'Raw prop names must not be written instead of $control__<id>');

  const carouselInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyCarousel'));
  assert.ok(carouselInstance && String(carouselInstance.attrs.$control__ctrl_slides).includes('/s2.jpg'));
  const menuInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyMobileMenu'));
  assert.ok(menuInstance && String(menuInstance.attrs.$control__ctrl_links).includes('/about'));
  const tabsInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyTabs'));
  assert.ok(tabsInstance && String(tabsInstance.attrs.$control__ctrl_tabs).includes('Runway & editorial models'));
  assert.equal(tabsInstance!.attrs.$control__ctrl_layout, 'horizontal');
  const marqueeInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyMarquee'));
  assert.ok(marqueeInstance && String(marqueeInstance.attrs.$control__ctrl_m_items).includes('Brand C'));
  assert.equal(marqueeInstance!.attrs.$control__ctrl_speed, 24);
  const switchInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyStateSwitch'));
  assert.ok(switchInstance && String(switchInstance.attrs.$control__ctrl_states).includes('$890 / yr'));
  assert.equal(switchInstance!.attrs.$control__ctrl_trig_bg, '#2d2725');
  const formInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyForm'));
  assert.ok(formInstance && String(formInstance.attrs.$control__ctrl_fields).includes('"service"'));
  assert.equal(formInstance!.attrs.$control__ctrl_submit, '立即預約');
  assert.equal(formInstance!.attrs.$control__ctrl_action, 'https://example.com/api/lead');
  assert.equal(formInstance!.attrs.$control__ctrl_cols, 2);
  const sliderInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyCardSlider'));
  assert.ok(sliderInstance && String(sliderInstance.attrs.$control__ctrl_cards).includes('想看看你的活動可以怎樣呈現？'));
  assert.equal(sliderInstance!.attrs.$control__ctrl_arrows, true);
  const embedInstance = instances.find((n) => String(n.attrs.component).includes('ReaddyEmbed'));
  assert.equal(embedInstance?.attrs.$control__ctrl_src, 'https://www.google.com/maps/embed?pb=demo');
  assert.equal(embedInstance?.attrs.$control__ctrl_title, 'Google Maps');

  // Verify nav-dropdown itemsJson normalizes internal links (strips trailing slash & matches pageByPath casing)
  const navDropdownOps = buildRenderedOps({
    id: 'dom-nav-dd',
    renderedScenes: {
      desktop: {
        id: 'dom-nav-dd',
        type: 'section',
        htmlTag: 'header',
        layout: { position: 'fixed', width: '100%', height: '80px', left: '0px', top: '0px' },
        children: [{
          id: 'dd-1',
          type: 'widget',
          name: 'Nav Dropdown',
          layout: { position: 'relative', width: 120, height: 40 },
          widget: {
            kind: 'nav-dropdown',
            label: '辦公室設計',
            items: [
              { label: '商業室內設計', href: '/Design-Center/Commercial-Interior-Design/' },
              { label: '企業品牌升級', href: '/design-center/enterprise-brand-upgrade/' },
              { label: '外部報價', href: 'https://example.com/quote/' },
            ],
          },
        }],
      },
      phone: desktopNoMenuHeader,
    },
  });
  const navTargetPages = [
    wPage,
    { id: 'pg-commercial', path: '/design-center/commercial-interior-design', type: 'WebPageNode', children: [] },
  ];
  const navDropdownProgram = buildFramerProgram({
    stamp: 'ndtest',
    pagePath: '/widgets',
    pageTitle: 'Widgets',
    pageNodeId: 'wpg',
    desktopWidth: '1440px',
    rendered: true,
    flowRoots: true,
    codeComponents: collectCodeComponents(navDropdownOps),
    controlTitles: WIDGET_CONTROL_TITLES,
    pageGeometry: { desktop: { height: 800 }, tablet: { height: 800 }, phone: { height: 800 } },
    sections: [{ marker: 'readdy-dom-nav-dd', ops: navDropdownOps }],
    expectedMarkers: ['readdy-dom-nav-dd'],
  });
  insertedNodes.length = 0;
  const navMockApi = {
    ...makeMockWidgetApi(true),
    controls: {
      components: async (ids: string[]) => Object.fromEntries(ids.map((id) => [
        id,
        { controls: { ctrl_dd_items: { id: 'ctrl_dd_items', title: 'Menu Items JSON' }, ctrl_dd_label: { id: 'ctrl_dd_label', title: 'Menu Label' } } },
      ])),
    },
    tree: {
      ...makeMockWidgetApi(true).tree,
      getNodesOfTypes: () => navTargetPages,
    },
  };
  await new Function('api', `return (async () => { ${navDropdownProgram} })();`)(navMockApi);
  const ddInstance = insertedNodes.find((n) => String(n.attrs.component).includes('ReaddyNavDropdown'));
  assert.ok(ddInstance, 'ReaddyNavDropdown ComponentInstanceNode inserted');
  const parsedDdItems = JSON.parse(String(ddInstance!.attrs.$control__ctrl_dd_items || '[]')) as Array<{ label: string; href: string }>;
  assert.deepEqual(parsedDdItems, [
    { label: '商業室內設計', href: '/design-center/commercial-interior-design' },
    { label: '企業品牌升級', href: '/design-center/enterprise-brand-upgrade' },
    { label: '外部報價', href: 'https://example.com/quote/' },
  ]);

  // Verify existing unchanged Code Components (api.files.write throws "matches the current source; nothing changed") still insert as ComponentInstanceNode
  insertedNodes.length = 0;
  const existingCatalogApi = {
    ...makeMockWidgetApi(true),
    components: {
      list: async () => ({
        project: {
          canvas: [],
          code: Object.fromEntries(
            Object.values(CODE_COMPONENTS).map((b) => [
              b.filePath,
              [{ id: 'code_' + b.filePath.replace(/\W+/g, '_'), displayName: b.filePath, type: 'component' }],
            ]),
          ),
        },
        external: [],
        additional: [],
      }),
    },
    files: {
      create: async (filePath: string) => {
        throw new Error('Should not call files.create when file already exists: ' + filePath);
      },
      write: async (filePath: string) => {
        throw new Error(`AgentScriptApiError: api.files.write for ${filePath} matches the current source; nothing changed.`);
      },
    },
  };
  const unchangedRes = await new Function('api', `return (async () => { ${widgetProgram} })();`)(existingCatalogApi);
  assert.deepEqual(unchangedRes.missingMarkers, []);
  const unchangedInstances = insertedNodes.filter((n) => n.type === 'ComponentInstanceNode');
  assert.equal(unchangedInstances.length, 9, 'Existing unchanged Code Components still insert as ComponentInstanceNode');
  assert.equal(
    (unchangedRes.warnings as string[]).some((w) => w.includes('Code Component 寫入失敗') || w.includes('預留框')),
    false,
    'No failure or placeholder warnings emitted when files.write reports nothing changed',
  );

  // Verify $control__-prefixed keys do not double-prefix and empty-controls + insert-drop triggers tree.patch fallback
  insertedNodes.length = 0;
  const prefixedControlsApi = {
    ...makeMockWidgetApi(true),
    controls: {
      components: async (ids: string[]) => Object.fromEntries(ids.map((id) => {
        if (id.includes('ReaddyCarousel')) {
          return [id, { controls: { $control__slidesJson: { id: '$control__slidesJson', title: 'Slides JSON' } } }];
        }
        if (id.includes('ReaddyCardSlider')) {
          return [id, { controls: { $control__cardsJson: { id: '$control__cardsJson', title: 'Cards JSON' } } }];
        }
        return [id, { controls: {} }];
      })),
    },
    tree: {
      ...makeMockWidgetApi(true).tree,
      insert: (type: string, id: string, attrs: Record<string, unknown>) => {
        const n = { id, type, parent: attrs.parent, component: attrs.component, children: [] } as Record<string, unknown>;
        insertedNodes.push({ type, id, attrs });
        wNodeMap.set(id, n);
        const p = wNodeMap.get(String(attrs.parent || '')) as { children?: Array<{ id: string; elementId: string }> } | undefined;
        if (p && Array.isArray(p.children)) p.children.push({ id, elementId: String(attrs.elementId || '') });
        return n;
      },
    },
  };
  const fallbackRes = await new Function('api', `return (async () => { ${widgetProgram} })();`)(prefixedControlsApi);
  assert.deepEqual(fallbackRes.missingMarkers, []);
  const patchedNodes = insertedNodes
    .filter((n) => n.type === 'ComponentInstanceNode')
    .map((n) => wNodeMap.get(n.id)!)
    .filter(Boolean);
  const patchedHero = patchedNodes.find((n) => String(n.component).includes('ReaddyCarousel'));
  assert.ok(patchedHero && typeof patchedHero.$control__slidesJson === 'string' && String(patchedHero.$control__slidesJson).includes('/s2.jpg'), 'Prefixed control avoids double-$control__ and patches when insert drops it');
  assert.equal(patchedHero!['$control__$control__slidesJson'], undefined, 'Must never emit double $control__$control__ prefix');
  const patchedSlider = patchedNodes.find((n) => String(n.component).includes('ReaddyCardSlider'));
  assert.ok(patchedSlider && typeof patchedSlider.$control__cardsJson === 'string' && String(patchedSlider.$control__cardsJson).includes('想看看你的活動可以怎樣呈現？'), 'Post-insert tree.patch applies cardsJson when controls lookup returned empty');
  const patchedFaq = patchedNodes.find((n) => String(n.component).includes('ReaddyAccordion'));
  assert.ok(patchedFaq && typeof patchedFaq.$control__itemsJson === 'string' && String(patchedFaq.$control__itemsJson).includes('最少要幾耐前預約？'), 'Empty controls lookup falls back to $control__<propName> via tree.patch');

  // Verify graceful fallback when canManageCodeFiles is false
  insertedNodes.length = 0;
  const noCodeRes = await new Function('api', `return (async () => { ${widgetProgram} })();`)(makeMockWidgetApi(false));
  assert.equal(insertedNodes.some((n) => n.type === 'ComponentInstanceNode'), false);
  assert.ok((noCodeRes.warnings as string[]).some((w) => w.includes('Code Components')));
}

// --- Regressions for horizontal inline headings, paragraph lineHeight/merging, merged width, and empty-stack guards ---
{
  type TextMockEl = {
    tagName: string;
    styleMap: Record<string, string>;
    rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
    children: TextMockEl[];
    childNodes: Array<TextMockEl | { nodeType: number; textContent: string }>;
    textContent: string;
    matches: (sel: string) => boolean;
    closest: () => null;
    querySelector: (sel: string) => TextMockEl | null;
    querySelectorAll: (sel: string) => TextMockEl[];
    getAttribute: (attr: string) => string | null;
    getBoundingClientRect: () => TextMockEl['rect'];
  };
  class RegMockElement {}
  const makeRegEl = (
    tag: string,
    rect: { left: number; top: number; width: number; height: number },
    styleOverrides: Record<string, string>,
    children: Array<TextMockEl | { nodeType: number; textContent: string }> = [],
    attrs: Record<string, string> = {},
  ): TextMockEl => {
    const elChildren = children.filter((c): c is TextMockEl => !('nodeType' in c));
    const computeText = (nodes: Array<TextMockEl | { nodeType: number; textContent: string }>): string =>
      nodes.map((n) => ('nodeType' in n ? n.textContent : n.textContent)).join('');
    const el: TextMockEl = {
      tagName: tag.toUpperCase(),
      styleMap: {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        position: 'static',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        backgroundImage: 'none',
        boxShadow: 'none',
        borderRadius: '0px',
        borderWidth: '0px',
        borderTopWidth: '0px',
        borderRightWidth: '0px',
        borderBottomWidth: '0px',
        borderLeftWidth: '0px',
        padding: '0px',
        paddingTop: '0px',
        paddingRight: '0px',
        paddingBottom: '0px',
        paddingLeft: '0px',
        margin: '0px',
        maxWidth: 'none',
        minHeight: '0px',
        overflow: 'visible',
        color: 'rgb(24, 24, 24)',
        fontFamily: 'Noto Serif TC',
        fontSize: '16px',
        fontWeight: '400',
        lineHeight: '24px',
        letterSpacing: '0px',
        textAlign: 'left',
        textTransform: 'none',
        flexGrow: '0',
        ...styleOverrides,
      },
      rect: { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height },
      children: elChildren,
      childNodes: children,
      textContent: computeText(children),
      matches: (sel: string) => sel.split(',').some((part) => {
        const clean = part.trim().toLowerCase();
        if (clean === 'a[href]') return tag.toLowerCase() === 'a' && Boolean(attrs.href);
        return clean === tag.toLowerCase();
      }),
      closest: () => null,
      querySelector(sel: string) {
        for (const kid of this.children) {
          if (kid.matches(sel)) return kid;
          const deep = kid.querySelector(sel);
          if (deep) return deep;
        }
        return null;
      },
      querySelectorAll(sel: string) {
        const out: TextMockEl[] = [];
        for (const kid of this.children) {
          if (sel === '*' || kid.matches(sel)) out.push(kid);
          out.push(...kid.querySelectorAll(sel));
        }
        return out;
      },
      getAttribute: (attr: string) => attrs[attr] ?? null,
      getBoundingClientRect() { return this.rect; },
    };
    Object.setPrototypeOf(el, RegMockElement.prototype);
    return el;
  };
  const txt = (textContent: string) => ({ nodeType: 3, textContent });

  const runCaptureWithRoot = async (
    appRoot: TextMockEl,
    rangeRects: Array<{ left: number; top: number; right: number; bottom: number; width: number; height: number }> = [],
  ) => {
    const previous = {
      document: (globalThis as Record<string, unknown>).document,
      getComputedStyle: (globalThis as Record<string, unknown>).getComputedStyle,
      Node: (globalThis as Record<string, unknown>).Node,
      Element: (globalThis as Record<string, unknown>).Element,
      HTMLImageElement: (globalThis as Record<string, unknown>).HTMLImageElement,
      Image: (globalThis as Record<string, unknown>).Image,
    };
    try {
      (globalThis as Record<string, unknown>).Element = RegMockElement;
      (globalThis as Record<string, unknown>).HTMLImageElement = class extends RegMockElement {};
      (globalThis as Record<string, unknown>).Image = class {
        naturalWidth = 2400;
        naturalHeight = 800;
        async decode() {}
      };
      (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
      (globalThis as Record<string, unknown>).getComputedStyle = (el: TextMockEl) => el.styleMap;
      (globalThis as Record<string, unknown>).document = {
        documentElement: { clientWidth: 1440, scrollHeight: 800 },
        body: appRoot,
        querySelector: () => appRoot,
        createElement: () => ({ width: 1, height: 1, getContext: () => null }),
        createRange: () => ({
          setStart: () => {},
          setEnd: () => {},
          getClientRects: () => rangeRects,
        }),
      };
      return await captureVisiblePage(null);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
        else (globalThis as Record<string, unknown>)[key] = value;
      }
    }
  };

  {
    const banner = makeRegEl('section', { left: 0, top: 0, width: 1440, height: 600 }, {
      backgroundImage: 'url("https://cdn.example/bridal.jpg")',
      backgroundSize: 'cover',
      backgroundPosition: '100% 0%',
      backgroundRepeat: 'no-repeat',
      backgroundBlendMode: 'normal',
      backgroundAttachment: 'scroll',
    }, [txt('婚前肌膚管理')]);
    const app = makeRegEl('main', { left: 0, top: 0, width: 1440, height: 600 }, {}, [banner]);
    const captured = await runCaptureWithRoot(app);
    const ops = buildRenderedOps({ id: 'bridal-hero', renderedScenes: { desktop: captured.scenes[0] } }, false, {
      desktop: '1440px', tablet: '834px', phone: '390px',
    });
    const backdrop = ops.find((op: { attrs: { name: string } }) => op.attrs.name === 'Background');
    const image = ops.find((op: { backgroundUrl?: string }) => op.backgroundUrl === 'https://cdn.example/bridal.jpg');
    assert.ok(backdrop && image);
    assert.equal(backdrop.parent, ops[0].id, 'The background stays outside the content stage');
    assert.equal(backdrop.attrs.width, '100%');
    assert.equal(backdrop.attrs.height, '100%');
    assert.equal(image.parent, backdrop.id);
    assert.equal(image.attrs.width, '100%', 'A horizontally cropped source remains full-width');
    assert.equal(image.attrs.height, '100%');
    assert.equal(image.attrs.left, '0px');
    assert.equal(image.attrs.fillImagePositionX, 'right');
    assert.equal(image.attrs.fillImagePositionY, 'top');
  }

  // 1. Horizontal <h3> with Chinese title + English subtitle spans inside a vertical card item:
  //    Must keep relative auto-width text children inside the horizontal stack (never empty 100px stack)
  //    and align-items: baseline maps to 'end'.
  {
    const zhSpan = makeRegEl(
      'span',
      { left: 100, top: 40, width: 72, height: 28 },
      { display: 'inline', fontSize: '18px', lineHeight: '28px', color: 'rgb(28, 25, 23)' },
      [txt('才藝表演')],
    );
    const enSpan = makeRegEl(
      'span',
      { left: 182, top: 50, width: 68, height: 14 },
      { display: 'inline', fontSize: '10px', lineHeight: '14px', color: 'rgb(140, 130, 120)' },
      [txt('PERFORMER')],
    );
    const headingRow = makeRegEl(
      'h3',
      { left: 100, top: 40, width: 520, height: 28 },
      { display: 'flex', flexDirection: 'row', alignItems: 'baseline', gap: '10px', fontSize: '18px', lineHeight: '28px' },
      [zhSpan, enSpan],
    );
    const descP = makeRegEl(
      'p',
      { left: 100, top: 76, width: 520, height: 22 },
      { display: 'block', fontSize: '14px', lineHeight: '22px', color: 'rgb(87, 83, 78)' },
      [txt('樂隊、舞蹈、魔術、中樂、舞獅及互動表演，為晚宴和活動帶動氣氛。')],
    );
    const itemCol = makeRegEl(
      'div',
      { left: 100, top: 40, width: 520, height: 58 },
      { display: 'flex', flexDirection: 'column', gap: '8px' },
      [headingRow, descP],
    );
    const appRoot = makeRegEl('div', { left: 0, top: 0, width: 1440, height: 400 }, {}, [itemCol], { id: 'root' });
    const captured = await runCaptureWithRoot(appRoot);
    const colNode = (captured.scenes as Array<Record<string, unknown>>)[0];
    const colKids = colNode.children as Array<Record<string, unknown>>;
    assert.equal(colKids.length, 2, 'Card item column keeps heading row and description separate');
    const h3Node = colKids[0];
    const h3Layout = h3Node.layout as Record<string, unknown>;
    assert.equal(h3Layout.mode, 'stack');
    assert.equal(h3Layout.direction, 'horizontal');
    assert.equal(h3Layout.align, 'end', 'align-items: baseline on horizontal flex row maps to end');
    assert.equal(h3Layout.height, 'auto');
    const h3Kids = h3Node.children as Array<{ type: string; text: string; layout: Record<string, unknown>; style: Record<string, unknown> }>;
    assert.equal(h3Kids.length, 2);
    assert.equal(h3Kids[0].text, '才藝表演');
    assert.equal(h3Kids[0].layout.position, 'relative', 'Horizontal stack text child must stay in-flow (relative), not absolute');
    assert.equal(h3Kids[0].layout.width, 'auto', 'Single-line narrow span in horizontal stack uses width: auto to prevent wrapping');
    assert.equal(h3Kids[0].style.lineHeight, '28px');
    assert.equal(h3Kids[1].text, 'PERFORMER');
    assert.equal(h3Kids[1].layout.position, 'relative');
    assert.equal(h3Kids[1].layout.width, 'auto');
    assert.equal(h3Kids[1].style.lineHeight, '14px');
    const descNode = colKids[1] as { type: string; text: string; layout: Record<string, unknown>; style: Record<string, unknown> };
    assert.equal(descNode.type, 'text');
    assert.equal(descNode.layout.position, 'relative');
    assert.equal(descNode.style.lineHeight, '22px');

    const ops = buildRenderedOps({ id: 'talent-item', renderedScenes: { desktop: colNode, tablet: colNode, phone: colNode } });
    const h3Op = ops.find((op: { attrs: { name?: string } }) => op.attrs.name === 'h3');
    assert.ok(h3Op);
    assert.equal(h3Op.attrs.layout, 'stack');
    assert.equal(h3Op.attrs.stackDirection, 'horizontal');
    assert.equal(h3Op.attrs.stackAlignment, 'end');
    const zhOp = ops.find((op: { attrs: { text?: string } }) => op.attrs.text === '才藝表演');
    const enOp = ops.find((op: { attrs: { text?: string } }) => op.attrs.text === 'PERFORMER');
    assert.equal(zhOp.attrs.position, 'relative');
    assert.equal(zhOp.attrs.width, 'auto');
    assert.equal(enOp.attrs.position, 'relative');
    assert.equal(enOp.attrs.width, 'auto');
  }

  // 2. Two stacked multi-line paragraphs must NOT merge or overwrite CSS lineHeight with inter-paragraph stride.
  {
    const p1 = makeRegEl(
      'p',
      { left: 40, top: 20, width: 420, height: 48 },
      { display: 'block', fontSize: '16px', lineHeight: '24px' },
      [txt('第一段介紹文字包含兩行內容，行高為二十四像素。')],
    );
    const p2 = makeRegEl(
      'p',
      { left: 40, top: 84, width: 420, height: 48 },
      { display: 'block', fontSize: '16px', lineHeight: '24px' },
      [txt('第二段介紹文字同樣包含兩行內容，與第一段相隔十六像素。')],
    );
    // 2a. Inside vertical flex stack
    const stackWrap = makeRegEl(
      'div',
      { left: 40, top: 20, width: 420, height: 112 },
      { display: 'flex', flexDirection: 'column', gap: '16px' },
      [p1, p2],
    );
    const capStack = await runCaptureWithRoot(
      makeRegEl('div', { left: 0, top: 0, width: 1440, height: 400 }, {}, [stackWrap], { id: 'root' }),
    );
    const stackKids = ((capStack.scenes as Array<{ children?: Array<{ text?: string; style?: { lineHeight?: string } }> }>)[0].children || []);
    assert.equal(stackKids.length, 2, 'Vertical stack keeps separate paragraphs instead of collapsing stack gap');
    assert.equal(stackKids[0].style?.lineHeight, '24px');
    assert.equal(stackKids[1].style?.lineHeight, '24px');

    // 2b. Inside non-stack container (overlapping decorative overlay forces non-stack or irregular block)
    const p1Block = makeRegEl(
      'p',
      { left: 40, top: 20, width: 420, height: 48 },
      { display: 'block', fontSize: '16px', lineHeight: '24px' },
      [txt('第一段介紹文字包含兩行內容，行高為二十四像素。')],
    );
    const p2Block = makeRegEl(
      'p',
      { left: 40, top: 84, width: 420, height: 48 },
      { display: 'block', fontSize: '16px', lineHeight: '24px' },
      [txt('第二段介紹文字同樣包含兩行內容，與第一段相隔十六像素。')],
    );
    const sideBadge = makeRegEl(
      'span',
      { left: 470, top: 20, width: 60, height: 24 },
      { display: 'inline-block', backgroundColor: 'rgb(254, 243, 199)', padding: '2px 8px', fontSize: '12px', lineHeight: '16px' },
      [txt('NEW')],
    );
    const blockWrap = makeRegEl(
      'div',
      { left: 20, top: 10, width: 540, height: 140 },
      { display: 'block' },
      [p1Block, sideBadge, p2Block],
    );
    const capBlock = await runCaptureWithRoot(
      makeRegEl('div', { left: 0, top: 0, width: 1440, height: 400 }, {}, [blockWrap], { id: 'root' }),
    );
    const blockKids = ((capBlock.scenes as Array<{ children?: Array<{ type?: string; text?: string; layout?: Record<string, unknown>; style?: Record<string, unknown> }> }>)[0].children || []);
    const blockTexts = blockKids.filter((c) => c.type === 'text');
    assert.equal(blockTexts.length, 2, 'Separate paragraphs with 16px margin stay separate in non-stack container');
    assert.equal(blockTexts[0].style?.lineHeight, '24px', 'Explicit CSS lineHeight must never be overwritten by 64px paragraph stride');
    assert.equal(blockTexts[1].style?.lineHeight, '24px');
    const pillFrame = blockKids.find((c) => c.type === 'stack');
    assert.ok(pillFrame && pillFrame.style?.background, 'Styled pill badge is preserved as a frame rather than stripped by plainTextElement');
  }

  // 3. Merged horizontal spans compute full row span + buffer (not max single-piece width) & preserve <br> / skip hidden.
  {
    const s1 = makeRegEl('span', { left: 25, top: 40, width: 72, height: 20 }, { display: 'inline', fontSize: '16px', lineHeight: '24px' }, [txt('玻璃會議室')]);
    const s2 = makeRegEl('span', { left: 105, top: 40, width: 80, height: 20 }, { display: 'inline', fontSize: '16px', lineHeight: '24px' }, [txt('尖沙咀')]);
    const hiddenSpan = makeRegEl('span', { left: 190, top: 40, width: 40, height: 20 }, { display: 'none', fontSize: '16px', lineHeight: '24px' }, [txt('隱藏文字')]);
    const brEl = makeRegEl('br', { left: 0, top: 0, width: 0, height: 0 }, { display: 'inline' }, []);
    const multiLineP = makeRegEl('p', { left: 25, top: 96, width: 180, height: 48 }, { display: 'block', fontSize: '20px', lineHeight: '24px' }, [txt('第一行'), brEl, txt('第二行')]);
    const boxWrap = makeRegEl('div', { left: 20, top: 20, width: 400, height: 180 }, { display: 'block' }, [s1, s2, hiddenSpan, multiLineP]);
    const capMerged = await runCaptureWithRoot(
      makeRegEl('div', { left: 0, top: 0, width: 1440, height: 400 }, {}, [boxWrap], { id: 'root' }),
    );
    const mergedTexts = ((capMerged.scenes as Array<{ children?: Array<{ type?: string; text?: string; layout?: { width?: string } }> }>)[0].children || []).filter((c) => c.type === 'text');
    assert.equal(mergedTexts.length, 2);
    assert.equal(mergedTexts[0].text, '玻璃會議室 尖沙咀', 'Hidden span is excluded from merged text');
    assert.ok(
      Number.parseFloat(String(mergedTexts[0].layout?.width || '0')) >= 168,
      `Merged same-row width must cover full row span (160px) + buffer, got ${mergedTexts[0].layout?.width}`,
    );
    assert.equal(mergedTexts[1].text, '第一行\n第二行', '<br> inside plainTextElement preserves line break');
    assert.ok(
      Number.parseFloat(String(mergedTexts[1].layout?.width || '0')) >= 188,
      `Absolute plainTextElement gets width safety buffer to prevent 1-char wrap, got ${mergedTexts[1].layout?.width}`,
    );
  }

  // 4. Empty / all-absolute stack invariant in both captureVisiblePage and buildRenderedOps.
  {
    // 4a. captureVisiblePage: icon circle whose only child <svg> returns null reverts to fixed height.
    const rawSvg = makeRegEl('svg', { left: 26, top: 26, width: 16, height: 16 }, { display: 'block' }, []);
    const iconCircle = makeRegEl(
      'div',
      { left: 20, top: 20, width: 28, height: 28 },
      { display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgb(245, 240, 235)', borderRadius: '999px' },
      [rawSvg],
    );
    const capCircle = await runCaptureWithRoot(
      makeRegEl('div', { left: 0, top: 0, width: 1440, height: 400 }, {}, [iconCircle], { id: 'root' }),
    );
    const circleNode = (capCircle.scenes as Array<{ layout?: Record<string, unknown> }>)[0];
    assert.equal(circleNode.layout?.mode, undefined, 'Container with zero emitted relative children must not stay layout.mode=stack');
    assert.equal(circleNode.layout?.height, '28px', 'Reverted container preserves exact measured box height instead of auto (100px)');

    // 4b. buildRenderedOps: cached/legacy IR stack whose children are all position:absolute falls back to measuredHeight.
    const brokenStackScene = {
      id: 'sec-broken',
      type: 'section' as const,
      htmlTag: 'section',
      layout: {
        mode: 'stack' as const,
        direction: 'vertical' as const,
        width: '100%',
        height: 'auto',
        measuredHeight: '80px',
        left: '0px',
        top: '0px',
      },
      children: [
        {
          id: 'row-all-abs',
          type: 'stack' as const,
          htmlTag: 'h3',
          layout: {
            mode: 'stack' as const,
            direction: 'horizontal' as const,
            position: 'relative' as const,
            width: '100%',
            height: 'auto',
            measuredHeight: '28px',
          },
          children: [
            { id: 't1', type: 'text' as const, text: '才藝表演', layout: { position: 'absolute' as const, left: '0px', top: '0px', width: '80px', height: 'auto' } },
            { id: 't2', type: 'text' as const, text: 'PERFORMER', layout: { position: 'absolute' as const, left: '90px', top: '8px', width: '76px', height: 'auto' } },
          ],
        },
      ],
    };
    const safeOps = buildRenderedOps({
      id: 'sec-broken',
      renderedScenes: { desktop: brokenStackScene, tablet: brokenStackScene, phone: brokenStackScene },
    });
    const downgradedRow = safeOps.find((op: { attrs: { name?: string } }) => op.attrs.name === 'stack');
    assert.ok(downgradedRow);
    assert.equal(downgradedRow.attrs.layout, undefined, 'All-absolute stack must not emit Framer layout=stack');
    assert.equal(downgradedRow.attrs.height, '28px', 'All-absolute stack falls back to measuredHeight instead of auto (100px)');
  }
}

// --- Unified Site Navbar & Footer Code Components + Shared Chrome Sync ---
{
  const sharedChrome = {
    navbar: {
      zh: {
        kind: 'navbar' as const,
        locale: 'zh',
        brandName: 'BW Event Music',
        brandHref: '/',
        items: [
          { label: '主頁', href: '/' },
          { label: '服務', href: '/services', children: [{ label: '婚禮演出', href: '/wedding' }] },
        ],
        ctaLabel: '立即報價',
        ctaHref: '/quote',
        langLinks: [{ label: '繁體', href: '/' }, { label: 'EN', href: '/en/' }],
        showDropdowns: true,
        showMobileMenu: true,
        showCta: true,
        showLangSwitcher: true,
        mobileBreakpoint: 1024,
        bgColor: 'rgba(16, 27, 45, 0.9)',
        textColor: '#ffffff',
        accentColor: '#b37900',
        customCss: '.readdy-navbar { letter-spacing: 0.02em; }</style><script>alert(1)</script>',
      },
    },
    footer: {
      zh: {
        kind: 'footer' as const,
        locale: 'zh',
        brandName: 'BW Event Music',
        tagline: '香港現場音樂策劃團隊',
        contactTitle: '聯絡我們',
        contactLines: [{ label: 'hello@bwevent.hk', href: 'mailto:hello@bwevent.hk' }],
        columns: [{ title: '服務項目', links: [{ label: '婚禮音樂', href: '/wedding' }] }],
        buttons: [{ label: '預約諮詢', href: '/quote', variant: 'primary' as const }],
        copyright: '© 2026 BW Event Music',
        showBrand: true,
        showContact: true,
        showColumns: true,
        showCta: true,
        showBottomBar: true,
        bgColor: '#101620',
        textColor: '#f8f4ee',
        accentColor: '#b37900',
        customCss: '.readdy-footer { border-top: 2px solid #b37900; }</style>',
      },
    },
  };

  const navBundle = buildNavbarCodeComponent(sharedChrome.navbar);
  const footerBundle = buildFooterCodeComponent(sharedChrome.footer);
  assert.equal(navBundle.filePath, 'ReaddyNavbar.tsx');
  assert.equal(footerBundle.filePath, 'ReaddyFooter.tsx');

  for (const bundle of [navBundle, footerBundle]) {
    const compiled = ts.transpileModule(bundle.source, {
      fileName: bundle.filePath,
      reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    });
    const tsxErrors = (compiled.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    assert.equal(tsxErrors.length, 0, `${bundle.filePath} compiles cleanly without diagnostics`);
  }

  // Runtime harness for ReaddyNavbar & ReaddyFooter
  type VNode = { type: unknown; props: Record<string, unknown> };
  const findAll = (node: unknown, pred: (n: VNode) => boolean, acc: VNode[] = []): VNode[] => {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
      node.forEach((c) => findAll(c, pred, acc));
      return acc;
    }
    const v = node as VNode;
    if (v.props) {
      if (pred(v)) acc.push(v);
      findAll(v.props.children, pred, acc);
    }
    return acc;
  };
  const runComponent = (bundle: { filePath: string; source: string }, innerWidth: number, props: Record<string, unknown>, scrollY = 0) => {
    const { outputText } = ts.transpileModule(bundle.source, {
      fileName: bundle.filePath,
      compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    });
    let stateIdx = 0;
    const states: unknown[] = [];
    const listeners = new Map<string, (e: Record<string, unknown>) => void>();
    const effects: Array<() => void> = [];
    class MockNode {
      parent?: MockNode;
      constructor(parent?: MockNode) { this.parent = parent; }
      contains(target: MockNode): boolean { return this === target || Boolean(target.parent && this.contains(target.parent)); }
      getBoundingClientRect() { return { left: 20, bottom: 56, width: innerWidth }; }
    }
    const bodyNode = new MockNode();
    const renderTree = (compProps: Record<string, unknown>) => {
      stateIdx = 0;
      listeners.clear();
      effects.length = 0;
      const react = {
        Fragment: Symbol('Fragment'),
        createElement: (type: unknown, elProps: Record<string, unknown> | null, ...children: unknown[]) => {
          if (typeof elProps?.ref === 'function') elProps.ref(new MockNode());
          return {
            type,
            props: { ...(elProps || {}), children: children.flat() },
          };
        },
        useState: (init: unknown) => {
          const i = stateIdx++;
          if (!(i in states)) states[i] = typeof init === 'function' ? (init as () => unknown)() : init;
          return [states[i], (val: unknown) => { states[i] = typeof val === 'function' ? (val as (p: unknown) => unknown)(states[i]) : val; }];
        },
        useRef: (init: unknown) => ({ current: init }),
        useMemo: (fn: () => unknown) => fn(),
        useEffect: (fn: () => void) => effects.push(fn),
      };
      const modules: Record<string, unknown> = {
        react,
        'react-dom': { createPortal: (node: unknown) => node },
        framer: { addPropertyControls: () => {}, ControlType: {} },
      };
      const exportsObj: { default?: ((p: Record<string, unknown>) => VNode) & { defaultProps?: Record<string, unknown> } } = {};
      new Function('require', 'exports', 'document', 'window', 'Node', 'ResizeObserver', outputText)(
        (id: string) => modules[id],
        exportsObj,
        { body: bodyNode },
        {
          innerWidth,
          scrollY,
          addEventListener: (name: string, fn: (e: Record<string, unknown>) => void) => listeners.set(name, fn),
          removeEventListener: () => {},
        },
        MockNode,
        undefined,
      );
      assert.ok(exportsObj.default);
      const mergedProps = { ...(exportsObj.default.defaultProps || {}), ...compProps };
      const pass = () => {
        stateIdx = 0;
        listeners.clear();
        effects.length = 0;
        const tree = exportsObj.default!(mergedProps);
        effects.forEach((e) => e());
        return tree;
      };
      const vnode = pass();
      return { vnode, listeners, MockNode, rerender: () => { pass(); return pass(); } };
    };
    return renderTree(props);
  };

  // Desktop navbar: inherits preset, mounts dropdown trigger + portal, respects showDropdowns="hide"
  const desktopNav = runComponent(navBundle, 1440, { locale: 'zh', customCss: '.extra { color: red; }</style>' });
  const themedNav = runComponent(navBundle, 1440, { locale: 'zh', accentColor: '#583a83' }, 1).rerender();
  assert.equal(themedNav.props['data-scrolled'], 'true', 'Navbar changes as soon as the page starts scrolling');
  assert.equal((themedNav.props.style as Record<string, unknown>).backgroundColor, '#583a83');
  assert.equal((themedNav.props.style as Record<string, unknown>).color, '#ffffff');
  const disabledNav = runComponent(navBundle, 1440, { locale: 'zh', scrollStyleEnabled: false }, 100).rerender();
  assert.equal(disabledNav.props['data-scrolled'], 'false');
  const delayedNav = runComponent(navBundle, 390, { locale: 'zh', scrollOffset: 50 }, 24).rerender();
  assert.equal(delayedNav.props['data-scrolled'], 'false');
  const customizedNav = runComponent(navBundle, 390, {
    locale: 'zh', scrolledBgColor: '#fff', scrolledTextColor: '#333', scrolledBackdropBlur: 0, scrolledShadow: 'none',
  }, 1).rerender();
  assert.equal((customizedNav.props.style as Record<string, unknown>).color, '#333');
  assert.equal((customizedNav.props.style as Record<string, unknown>).backdropFilter, 'none');
  const styleEl = findAll(desktopNav.vnode, (n) => n.type === 'style')[0];
  const styleText = Array.isArray(styleEl?.props.children) ? styleEl.props.children.join('') : String(styleEl?.props.children || '');
  assert.match(styleText, /\.readdy-navbar \{ letter-spacing: 0\.02em; \}/, 'Injects preset customCss');
  assert.match(styleText, /\.extra \{ color: red; \}/, 'Injects instance customCss');
  assert.doesNotMatch(styleText, /<\/style/i, 'Sanitizes </style> from customCss');
  assert.equal((desktopNav.vnode.props.style as Record<string, unknown>)['--rn-accent'], '#b37900');

  const ddTrigger = findAll(desktopNav.vnode, (n) => n.props.className === 'readdy-navbar-dropdown-trigger')[0];
  assert.ok(ddTrigger, 'Desktop navbar renders dropdown trigger from SITE_PRESETS');
  (ddTrigger.props.onClick as () => void)();
  const openDesktopTree = desktopNav.rerender();
  const ddLinks = findAll(openDesktopTree, (n) => n.props.className === 'readdy-navbar-dropdown-link');
  assert.equal(ddLinks.length, 1);
  assert.equal(ddLinks[0].props.href, '/wedding');
  // Pointerdown inside dropdown panel keeps it mounted; outside pointerdown or Escape closes it
  const panelDiv = findAll(openDesktopTree, (n) => n.props.className === 'readdy-navbar-dropdown-panel')[0];
  assert.ok(panelDiv);
  const panelNode = new desktopNav.MockNode();
  const linkChildNode = new desktopNav.MockNode(panelNode);
  if (typeof panelDiv.props.ref === 'object' && panelDiv.props.ref) {
    (panelDiv.props.ref as { current: unknown }).current = panelNode;
  }
  desktopNav.listeners.get('pointerdown')?.({ target: linkChildNode });
  assert.equal(findAll(desktopNav.rerender(), (n) => n.props.className === 'readdy-navbar-dropdown-link').length, 1, 'Pointerdown inside portal keeps link mounted');
  desktopNav.listeners.get('pointerdown')?.({ target: new desktopNav.MockNode() });
  assert.equal(findAll(desktopNav.rerender(), (n) => n.props.className === 'readdy-navbar-dropdown-link').length, 0, 'Pointerdown outside portal closes dropdown');
  (ddTrigger.props.onClick as () => void)();
  assert.equal(findAll(desktopNav.rerender(), (n) => n.props.className === 'readdy-navbar-dropdown-link').length, 1);
  desktopNav.listeners.get('keydown')?.({ key: 'Escape' });
  assert.equal(findAll(desktopNav.rerender(), (n) => n.props.className === 'readdy-navbar-dropdown-link').length, 0, 'Escape closes dropdown');

  const noDropdownNav = runComponent(navBundle, 1440, { locale: 'zh', showDropdowns: 'hide', showCta: 'hide', showLangSwitcher: 'hide' });
  assert.equal(findAll(noDropdownNav.vnode, (n) => n.props.className === 'readdy-navbar-dropdown-trigger').length, 0, 'showDropdowns=hide suppresses dropdown trigger');
  assert.equal(findAll(noDropdownNav.vnode, (n) => n.props.className === 'readdy-navbar-cta').length, 0, 'showCta=hide hides CTA');
  assert.equal(findAll(noDropdownNav.vnode, (n) => n.props.className === 'readdy-navbar-lang').length, 0, 'showLangSwitcher=hide hides lang switcher');

  // Mobile navbar: renders hamburger button + drawer portal, respects showMobileMenu="hide"
  const mobileNav = runComponent(navBundle, 390, { locale: 'zh' });
  const burgerBtn = findAll(mobileNav.vnode, (n) => n.props.className === 'readdy-navbar-mobile-trigger')[0];
  assert.ok(burgerBtn, 'Mobile viewport renders hamburger menu trigger');
  (burgerBtn.props.onClick as () => void)();
  const openMobileTree = mobileNav.rerender();
  assert.equal(findAll(openMobileTree, (n) => n.props.className === 'readdy-navbar-drawer').length, 1, 'Clicking hamburger opens drawer portal');
  assert.equal(findAll(openMobileTree, (n) => n.props.className === 'readdy-navbar-drawer-sublink').length, 1, 'Drawer renders submenu links');

  const hiddenMobileNav = runComponent(navBundle, 390, { locale: 'zh', showMobileMenu: 'hide' });
  assert.equal(findAll(hiddenMobileNav.vnode, (n) => n.props.className === 'readdy-navbar-mobile-trigger').length, 0, 'showMobileMenu=hide hides mobile menu trigger');

  // ReaddyFooter runtime: renders preset & respects visibility toggles
  const footerRun = runComponent(footerBundle, 1440, { locale: 'zh' });
  assert.equal(findAll(footerRun.vnode, (n) => n.props.className === 'readdy-footer-columns').length, 1);
  assert.equal(findAll(footerRun.vnode, (n) => n.props.className === 'readdy-footer-bottom').length, 1);
  const hiddenFooterRun = runComponent(footerBundle, 1440, { locale: 'zh', showColumns: 'hide', showBottomBar: 'hide', showBrand: 'hide', showContact: 'hide' });
  assert.equal(findAll(hiddenFooterRun.vnode, (n) => n.props.className === 'readdy-footer-columns').length, 0);
  assert.equal(findAll(hiddenFooterRun.vnode, (n) => n.props.className === 'readdy-footer-bottom').length, 0);

  // buildRenderedOps + collectCodeComponents + buildSectionOps wrap navbar/footer widgets with root FrameNode
  const navWidgetNode = {
    id: 'dom-0',
    type: 'widget' as const,
    name: 'Site Navbar',
    htmlTag: 'header',
    widget: sharedChrome.navbar.zh,
    layout: { position: 'relative' as const, width: '100%', height: '76px', measuredHeight: '76px' },
  };
  const footerWidgetNode = {
    id: 'dom-9',
    type: 'widget' as const,
    name: 'Site Footer',
    htmlTag: 'footer',
    widget: sharedChrome.footer.zh,
    layout: { position: 'relative' as const, width: '100%', height: 'auto', measuredHeight: '320px', top: '800px', left: '0px' },
  };
  const renderedNavOps = buildRenderedOps({
    id: 'dom-0',
    renderedScenes: { desktop: navWidgetNode, tablet: navWidgetNode, phone: navWidgetNode },
  });
  assert.equal(renderedNavOps[0].op, 'frame');
  assert.equal(renderedNavOps[0].attrs.elementId, 'readdy-dom-0');
  assert.equal(renderedNavOps[0].attrs.htmlTag, 'header');
  assert.equal(renderedNavOps[0].attrs.position, 'fixed');
  assert.equal(renderedNavOps[0].attrs.zIndex, 5);
  assert.equal(renderedNavOps[0].responsive?.phone?.position, 'fixed');
  assert.equal(renderedNavOps[1].op, 'widget');
  assert.equal(renderedNavOps[1].parent, renderedNavOps[0].id);

  const renderedFooterOps = buildRenderedOps({
    id: 'dom-9',
    renderedScenes: { desktop: footerWidgetNode, tablet: footerWidgetNode, phone: footerWidgetNode },
  });
  assert.equal(renderedFooterOps[0].op, 'frame');
  assert.equal(renderedFooterOps[0].attrs.elementId, 'readdy-dom-9');
  assert.equal(renderedFooterOps[0].attrs.htmlTag, 'footer');

  const collectedChrome = collectCodeComponents([...renderedNavOps, ...renderedFooterOps], sharedChrome);
  assert.ok(collectedChrome?.navbar?.source.includes('BW Event Music'));
  assert.ok(collectedChrome?.footer?.source.includes('香港現場音樂策劃團隊'));
  assert.equal(renderedNavOps[1].widgetProps.showDropdowns, 'inherit');
  assert.equal(renderedNavOps[1].widgetProps.configJson, '', 'Shared instance inherits SITE_PRESETS instead of duplicating JSON');

  const staticNav = buildSectionOps(
    {
      id: 'sec-1',
      step: 1,
      name: 'Top Navigation',
      sectionKind: 'navbar',
      framerType: 'Stack',
      direction: 'horizontal',
      gridSpan: '12 Cols',
      columns: 1,
      gap: 16,
      padding: '16px 24px',
      background: '#101B2D',
      textColor: '#FFFFFF',
      accentColor: '#B37900',
      elements: { heading: 'BW Event Music', navLinks: [{ label: '主頁', href: '/' }] },
      interactivePlaceholders: [],
      framerNodeSpec: { component: 'Framer.Stack', width: '1440px', maxWidth: 1280, layout: 'horizontal-stack', distribution: 'space-between', alignment: 'center', gap: 16, borderRadius: 0, fills: [] },
      syncStatus: 'pending',
    },
    { desktop_width: 1440, container_max_width: 1280, columns: 12, gutter: 24 },
    undefined,
    undefined,
    undefined,
    sharedChrome,
    'zh',
  );
  assert.equal(staticNav.ops[0].op, 'frame');
  assert.equal(staticNav.ops[0].attrs.elementId, 'readdy-sec-1');
  assert.equal(staticNav.ops[1].op, 'widget');
  assert.equal(staticNav.ops[1].widgetProps.locale, 'zh');
  assert.equal(staticNav.ops[1].widgetProps.configJson, '');

  // buildSharedChromeSyncProgram writes ReaddyNavbar.tsx & ReaddyFooter.tsx without touching WebPageNodes
  const syncChromeProg = buildSharedChromeSyncProgram(sharedChrome);
  const writtenChromeFiles: string[] = [];
  const chromeMockApi = {
    getCapabilities: async () => ({ canManageCodeFiles: true }),
    components: { list: async () => ({ project: { code: { 'ReaddyNavbar.tsx': [{ id: 'c1', type: 'component' }] } } }) },
    files: {
      write: async (filePath: string, content: string) => {
        writtenChromeFiles.push(`write:${filePath}:${content.includes('BW Event Music')}`);
      },
      create: async (filePath: string, content: string) => {
        writtenChromeFiles.push(`create:${filePath}:${content.includes('BW Event Music')}`);
      },
    },
  };
  const chromeSyncRes = await new Function('api', `return (async () => { ${syncChromeProg} })();`)(chromeMockApi);
  assert.equal(chromeSyncRes.ok, true);
  assert.deepEqual(writtenChromeFiles, ['write:ReaddyNavbar.tsx:true', 'create:ReaddyFooter.tsx:true']);

  // publishCapturedImages uploads widget.brandLogoSrc data URLs & extractSharedChromeFromScenes skips useSharedPreset placeholders
  const logoDataUrl = 'data:image/png;base64,YQ==';
  const navNodeWithLogo = {
    id: 'dom-0',
    type: 'widget',
    widget: { kind: 'navbar', locale: 'zh', brandLogoSrc: logoDataUrl, items: [{ label: 'Home', href: '/' }] },
  };
  await publishCapturedImages({ desktop: [navNodeWithLogo], tablet: [], phone: [] }, async (name) => `https://cdn.example/${name}`);
  assert.match(navNodeWithLogo.widget.brandLogoSrc, /^https:\/\/cdn\.example\/visual-0\.png$/);

  const extractedChrome = extractSharedChromeFromScenes({
    desktop: [
      navNodeWithLogo,
      { id: 'dom-9', type: 'widget', widget: { kind: 'footer', locale: 'zh', useSharedPreset: true } },
    ],
    tablet: [],
    phone: [],
  });
  assert.ok(extractedChrome.navbar);
  assert.equal(extractedChrome.footer, undefined, 'Placeholder useSharedPreset=true must not overwrite cached footer preset');

  // extractInteractiveWidgets unifies <header> and <footer> into navbar/footer widgets and supports skipChromeCapture
  {
    const mkDom = (tag: string, rect: { left: number; top: number; width: number; height: number }, style: Record<string, string>, children: unknown[] = [], text = '', attrs: Record<string, string> = {}) => {
      const attrMap = new Map<string, string>(Object.entries(attrs));
      const el: Record<string, unknown> = {
        tagName: tag.toUpperCase(),
        textContent: text,
        children,
        parentElement: null as unknown,
        styleMap: {
          display: 'block', visibility: 'visible', opacity: '1', position: 'static',
          backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', color: 'rgb(255, 255, 255)', borderRadius: '0px',
          borderTopWidth: '0px', borderTopColor: 'transparent', borderBottomWidth: '0px', borderBottomColor: 'transparent',
          fontFamily: 'Inter', fontSize: '15px', fontWeight: '500', paddingLeft: '24px', paddingTop: '40px',
          maxWidth: 'none', backdropFilter: 'none', boxShadow: 'none', gap: '20px', columnGap: '20px',
          ...style,
        },
        getAttribute: (k: string) => attrMap.get(k) ?? null,
        setAttribute: (k: string, v: string) => { attrMap.set(k, v); },
        hasAttribute: (k: string) => attrMap.has(k),
        getBoundingClientRect: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }),
        matches: (sel: string) => sel.split(',').some((s) => {
          const t = s.trim().toLowerCase();
          if (t === tag.toLowerCase()) return true;
          if (t === 'a[href]') return tag.toLowerCase() === 'a' && attrMap.has('href');
          return false;
        }),
        closest: (sel: string): unknown => {
          if (sel.includes('[data-readdy-widget]') && attrMap.has('data-readdy-widget')) return el;
          return el.parentElement ? (el.parentElement as { closest: (s: string) => unknown }).closest(sel) : null;
        },
        contains: (target: unknown): boolean => {
          if (target === el) return true;
          return (children as Array<Record<string, unknown>>).some((c) =>
            (c.contains as (t: unknown) => boolean)(target),
          );
        },
        querySelector: (sel: string): unknown => {
          const list = (el.querySelectorAll as (s: string) => unknown[])(sel);
          return list[0] ?? null;
        },
        querySelectorAll: (sel: string): unknown[] => {
          const out: unknown[] = [];
          const sels = sel.split(',').map((s) => s.trim().toLowerCase());
          const walk = (node: Record<string, unknown>) => {
            for (const c of (node.children as Array<Record<string, unknown>>)) {
              const t = String(c.tagName || '').toLowerCase();
              const hasAttr = (a: string) => (c.hasAttribute as (k: string) => boolean)(a);
              const hit = sels.some((s) =>
                s === '*' ||
                s === t ||
                (s === 'button img' && t === 'img' && (c.parentElement as Record<string, unknown>)?.tagName === 'BUTTON') ||
                (s === 'a[href]' && t === 'a' && hasAttr('href')) ||
                (s === "a[href^='mailto:']" && t === 'a' && String((c.getAttribute as (k: string) => string | null)('href') || '').startsWith('mailto:')) ||
                (s === 'a[data-lang-switch]' && t === 'a' && hasAttr('data-lang-switch')) ||
                (s === 'a[hreflang]' && t === 'a' && hasAttr('hreflang')) ||
                (s === '[data-readdy-widget]' && hasAttr('data-readdy-widget')),
              );
              if (hit) out.push(c);
              walk(c);
            }
          };
          walk(el);
          return out;
        },
      };
      for (const c of children as Array<Record<string, unknown>>) c.parentElement = el;
      return el;
    };

    const brandA = mkDom('a', { left: 24, top: 20, width: 140, height: 32 }, {}, [], 'BW Brand', { href: '/' });
    const navHomeA = mkDom('a', { left: 320, top: 20, width: 60, height: 32 }, {}, [], '主頁', { href: '/' });
    const navCtaA = mkDom('a', { left: 1280, top: 18, width: 110, height: 38 }, { backgroundColor: 'rgb(179, 121, 0)', borderRadius: '999px' }, [], '立即報價', { href: '/quote' });
    const navEl = mkDom('nav', { left: 280, top: 12, width: 700, height: 48 }, { display: 'flex' }, [navHomeA]);
    const headerEl = mkDom('header', { left: 0, top: 0, width: 1440, height: 76 }, { position: 'fixed', backgroundColor: 'rgb(16, 27, 45)' }, [brandA, navEl, navCtaA]);

    const colHeading = mkDom('h3', { left: 40, top: 820, width: 120, height: 24 }, {}, [], '服務項目');
    const colLink = mkDom('a', { left: 40, top: 854, width: 120, height: 20 }, {}, [], '婚禮演出', { href: '/wedding' });
    const colDiv = mkDom('div', { left: 40, top: 820, width: 200, height: 80 }, {}, [colHeading, colLink]);
    const copyP = mkDom('p', { left: 40, top: 920, width: 300, height: 20 }, {}, [], '© 2026 BW Event Music');
    const footerEl = mkDom('footer', { left: 0, top: 800, width: 1440, height: 240 }, { backgroundColor: 'rgb(16, 22, 32)' }, [colDiv, copyP]);

    const bodyEl = mkDom('body', { left: 0, top: 0, width: 1440, height: 1040 }, {}, [headerEl, footerEl]);
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevCss = (globalThis as Record<string, unknown>).getComputedStyle;
    const prevLoc = (globalThis as Record<string, unknown>).location;
    const prevOpts = (globalThis as Record<string, unknown>).__readdyChromeOpts;
    const globalValues = globalThis as Record<string, unknown>;
    const savedCaseGlobals = { window: globalValues.window, Node: globalValues.Node, HTMLButtonElement: globalValues.HTMLButtonElement, HTMLImageElement: globalValues.HTMLImageElement };
    try {
      (globalThis as Record<string, unknown>).document = {
        documentElement: { clientWidth: 1440, scrollHeight: 1040 },
        body: bodyEl,
        querySelector: (s: string) => (bodyEl.querySelector as (sel: string) => unknown)(s),
        querySelectorAll: (s: string) => (bodyEl.querySelectorAll as (sel: string) => unknown[])(s),
        getElementById: () => null,
      };
      (globalThis as Record<string, unknown>).getComputedStyle = (el: { styleMap: Record<string, string> }) => el.styleMap;
      (globalThis as Record<string, unknown>).location = { href: 'https://example.com/' };
      (globalThis as Record<string, unknown>).__readdyChromeOpts = { locale: 'zh' };

      await extractInteractiveWidgets();
      const parsedHeaderWidget = JSON.parse(String((headerEl.getAttribute as (k: string) => string)('data-readdy-widget')));
      assert.equal(parsedHeaderWidget.kind, 'navbar');
      assert.equal(parsedHeaderWidget.locale, 'zh');
      assert.equal(parsedHeaderWidget.brandName, 'BW Brand');
      assert.equal(parsedHeaderWidget.ctaLabel, '立即報價');
      assert.equal(parsedHeaderWidget.items[0].label, '主頁');

      const rect = { left: 0, top: 100, width: 400, height: 430 };
      const portrait = mkDom('img', rect, {}, [], '', { src: '/christy.jpg' });
      const labelA = mkDom('button', { ...rect, height: 32 }, {}, [], 'Christy');
      const labelB = mkDom('button', { ...rect, left: 110, height: 32 }, {}, [], 'Jasmine');
      const details = mkDom('p', { ...rect, height: 64 }, {}, [], '6個月計劃');
      const labelBar = mkDom('div', { ...rect, height: 32 }, {}, [labelA, labelB]);
      const detailColumn = mkDom('div', { ...rect, left: 440 }, {}, [details, labelBar]);
      const makeThumbnail = (name: string) => {
        const size = { ...rect, width: 48, height: 48 };
        return mkDom('button', size, {}, [mkDom('img', size, {}, [], '', { src: '/' + name + '-thumb.jpg' })]);
      };
      const thumbA = makeThumbnail('christy');
      const thumbB = makeThumbnail('jasmine');
      const thumbBar = mkDom('div', { ...rect, height: 48 }, {}, [thumbA, thumbB]);
      const mediaColumn = mkDom('div', rect, {}, [portrait, thumbBar], 'Christy 6個月計劃');
      const cases = mkDom('section', { ...rect, width: 940 }, {}, [mediaColumn, detailColumn]);
      const caseBody = mkDom('body', { ...rect, width: 1440 }, {}, [cases]);
      labelA.click = thumbA.click = () => selectCase('Christy', '6個月計劃');
      labelB.click = thumbB.click = () => selectCase('Jasmine', '3個月計劃');
      function selectCase(name: string, plan: string) {
        portrait.currentSrc = 'https://example.com/' + name.toLowerCase() + '.jpg';
        mediaColumn.textContent = name + ' ' + plan;
        detailColumn.textContent = details.textContent = plan;
        details.childNodes = [{ nodeType: 3, textContent: plan }];
        labelBar.childNodes = [];
      }
      selectCase('Christy', '6個月計劃');
      const chromeDocument = globalValues.document;
      globalValues.window = { innerHeight: 900 };
      globalValues.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
      globalValues.HTMLButtonElement = class {};
      globalValues.HTMLImageElement = class {};
      globalValues.document = {
        documentElement: { clientWidth: 1440 }, body: caseBody,
        querySelector: caseBody.querySelector, querySelectorAll: caseBody.querySelectorAll, getElementById: () => null,
      };
      try {
        await extractInteractiveWidgets();
        const switcher = JSON.parse(String((cases.getAttribute as (key: string) => string)('data-readdy-widget')));
        assert.equal(switcher.kind, 'state-switch');
        assert.deepEqual(switcher.states.map((state: { label: string }) => state.label), ['Christy', 'Jasmine']);
        assert.equal(switcher.states[1].portrait.src, 'https://example.com/jasmine.jpg');
        assert.equal(switcher.states[1].thumbnailSrc, 'https://example.com/jasmine-thumb.jpg');
        assert.equal(switcher.states[1].blocks[0].text, '3個月計劃');
        assert.equal(portrait.currentSrc, 'https://example.com/christy.jpg', 'Probe restores the source selection');

        const caseOps = buildRenderedOps({
          id: 'cases',
          renderedScenes: { desktop: { id: 'dom-cases', type: 'widget', name: 'Case Showcase', widget: switcher } },
        });
        assert.equal(caseOps.length, 1, 'Portraits and details produce a single Framer component instance');
        assert.equal(caseOps[0].op, 'widget');
        const component = runComponent(CODE_COMPONENTS['state-switch'], 1440, caseOps[0].widgetProps);
        const jasmineThumb = findAll(component.vnode, (node) => node.type === 'button' && node.props['aria-label'] === 'Jasmine')[0];
        (jasmineThumb.props.onClick as () => void)();
        const selected = component.rerender();
        assert.equal(findAll(selected, (node) => node.props.src === 'https://example.com/jasmine.jpg').length, 1);
        assert.equal(findAll(selected, (node) => node.type === 'p' && (node.props.children as unknown[])?.includes('3個月計劃')).length, 1);
        const christyLabel = findAll(selected, (node) => node.type === 'button' && (node.props.children as unknown[])?.includes('Christy'))[0];
        (christyLabel.props.onClick as () => void)();
        assert.equal(findAll(component.rerender(), (node) => node.props.src === 'https://example.com/christy.jpg').length, 1);
      } finally {
        globalValues.document = chromeDocument;
        for (const [key, value] of Object.entries(savedCaseGlobals)) {
          if (value === undefined) delete globalValues[key];
          else globalValues[key] = value;
        }
      }

      const parsedFooterWidget = JSON.parse(String((footerEl.getAttribute as (k: string) => string)('data-readdy-widget')));
      assert.equal(parsedFooterWidget.kind, 'footer');
      assert.equal(parsedFooterWidget.columns[0].title, '服務項目');
      assert.equal(parsedFooterWidget.copyright, '© 2026 BW Event Music');

      // Re-run with skipChromeCapture: produces slim useSharedPreset placeholders
      headerEl.setAttribute('data-readdy-widget', '');
      footerEl.setAttribute('data-readdy-widget', '');
      const headerEl2 = mkDom('header', { left: 0, top: 0, width: 1440, height: 76 }, { position: 'fixed' }, [brandA, navEl]);
      const footerEl2 = mkDom('footer', { left: 0, top: 800, width: 1440, height: 240 }, {}, [colDiv]);
      const body2 = mkDom('body', { left: 0, top: 0, width: 1440, height: 1040 }, {}, [headerEl2, footerEl2]);
      (globalThis as Record<string, unknown>).document = {
        documentElement: { clientWidth: 1440, scrollHeight: 1040 },
        body: body2,
        querySelector: (s: string) => (body2.querySelector as (sel: string) => unknown)(s),
        querySelectorAll: (s: string) => (body2.querySelectorAll as (sel: string) => unknown[])(s),
        getElementById: () => null,
      };
      (globalThis as Record<string, unknown>).__readdyChromeOpts = {
        locale: 'en',
        skipChromeCapture: { navbar: true, footer: true },
      };
      await extractInteractiveWidgets();
      const skipNav = JSON.parse(String((headerEl2.getAttribute as (k: string) => string)('data-readdy-widget')));
      const skipFooter = JSON.parse(String((footerEl2.getAttribute as (k: string) => string)('data-readdy-widget')));
      assert.deepEqual(skipNav, { kind: 'navbar', locale: 'en', useSharedPreset: true });
      assert.deepEqual(skipFooter, { kind: 'footer', locale: 'en', useSharedPreset: true });

      // --- 2b. Faithful Multi-Tier Navbar Capture (HK Event Show layout), Language Switcher, Transparent Scroll, Tree Image Upload & Framer auto height ---
      assert.equal(renderedNavOps[0].attrs.height, 'auto', 'buildRenderedOps wrapper FrameNode uses height=auto');
      assert.equal(renderedNavOps[1].attrs.height, 'auto', 'buildRenderedOps ReaddyNavbar instance uses height=auto (no 200px stretch)');

      const treeDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
      const treeUploadScene = {
        desktop: [{
          id: 'dom-0',
          type: 'widget',
          widget: {
            kind: 'navbar',
            locale: 'zh',
            desktopTree: { tag: 'header', children: [{ tag: 'img', src: treeDataUrl, alt: 'icon' }] },
            mobileTree: { tag: 'header', children: [{ tag: 'img', src: treeDataUrl, alt: 'icon' }] },
          },
        }],
        tablet: [],
        phone: [],
      };
      await publishCapturedImages(treeUploadScene, async (name) => `https://cdn.example/${name}`);
      assert.match(treeUploadScene.desktop[0].widget.desktopTree.children[0].src, /^https:\/\/cdn\.example\/visual-\d+\.png$/);
      assert.match(treeUploadScene.desktop[0].widget.mobileTree.children[0].src, /^https:\/\/cdn\.example\/visual-\d+\.png$/);

      const hkDom = (tag: string, rect: { left: number; top: number; width: number; height: number }, style: Record<string, string>, children: unknown[] = [], text = '', attrs: Record<string, string> = {}) => {
        const el = mkDom(tag, rect, { paddingTop: '0px', paddingBottom: '0px', ...style }, children, text, attrs) as Record<string, unknown>;
        if (text && children.length === 0) {
          el.childNodes = [{ nodeType: 3, textContent: text }];
        } else if (text && children.length > 0) {
          el.childNodes = [...children, { nodeType: 3, textContent: text }];
        } else {
          el.childNodes = children;
        }
        el.dispatchEvent = () => true;
        el.click = () => {};
        return el;
      };

      // 3-tier HK Event Show header
      const topIcon = hkDom('i', { left: 1120, top: 10, width: 14, height: 14 }, { fontFamily: 'remixicon', color: 'rgb(255, 255, 255)', display: 'inline-block' }, [], '');
      const topLink = hkDom('a', { left: 1140, top: 8, width: 120, height: 18 }, { color: 'rgb(255, 255, 255)', fontSize: '12px' }, [topIcon], '(+852) 2185 7377', { href: 'tel:+85221857377' });
      const topSlogan = hkDom('span', { left: 40, top: 8, width: 320, height: 18 }, { color: 'rgb(255, 255, 255)', fontSize: '12px' }, [], '香港模特兒活動策劃中心 · since 2009');
      const topBarRow = hkDom('div', { left: 0, top: 0, width: 1440, height: 32 }, { backgroundColor: 'rgb(17, 17, 17)', display: 'flex', justifyContent: 'space-between' }, [topSlogan, topLink]);

      const badgeText = hkDom('div', { left: 40, top: 44, width: 38, height: 38 }, { backgroundColor: 'rgb(172, 37, 54)', borderRadius: '10px', color: 'rgb(255, 255, 255)', overflow: 'hidden' }, [], 'HK');
      const brandTitle = hkDom('span', { left: 90, top: 44, width: 160, height: 22 }, { color: 'rgb(172, 37, 54)', fontSize: '18px', fontWeight: '700' }, [], 'HK EVENT SHOW');
      const brandSub = hkDom('span', { left: 90, top: 68, width: 160, height: 14 }, { color: 'rgb(120, 110, 105)', fontSize: '11px' }, [], '香港模特兒 · 活動策劃');
      const brandTextCol = hkDom('div', { left: 90, top: 44, width: 160, height: 38 }, { display: 'flex', flexDirection: 'column' }, [brandTitle, brandSub]);
      const hkBrandA = hkDom('a', { left: 40, top: 44, width: 210, height: 38 }, { display: 'flex', color: 'rgb(172, 37, 54)' }, [badgeText, brandTextCol], '', { href: '/' });
      const hkCtaA = hkDom('a', { left: 1260, top: 44, width: 120, height: 40 }, { backgroundColor: 'rgb(172, 37, 54)', color: 'rgb(255, 255, 255)', borderRadius: '9999px' }, [], '網上報價', { href: '/quote' });
      const middleRow = hkDom('div', { left: 0, top: 32, width: 1440, height: 64 }, { display: 'flex', justifyContent: 'space-between' }, [hkBrandA, hkCtaA]);

      const hiddenSubLink = hkDom('a', { left: 300, top: 140, width: 120, height: 24 }, { display: 'none', color: 'rgb(45, 39, 37)' }, [], '隱藏子選單', { href: '/hidden-sub' });
      const ddPanel = hkDom('ul', { left: 300, top: 136, width: 160, height: 40 }, { display: 'none', backgroundColor: 'rgb(22, 22, 22)' }, [hiddenSubLink]);
      const ddBtn = hkDom('button', { left: 300, top: 104, width: 70, height: 24 }, { color: 'rgb(45, 39, 37)', fontSize: '13px' }, [], '服務 ▾');
      const ddLi = hkDom('div', { left: 300, top: 104, width: 80, height: 24 }, {}, [ddBtn, ddPanel]);

      const navLink1 = hkDom('a', { left: 120, top: 102, width: 52, height: 36 }, { color: 'rgb(45, 39, 37)', fontSize: '13px', paddingTop: '9px', paddingBottom: '9px' }, [], '主頁', { href: '/' });
      const navLink2 = hkDom('a', { left: 190, top: 104, width: 64, height: 24 }, { color: 'rgb(45, 39, 37)', fontSize: '13px' }, [], '關於我們', { href: '/about' });
      const navLinkActive = hkDom('a', { left: 400, top: 104, width: 64, height: 24 }, { color: 'rgb(172, 37, 54)', fontSize: '13px' }, [], '才藝表演', { href: '/talent-show' });
      const langA1 = hkDom('a', { left: 1180, top: 104, width: 40, height: 24 }, { color: 'rgb(45, 39, 37)', fontSize: '12px' }, [], '繁體', { href: '/', 'data-lang-switch': '1' });
      const langA2 = hkDom('a', { left: 1225, top: 104, width: 32, height: 24 }, { color: 'rgb(45, 39, 37)', fontSize: '12px' }, [], 'EN', { href: '/en/', 'data-lang-switch': '1' });
      const langWrap = hkDom('span', { left: 1180, top: 104, width: 80, height: 24 }, {}, [langA1, langA2], '', { 'data-readdy-lang-wrapper': '1' });
      const collapsedDrawerLink = hkDom('a', { left: 20, top: 140, width: 120, height: 24 }, { color: 'rgb(45, 39, 37)' }, [], '手機專屬項目', { href: '/mobile-only' });
      const collapsedDrawer = hkDom('div', { left: 0, top: 136, width: 390, height: 0 }, { overflow: 'hidden' }, [collapsedDrawerLink]);

      const hkNav = hkDom('nav', { left: 0, top: 96, width: 1440, height: 48 }, { display: 'flex', justifyContent: 'center', gap: '20px' }, [navLink1, navLink2, ddLi, navLinkActive, langWrap]);
      const hkHeader = hkDom('header', { left: 0, top: 0, width: 1440, height: 144 }, { position: 'fixed', backgroundColor: 'rgb(251, 249, 245)' }, [topBarRow, middleRow, hkNav, collapsedDrawer]);
      hkHeader.setAttribute('data-readdy-lang-links', JSON.stringify([{ label: '繁體', href: '/' }, { label: 'EN', href: '/en/' }]));
      hkHeader.setAttribute('data-readdy-nav-initial', JSON.stringify({ bg: 'rgba(0, 0, 0, 0)', text: 'rgb(45, 39, 37)', brandColor: 'rgb(172, 37, 54)', shadow: 'none' }));
      hkHeader.setAttribute('data-readdy-nav-scrolled', JSON.stringify({ bg: 'rgb(251, 249, 245)', text: 'rgb(45, 39, 37)', shadow: '0 2px 8px rgba(0,0,0,0.08)' }));

      const hkBody = hkDom('body', { left: 0, top: 0, width: 1440, height: 900 }, {}, [hkHeader]);
      (globalThis as Record<string, unknown>).Node = { TEXT_NODE: 3 };
      (globalThis as Record<string, unknown>).document = {
        documentElement: { clientWidth: 1440, scrollHeight: 900 },
        body: hkBody,
        querySelector: (s: string) => (hkBody.querySelector as (sel: string) => unknown)(s),
        querySelectorAll: (s: string) => (hkBody.querySelectorAll as (sel: string) => unknown[])(s),
        getElementById: () => null,
        createElement: () => ({
          width: 28,
          height: 28,
          getContext: () => ({ fillRect: () => {}, fillText: () => {} }),
          toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
        }),
      };
      (globalThis as Record<string, unknown>).getComputedStyle = (el: { styleMap: Record<string, string> }, pseudo?: string) => {
        if (pseudo === '::before' && el === topIcon) {
          return { content: '"\\e900"', fontFamily: 'remixicon', fontSize: '14px', color: 'rgb(255, 255, 255)' };
        }
        return el.styleMap;
      };
      (globalThis as Record<string, unknown>).location = { href: 'https://example.com/talent-show', pathname: '/talent-show' };
      (globalThis as Record<string, unknown>).__readdyChromeOpts = { locale: 'zh' };

      await extractInteractiveWidgets();
      const hkWidget = JSON.parse(String((hkHeader.getAttribute as (k: string) => string)('data-readdy-widget')));
      assert.equal(hkWidget.captureVersion, 3);
      assert.equal(hkWidget.brandName, 'HK EVENT SHOW', 'Badge monogram HK is not concatenated onto brandName');
      assert.equal(hkWidget.brandSubtitle, '香港模特兒 · 活動策劃');
      assert.equal(hkWidget.textColor, 'rgb(45, 39, 37)', 'Majority nav link color wins over brand crimson');
      assert.equal(hkWidget.activeLinkColor, 'rgb(172, 37, 54)', 'Active route color extracted separately');
      assert.equal(hkWidget.showTopBar, true, 'Stacked utility topbar detected');
      assert.equal(hkWidget.bgColor, 'transparent', 'Transparent initial palette bg preserved');
      assert.equal(hkWidget.scrolledBgColor, 'rgb(251, 249, 245)', 'Scrolled bg preserved');
      assert.ok(hkWidget.desktopTree && Array.isArray(hkWidget.desktopTree.children), 'Captured faithful desktopTree');
      assert.equal(hkWidget.desktopTree.style?.minHeight, undefined, 'Root <header> does not force minHeight so toggling TopBar shrinks height');
      const capturedRows = hkWidget.desktopTree.children as Array<{ role?: string; style?: Record<string, unknown>; children?: Array<{ tag: string; children?: Array<{ tag: string; src?: string; text?: string }> }> }>;
      assert.equal(capturedRows[0]?.style?.minHeight, '32px', 'Fixed-height topbar row preserves minHeight');
      assert.equal(capturedRows[1]?.style?.minHeight, '64px', 'Fixed-height middle brand/CTA row preserves minHeight');
      assert.equal(capturedRows[2]?.style?.minHeight, '48px', 'Fixed-height nav row preserves minHeight');
      const capturedTopBar = capturedRows[0];
      const capturedTopLink = capturedTopBar.children?.[1];
      assert.equal(capturedTopLink?.children?.[0]?.tag, 'img', 'Rasterized icon preserves DOM order before mixed text child');
      assert.equal(capturedTopLink?.children?.[1]?.text, '(+852) 2185 7377', 'Mixed text node follows icon in DOM order');
      const capturedNavRow = capturedRows[2] as { children?: Array<{ role?: string; text?: string; style?: Record<string, unknown> }> };
      const capturedHomeLink = capturedNavRow.children?.find((c) => c.role === 'nav-link' && c.text === '主頁');
      assert.equal(capturedHomeLink?.style?.whiteSpace, 'nowrap', 'Padded py-3 nav-link still preserves whiteSpace=nowrap');
      assert.equal(capturedHomeLink?.style?.flexShrink, 0, 'Padded py-3 nav-link still preserves flexShrink=0');
      assert.equal(hkWidget.items.some((it: { label: string }) => it.label === '主頁'), true, 'data-readdy-lang-links on <header> does not filter out nav links');
      assert.equal(hkWidget.items.some((it: { label: string }) => it.label === '手機專屬項目'), false, 'Links inside collapsed height=0 drawer excluded');
      assert.equal(hkWidget.items.some((it: { label: string }) => it.label === '隱藏子選單'), false, 'Hidden submenu links not flattened into top-level nav');
      const ddCapturedItem = hkWidget.items.find((it: { label: string }) => it.label === '服務');
      assert.equal(ddCapturedItem?.children?.[0]?.label, '隱藏子選單', 'Hidden submenu captured inside dropdown children');

      // Render captured HK Event Show tree via ReaddyNavbar
      const hkBundle = buildNavbarCodeComponent({ zh: hkWidget });
      assert.match(hkBundle.source, /@framerSupportedLayoutHeight auto/);
      assert.match(hkBundle.source, /@framerIntrinsicHeight 144/);
      assert.ok(
        hkBundle.source.includes('.readdy-navbar-nav a, .readdy-navbar-nav button, .readdy-navbar-nav li { white-space: nowrap; flex-shrink: 0; }'),
        'ReaddyNavbar stylesheet enforces nowrap on nav items at 1440px',
      );
      const hkRendered = runComponent(hkBundle, 1440, { locale: 'zh', style: { height: 200 } });
      assert.equal((hkRendered.vnode.props.style as Record<string, unknown>).height, 'auto', 'Framer injected 200px height is stripped to auto');
      assert.equal(findAll(hkRendered.vnode, (n) => n.props.className === 'readdy-navbar-topbar').length, 1, 'Captured topbar renders');
      assert.equal(findAll(hkRendered.vnode, (n) => n.props.className === 'readdy-navbar-dropdown-trigger').length, 1, 'Captured dropdown trigger renders');
      assert.equal(findAll(hkRendered.vnode, (n) => n.props.className === 'readdy-navbar-cta').length, 1, 'Captured CTA renders');

      const hkNoTopbar = runComponent(hkBundle, 1440, { locale: 'zh', showTopBar: 'hide', showCta: 'hide' });
      assert.equal(findAll(hkNoTopbar.vnode, (n) => n.props.className === 'readdy-navbar-topbar').length, 0, 'showTopBar=hide hides captured topbar');
      assert.equal(findAll(hkNoTopbar.vnode, (n) => n.props.className === 'readdy-navbar-cta').length, 0, 'showCta=hide hides captured CTA');

      // mergeNavbarAcrossViewports & mergeFooterAcrossViewports preserve desktop/tablet/phone trees & breakpoint
      const mergeScenes = {
        desktop: [{ id: 'dom-0', type: 'widget', widget: { ...hkWidget } }],
        tablet: [{ id: 'dom-0', type: 'widget', widget: { kind: 'navbar', tabletTree: { tag: 'header', children: [{ tag: 'button', role: 'mobile-trigger' }] } } }],
        phone: [{ id: 'dom-0', type: 'widget', widget: { kind: 'navbar', mobileTree: { tag: 'header', children: [{ tag: 'button', role: 'mobile-trigger' }] }, mobileLinks: [{ label: '主頁', href: '/' }] } }],
      };
      mergeNavbarAcrossViewports(mergeScenes as unknown as Parameters<typeof mergeNavbarAcrossViewports>[0]);
      assert.equal((mergeScenes.desktop[0].widget as Record<string, unknown>).mobileBreakpoint, 1024);
      assert.ok((mergeScenes.desktop[0].widget as Record<string, unknown>).mobileTree);
      assert.ok((mergeScenes.desktop[0].widget as Record<string, unknown>).tabletTree);

      // prepareNavigationForImport records initial & scrolled palette without mutating inline backgroundColor!
      const prevWin = (globalThis as Record<string, unknown>).window;
      const transparentFixedHeader = hkDom('header', { left: 0, top: 0, width: 1440, height: 72 }, { position: 'fixed', backgroundColor: 'rgba(0, 0, 0, 0)', boxShadow: 'none' }, [navLink1]);
      (transparentFixedHeader as Record<string, unknown>).style = { setProperty: () => { throw new Error('Should not mutate inline style with !important'); } };
      const prepBody = hkDom('body', { left: 0, top: 0, width: 1440, height: 900 }, {}, [transparentFixedHeader]);
      let fakeScrollY = 0;
      (globalThis as Record<string, unknown>).window = {
        get scrollY() { return fakeScrollY; },
        scrollTo: ({ top }: { top: number }) => {
          fakeScrollY = top;
          (transparentFixedHeader.styleMap as Record<string, string>).backgroundColor = top > 20 ? 'rgb(255, 255, 255)' : 'rgba(0, 0, 0, 0)';
        },
      };
      (globalThis as Record<string, unknown>).document = {
        documentElement: { clientWidth: 1440, scrollHeight: 900 },
        body: prepBody,
        querySelector: (s: string) => (prepBody.querySelector as (sel: string) => unknown)(s),
        querySelectorAll: (s: string) => (prepBody.querySelectorAll as (sel: string) => unknown[])(s),
      };
      (globalThis as Record<string, unknown>).__readdyChromeOpts = {};
      await prepareNavigationForImport();
      const recordedInit = JSON.parse(String((transparentFixedHeader.getAttribute as (k: string) => string)('data-readdy-nav-initial')));
      const recordedScrolled = JSON.parse(String((transparentFixedHeader.getAttribute as (k: string) => string)('data-readdy-nav-scrolled')));
      assert.equal(recordedInit.bg, 'rgba(0, 0, 0, 0)');
      assert.equal(recordedScrolled.bg, 'rgb(255, 255, 255)');
      if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWin;
    } finally {
      if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = prevDoc;
      if (prevCss === undefined) delete (globalThis as Record<string, unknown>).getComputedStyle;
      else (globalThis as Record<string, unknown>).getComputedStyle = prevCss;
      if (prevLoc === undefined) delete (globalThis as Record<string, unknown>).location;
      else (globalThis as Record<string, unknown>).location = prevLoc;
      if (prevOpts === undefined) delete (globalThis as Record<string, unknown>).__readdyChromeOpts;
      else (globalThis as Record<string, unknown>).__readdyChromeOpts = prevOpts;
    }
  }
}

console.log('Readdy rendered source and Framer breakpoint tests passed');
