/**
 * 腳本分鏡生成 · 純函式與交接
 * 執行：node scripts/run-storyboard-prompt-test.ts
 */

import assert from 'node:assert/strict';

import { parseVisualStyleSelection, validateVideoInput } from '../src/lib/videoPrompt.ts';
import {
  STORYBOARD_ASPECT_RATIOS,
  STORYBOARD_CHARACTER_MODES,
  STORYBOARD_DURATIONS,
  STORYBOARD_MOOD_PRESETS,
  STORYBOARD_NARRATIVE_TYPES,
  STORYBOARD_PACING_MODES,
  STORYBOARD_SCENE_MODES,
  StoryboardError,
  applyRewrittenShot,
  compileStoryboardForDownstreamPrompt,
  compileStoryboardFromRaw,
  compileStoryboardShotRewriteFromRaw,
  computeRecommendedShotCount,
  containsStoryboardJargon,
  describeShotPlan,
  insertStoryboardShotAfter,
  mapMoodToDownstreamVisualStyle,
  moveStoryboardShot,
  patchStoryboardShot,
  removeStoryboardShot,
  revalidateStoryboardResult,
  storyboardOptionLabels,
  validateStoryboardForHandoff,
  validateStoryboardInput,
  type StoryboardCharacterMode,
  type StoryboardInput,
  type StoryboardMeta,
  type StoryboardMood,
  type StoryboardNarrativeType,
  type StoryboardPacing,
  type StoryboardResult,
  type StoryboardSceneMode,
} from '../src/lib/storyboardPrompt.ts';
import {
  buildStoryboardHandoffPayload,
  consumeStoryboardHandoff,
  peekStoryboardHandoff,
  writeStoryboardHandoff,
} from '../src/lib/storyboardHandoff.ts';

const META: StoryboardMeta = {
  provider: 'grok',
  model: 'grok-4.5',
  latencyMs: 10,
  generatedAt: '2026-12-08T00:00:00.000Z',
  finishReason: 'stop',
};

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key: string) { return map.get(key) ?? null; },
    key(index: number) { return Array.from(map.keys())[index] ?? null; },
    removeItem(key: string) { map.delete(key); },
    setItem(key: string, value: string) { map.set(key, value); },
  } as Storage;
}

function input(overrides: Partial<StoryboardInput> = {}): StoryboardInput {
  return {
    brief: '幫中環新開的手工威士忌酒吧拍一條宣傳短片，放工白領推門入內後放鬆下來。',
    extraRequirements: '',
    narrativeType: 'commercial',
    durationSeconds: 30,
    aspectRatio: '9:16',
    pacing: 'standard',
    sceneCountMode: 'few',
    characterMode: 'single',
    moodPreset: 'hk_neon_night',
    ...overrides,
  };
}

function people(mode: StoryboardCharacterMode) {
  const all = [
    { name: '阿嵐', appearanceAndCostume: '三十歲男白領，深灰西裝，領帶鬆開。' },
    { name: '阿澄', appearanceAndCostume: '二十八歲女侍應，白色襯衫，深色圍裙。' },
    { name: '阿博', appearanceAndCostume: '四十歲男調酒師，黑色背心，短髮。' },
  ];
  if (mode === 'none') return [];
  if (mode === 'single') return all.slice(0, 1);
  if (mode === 'duo') return all.slice(0, 2);
  return all;
}

function places(mode: StoryboardSceneMode, shotCount: number) {
  const all = [
    { name: '雨夜中環石板街', environmentAndLighting: '雨夜霓虹倒映在濕滑石板，色溫偏冷。' },
    { name: '暖光木質吧台', environmentAndLighting: '暖黃燈光打在木質吧台與玻璃杯上。' },
    { name: '酒吧門口', environmentAndLighting: '門口暖光從門縫溢到雨夜的街道。' },
    { name: '品牌門面', environmentAndLighting: '乾淨的招牌燈箱打在深色外牆上。' },
  ];
  if (mode === 'single') return all.slice(0, 1);
  if (mode === 'few') return all.slice(0, 2);
  return all.slice(0, Math.min(4, Math.max(2, shotCount)));
}

function rawFor(value: StoryboardInput, mutate?: (plan: Record<string, unknown>) => void): string {
  const count = computeRecommendedShotCount(value.durationSeconds, value.pacing);
  const durations = distributeSafe(value.durationSeconds, count);
  const characters = people(value.characterMode);
  const scenes = places(value.sceneCountMode, count);
  const plan: Record<string, unknown> = {
    title: '放工後的微醺時刻',
    logline: '白領推門進入酒吧，由疲憊轉為放鬆。',
    characters,
    scenes,
    shots: durations.map((durationSeconds, index) => ({
      shotNumber: index + 1,
      durationSeconds,
      sceneName: scenes[index % scenes.length].name,
      characterNames: characters.length > 0 ? [characters[index % characters.length].name] : [],
      shotSize: index === 0 ? '特寫' : '近景',
      cameraMove: index % 2 === 0 ? '緩慢推近' : '固定鏡頭',
      visualDescription: characters.length > 0
        ? `雨夜中環石板街的霓虹倒映在濕地上，${characters[index % characters.length].name}完成一個清楚的動作。`
        : '暖黃燈光掠過威士忌杯的杯壁，冰塊緩緩沉入琥珀色酒液。',
    })),
  };
  mutate?.(plan);
  return JSON.stringify(plan);
}

