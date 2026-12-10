/**
 * 估算一次 GrokBot ALT 生成的 Token／成本（純計算，不連網、不呼叫模型）。
 * 執行：node scripts/estimate-alt-grokbot-tokens.ts
 */
import { buildGrokbotVisualSeedPrompt, buildGrokbotBatchPrompt } from '../src/lib/altPrompt.ts';
import { emptyAltImageCandidate } from '../src/lib/altTypes.ts';

const page = {
  url: 'https://bwfurnitures.com/office-furniture',
  host: 'bwfurnitures.com',
  title: '香港辦公室傢俬訂造｜寫字樓傢具設計工程',
  description: '香港辦公室傢俬訂造，提供寫字樓傢具、會議枱、文件櫃及室內設計工程。',
  lang: 'zh-HK',
  canonical: 'https://bwfurnitures.com/office-furniture',
  ogTitle: '',
  ogDescription: '',
  h1: '香港寫字樓傢俬訂造及辦公室設計工程',
  h2s: ['開放式辦公位', '會議室傢俬', '茶水間設計', '接待處工程', '材料與五金', '完工案例'],
  h3s: [],
  paragraphs: ['我們為香港企業提供一站式寫字樓傢俬訂造，由度尺、設計、生產到安裝。'],
  summary: '香港辦公室傢俬訂造',
  imageCount: 6,
  skippedImageCount: 0,
  backgroundImageCount: 0,
  truncated: false,
};

const images = Array.from({ length: 6 }, (_, index) =>
  emptyAltImageCandidate({
    url: `https://framerusercontent.com/images/${'a1b2c3d4e5'.repeat(2)}${index}.jpg`,
    filename: `elnkxU379eBQ5lsVcRAqdfMtSM${index}`,
    imageKey: `ik_${index}`,
    nearbyHeading: ['開放式辦公位', '會議室傢俬', '茶水間設計', '接待處工程', '材料與五金', '完工案例'][index],
    nearbyCaption: '香港寫字樓傢俬訂造案例',
    nearbyParagraph: '這個空間採用胡桃木飾面與玻璃間隔，配合度身訂造的會議枱及儲物櫃。',
    currentAlt: '',
    location: 'body',
  }),
);

const seed = buildGrokbotVisualSeedPrompt({ page, images, primaryKeyword: '辦公室傢俬' });
const batch = buildGrokbotBatchPrompt({
  page,
  images,
  primaryKeyword: '辦公室傢俬',
  relatedKeywordsBySeed: {
    辦公室傢俬: ['訂造寫字樓傢俬', '香港辦公室設計', '會議枱訂造', '文件櫃工程', '開放式辦公位', '茶水間傢俬'],
  },
  imageSeedMap: Object.fromEntries(images.map((image) => [image.imageKey, '辦公室傢俬'])),
  existingAlts: ['香港寫字樓玻璃會議室與長木會議枱訂造'],
  visualByImageKey: Object.fromEntries(images.map((image) => [image.imageKey, '胡桃木飾面與玻璃間隔'])),
  entitiesByImageKey: Object.fromEntries(images.map((image) => [image.imageKey, '寫字樓會議室傢俬'])),
  competitorAltsBySeed: {
    辦公室傢俬: ['香港寫字樓玻璃會議桌與辦公傢俬訂造方案', '開放式辦公室茶水間木系傢俬設計'],
  },
});

function count(text: string): { cjk: number; ascii: number; chars: number } {
  const chars = [...text].length;
  let cjk = 0;
  for (const char of text) if (/[\u3400-\u9fff]/.test(char)) cjk += 1;
  return { cjk, ascii: chars - cjk, chars };
}

function tokens(text: string, cjkRate: number): number {
  const { cjk, ascii } = count(text);
  return Math.round(cjk * cjkRate + ascii / 4);
}

const seedText = `${seed.system}\n${seed.user}`;
const batchText = `${batch.system}\n${batch.user}`;

const IMAGE_LOW_TOKENS = 256;
const scenarios = [
  { imagesPerPage: 6, label: '每頁 6 張（一批）' },
  { imagesPerPage: 12, label: '每頁 12 張（兩批）' },
  { imagesPerPage: 20, label: '每頁 20 張（四批）' },
];

console.log('Prompt 字元：seed', count(seedText), 'batch', count(batchText));
console.log('估算 Token（CJK 1.2／ASCII 4 字元；圖片 low detail 256/張；輸出按實際 180/張）');
for (const scenario of scenarios) {
  const batches = Math.ceil(scenario.imagesPerPage / 6);
  const imagesInBatches = scenario.imagesPerPage;
  const inputTokens =
    batches * (tokens(seedText, 1.2) + tokens(batchText, 1.2) + IMAGE_LOW_TOKENS * Math.min(6, imagesInBatches)) +
    0;
  // 上面每批都按 6 張計已經接近上限；補回少於 6 張的差額
  const outputTokens = imagesInBatches * 180 + batches * 60;
  const cost = (inputTokens * 3) / 1_000_000 + (outputTokens * 15) / 1_000_000;
  console.log(
    `${scenario.label}: input≈${inputTokens.toLocaleString()} tok, output≈${outputTokens.toLocaleString()} tok, US$${cost.toFixed(4)}, 76 站≈US$${(cost * 76).toFixed(2)}`,
  );
}
