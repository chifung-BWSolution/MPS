/**
 * 綠幕去背（純邏輯，沒有 DOM）。
 *
 * Gemini 圖片模型輸出的是普通點陣圖，沒有 alpha 通道，所以「透明底」的作法
 * 是請模型把主體放在純色綠幕上，回到瀏覽器再把綠幕 key 成透明。
 * 這裡只做像素運算，方便用 Node 直接測。
 */

export interface ChromaKeyOptions {
  /** 綠幕顏色，例如 #00b140。 */
  keyHex: string;
  /** 0–100：越高越寬鬆，越多接近綠色的像素被去掉。 */
  tolerance: number;
  /** 去掉邊緣殘留的綠色光暈。 */
  despill: boolean;
}

export interface ChromaKeyStats {
  /** 被判定為完全透明的像素比例（0–1）。 */
  transparentRatio: number;
  /** 介於半透明之間的邊緣像素比例（0–1）。 */
  edgeRatio: number;
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const match = /^#?([0-9a-fA-F]{6})$/.exec((hex || '').trim());
  if (!match) return { r: 0, g: 0, b: 0 };
  const value = Number.parseInt(match[1], 16);
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff };
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 就地改寫 alpha 通道，並把邊緣的綠色壓掉。
 * 顏色的距離用 0–1 的正規化歐氏距離，門檻由 tolerance 推出。
 */
export function keyOutChroma(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: ChromaKeyOptions,
): ChromaKeyStats {
  const total = width * height;
  if (total <= 0 || data.length < total * 4) {
    return { transparentRatio: 0, edgeRatio: 0 };
  }

  const key = parseHexColor(options.keyHex);
  const tolerance = Math.min(100, Math.max(0, options.tolerance)) / 100;
  // 內圈全透明、外圈全不透明，中間做柔邊，避免鋸齒。
  const inner = 0.06 + 0.32 * tolerance;
  const outer = inner + 0.1 + 0.2 * tolerance;

  let transparent = 0;
  let edge = 0;

  for (let index = 0; index < total * 4; index += 4) {
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    const dr = (r - key.r) / 255;
    const dg = (g - key.g) / 255;
    const db = (b - key.b) / 255;
    const distance = Math.sqrt(dr * dr + dg * dg + db * db);
    const matte = smoothstep(inner, outer, distance);
    const alpha = Math.round(matte * data[index + 3]);
    data[index + 3] = alpha;

    if (alpha === 0) transparent += 1;
    else if (alpha < 255) edge += 1;

    if (options.despill && alpha > 0) {
      const limit = (r + b) / 2;
      if (g > limit) {
        // 完全變回主體顏色的像素也要輕微去綠，否則邊緣會有綠線。
        const strength = 1 - matte * 0.35;
        data[index + 1] = Math.round(g - (g - limit) * Math.min(1, strength));
      }
    }
  }

  return {
    transparentRatio: transparent / total,
    edgeRatio: edge / total,
  };
}

/**
 * 綠幕 key 得乾不乾淨：透明區域太少代表模型根本沒有給綠幕
 * （或主體填滿畫面），這時應該叫使用者換純色底或重試，不要硬存一張假的透明 PNG。
 */
export function isChromaKeyUsable(stats: ChromaKeyStats): boolean {
  return stats.transparentRatio >= 0.02;
}
