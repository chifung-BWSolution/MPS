import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import ts from 'typescript';
import { captureRenderedPage, captureVisiblePage, formatBrowserlessError, publishCapturedImages, resolveRenderUrl } from '../supabase/functions/_shared/readdy-render.ts';
import { fitCapturedImage, splitCssLayers } from '../supabase/functions/_shared/readdy-image-layout.ts';
import { CAPTURE_DEVICES, comparePageLayouts, LAYOUT_MEASUREMENT_VERSION, type PageLayout } from '../supabase/functions/_shared/readdy-layout-score.ts';
import { inferContainerStackLayout } from '../supabase/functions/_shared/readdy-stack-layout.ts';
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
const navigationCaptures: number[] = [];
const provider: typeof fetch = async (input, init) => {
  assert.equal(new URL(String(input)).pathname, '/function');
  const { code, context } = JSON.parse(String(init?.body));
  assert.equal(context.url, url.href);
  assert.deepEqual(context.widths, devices);
  assert.ok(code.includes('globalThis.readPaintedTextLines ='), 'Browserless script must inject readPaintedTextLines into page context');
  assert.ok(code.includes('globalThis.fitCapturedImage ='), 'Browserless script must inject fitCapturedImage into page context');
  assert.ok(code.includes('globalThis.inferContainerStackLayout ='), 'Browserless script must inject inferContainerStackLayout into page context');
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
        if (fn.name === 'prepareNavigationForImport') {
          navigationCaptures.push(width);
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
assert.deepEqual(navigationCaptures, Object.values(devices), 'Prepare navigation for every imported viewport only');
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
const mapper = source.statements
  .filter((statement) => !ts.isImportDeclaration(statement) && !statement.getText(source).startsWith('Deno.serve('))
  .map((statement) => statement.getText(source)).join('\n');
const output = ts.transpileModule(mapper + '\nexport { buildRenderedOps, buildFramerProgram, canUseFlowRoots };', {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { buildRenderedOps, buildFramerProgram, canUseFlowRoots } = await import('data:text/javascript;base64,' + Buffer.from(output).toString('base64'));
const ops = buildRenderedOps({ id: 'dom-0', renderedScenes: { desktop: root, tablet: root, phone } });
assert.equal(ops[0].attrs.elementId, 'readdy-dom-0');
assert.equal(ops[0].responsive.phone.height, '600px');
assert.equal(ops[1].attrs.text, title);
assert.equal(ops[1].responsive.phone.width, '350px');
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
} }), /圖片未能載入/);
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
      createElement: () => ({ width: 1, height: 1, getContext: () => null }),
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
    assert.equal((heroKids[0].layout as Record<string, unknown>).position, 'absolute');
    const capContainer = heroKids[1];
    assert.equal((capContainer.layout as Record<string, unknown>).position, 'relative');
    assert.equal((capContainer.layout as Record<string, unknown>).width, '100%');
    assert.equal((capContainer.layout as Record<string, unknown>).maxWidth, '1280px');
    const capTitle = (capContainer.children as Array<Record<string, unknown>>)[0];
    assert.equal((capTitle.layout as Record<string, unknown>).mode, 'stack');
    const capTitleText = (capTitle.children as Array<Record<string, unknown>>)[0];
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

console.log('Readdy rendered source and Framer breakpoint tests passed');