function distributeSafe(total: number, count: number): number[] {
  const base = Math.floor(total / count);
  let extra = total - base * count;
  return Array.from({ length: count }, () => {
    const next = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    return next;
  });
}

function compile(value: StoryboardInput = input(), meta: StoryboardMeta = META): StoryboardResult {
  return compileStoryboardFromRaw(value, rawFor(value), meta);
}

for (const duration of STORYBOARD_DURATIONS) {
  for (const pacing of STORYBOARD_PACING_MODES) {
    const count = computeRecommendedShotCount(duration.seconds, pacing.id);
    const average = duration.seconds / count;
    assert.ok(count >= 1 && count <= 12, `${duration.seconds} ${pacing.id} => ${count}`);
    assert.ok(average >= 2 && average <= 15, `${duration.seconds} ${pacing.id} avg ${average}`);
    const plan = describeShotPlan(duration.seconds, pacing.id);
    assert.equal(plan.shotCount, count);
  }
}
assert.equal(computeRecommendedShotCount(120, 'fast'), 12);
assert.equal(computeRecommendedShotCount(15, 'long_take'), 2);
assert.equal(computeRecommendedShotCount(30, 'long_take'), 3);
assert.equal(computeRecommendedShotCount(120, 'long_take'), 10);

for (const label of storyboardOptionLabels()) {
  assert.equal(containsStoryboardJargon(label), false, label);
}
assert.equal(STORYBOARD_NARRATIVE_TYPES.length, 6);
assert.equal(STORYBOARD_ASPECT_RATIOS.length, 4);
assert.equal(STORYBOARD_PACING_MODES.length, 4);
assert.equal(STORYBOARD_SCENE_MODES.length, 3);
assert.equal(STORYBOARD_CHARACTER_MODES.length, 4);
assert.equal(STORYBOARD_MOOD_PRESETS.length, 10);

for (const mood of STORYBOARD_MOOD_PRESETS) {
  const visualStyle = mapMoodToDownstreamVisualStyle(mood.id);
  const parsed = parseVisualStyleSelection(visualStyle);
  assert.ok(parsed, mood.id);
  assert.deepEqual(new Set(parsed), new Set(mood.mappedVisualStyles));
  const checked = validateVideoInput({
    script: '近景緩慢推近，暖黃燈光落在木質吧台上。',
    title: '測試',
    durationSeconds: 30,
    shotCount: 4,
    aspectRatio: '9:16',
    visualStyle,
    lockedRequirements: '',
  });
  assert.equal(checked.ok, true, mood.id);
}

assert.equal(validateStoryboardInput({ ...input(), brief: '   ' }).ok, false);
assert.equal(validateStoryboardInput({ ...input(), brief: '甲乙丙丁戊己庚辛'.repeat(200) }).ok, false);
assert.equal(validateStoryboardInput(input()).ok, true);

const result = revalidateStoryboardResult(compile(), input());
assert.equal(result.shots.length, computeRecommendedShotCount(30, 'standard'));
assert.equal(result.budgetSeconds, 30);
assert.equal(result.shots.reduce((sum, shot) => sum + shot.durationSeconds, 0), 30);
assert.equal(result.provider, 'grok');

const downstream = compileStoryboardForDownstreamPrompt(result);
assert.equal(downstream.split('\n').length, result.shots.length);
assert.ok(downstream.split('\n').every((line) => line.endsWith('。')));
assert.equal(downstream.includes('【'), false);
assert.equal(downstream.includes('第 1 鏡'), false);

assert.throws(() => compile(input(), { ...META, finishReason: 'MAX_TOKENS' }), (error: unknown) => error instanceof StoryboardError && error.code === 'truncated');
assert.throws(() => compileStoryboardFromRaw(input(), rawFor(input(), (plan) => {
  const shots = plan.shots as { visualDescription: string }[];
  shots[0].visualDescription = '這是一個 Hook 特寫。';
}), META), (error: unknown) => error instanceof StoryboardError && error.code === 'jargon');
assert.throws(() => compileStoryboardFromRaw(input(), rawFor(input(), (plan) => {
  const shots = plan.shots as { shotSize: string }[];
  shots[0].shotSize = 'close-up';
}), META), (error: unknown) => error instanceof StoryboardError && error.code === 'schema');
assert.throws(() => compileStoryboardFromRaw(input(), rawFor(input(), (plan) => {
  const shots = plan.shots as { durationSeconds: number }[];
  shots[0].durationSeconds += 1;
}), META), (error: unknown) => error instanceof StoryboardError && error.code === 'duration');
assert.throws(() => compileStoryboardFromRaw(input(), rawFor(input(), (plan) => {
  (plan.shots as unknown[]).pop();
}), META), (error: unknown) => error instanceof StoryboardError && error.code === 'shot_count');

for (const narrativeType of STORYBOARD_NARRATIVE_TYPES.map((item) => item.id) as StoryboardNarrativeType[]) {
  for (const characterMode of STORYBOARD_CHARACTER_MODES.map((item) => item.id) as StoryboardCharacterMode[]) {
    for (const sceneCountMode of STORYBOARD_SCENE_MODES.map((item) => item.id) as StoryboardSceneMode[]) {
      const value = input({ narrativeType, characterMode, sceneCountMode, durationSeconds: 30, pacing: 'standard' as StoryboardPacing });
      const compiled = compile(value);
      assert.equal(compiled.characters.length === 0, characterMode === 'none');
      const handoff = validateStoryboardForHandoff(compiled);
      assert.equal(handoff.ok, true, `${narrativeType}/${characterMode}/${sceneCountMode}`);
    }
  }
}

let edited = patchStoryboardShot(result, 1, { durationSeconds: 10, visualDescription: '雨夜中環石板街，阿嵐低頭快步走過街角，推開透出暖黃燈光的厚重木門。' });
assert.equal(edited.budgetSeconds, 34);
const moving = edited.shots[0];
edited = moveStoryboardShot(edited, 1, 1);
assert.equal(edited.shots[1].clientId, moving.clientId);
assert.equal(edited.shots[1].visualDescription, moving.visualDescription);
edited = insertStoryboardShotAfter(edited, edited.shots[0].shotNumber);
assert.equal(edited.shots.length, result.shots.length + 1);
const removable = edited.shots[edited.shots.length - 1].shotNumber;
edited = removeStoryboardShot(edited, removable);
assert.equal(edited.shots.length, result.shots.length);
assert.equal(removeStoryboardShot({ ...edited, shots: [edited.shots[0]] }, edited.shots[0].shotNumber).shots.length, 1);

const payload = buildStoryboardHandoffPayload(edited);
const checked = validateVideoInput(payload.draft);
assert.equal(checked.ok, true);
assert.equal(payload.draft.durationSeconds, edited.budgetSeconds);
assert.equal(payload.draft.shotCount, edited.shots.length);
assert.equal(payload.draft.aspectRatio, '9:16');
assert.ok(payload.draft.visualStyle.includes('港風夜色'));
assert.equal(payload.version, 1);
assert.equal(payload.copied, false);

const storage = memoryStorage();
writeStoryboardHandoff(payload, storage);
assert.equal(peekStoryboardHandoff(storage)?.handoffId, payload.handoffId);
const first = consumeStoryboardHandoff(storage);
const second = consumeStoryboardHandoff(storage);
assert.equal(first?.handoffId, payload.handoffId);
assert.equal(second, null);
assert.equal(peekStoryboardHandoff(storage), null);

const silent = memoryStorage();
writeStoryboardHandoff({ ...payload, copied: false }, silent);
assert.equal(consumeStoryboardHandoff(silent)?.copied, false);

const broken = memoryStorage();
broken.setItem('mps.filmPrompt.videoHandoff.v1', '{');
assert.equal(peekStoryboardHandoff(broken), null);
assert.equal(broken.getItem('mps.filmPrompt.videoHandoff.v1'), null);

const rewrite = compileStoryboardShotRewriteFromRaw({
  ...input(),
  characters: result.characters,
  scenes: result.scenes,
  previousShot: result.shots[0],
  currentShot: result.shots[1],
  nextShot: result.shots[2],
  instruction: '',
}, JSON.stringify({
  sceneName: result.shots[1].sceneName,
  characterNames: result.shots[1].characterNames,
  shotSize: '極特寫',
  cameraMove: '緩慢推近',
  visualDescription: '暖黃燈光下，阿嵐的手指推開木門，門縫透出琥珀色反光。',
}), META);
const rewritten = applyRewrittenShot(result, result.shots[1].shotNumber, rewrite);
assert.equal(rewritten.shots[1].shotSize, '極特寫');
assert.equal(rewritten.shots[1].durationSeconds, result.shots[1].durationSeconds);
assert.equal(rewritten.budgetSeconds, result.budgetSeconds);

for (const mood of STORYBOARD_MOOD_PRESETS.map((item) => item.id) as StoryboardMood[]) {
  assert.equal(validateStoryboardForHandoff(compile(input({ moodPreset: mood }))).ok, true);
}

console.log('storyboard prompt tests passed');
