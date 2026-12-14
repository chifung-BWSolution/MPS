/**
 * 從圖片位元組直接讀寬高（PNG / JPEG / WebP）。
 *
 * 為什麼要自己讀：三個 provider 回的格式不固定（Magnific 會回 WebP），
 * 而上層要拿尺寸做顯示與「放大到多大」的計算，不能只認 PNG。
 */

export interface ImageSize {
  width: number;
  height: number;
}

function readPng(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function readJpeg(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const size = view.getUint16(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    offset += 2 + size;
  }
  return null;
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function readWebp(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 30) return null;
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== "RIFF" || webp !== "WEBP") return null;

  // 逐一掃 chunk，找 VP8X / VP8L / VP8。
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunk = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const size = bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24);
    const body = offset + 8;

    if (chunk === "VP8X" && body + 10 <= bytes.length) {
      return { width: 1 + readUint24LE(bytes, body + 4), height: 1 + readUint24LE(bytes, body + 7) };
    }
    if (chunk === "VP8L" && body + 5 <= bytes.length) {
      // 5 bits 寬、14 bits 高，little-endian bit packing。
      const bits = bytes[body + 1] | (bytes[body + 2] << 8) | (bytes[body + 3] << 16) | (bytes[body + 4] << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 " && body + 10 <= bytes.length) {
      return {
        width: (bytes[body + 6] | (bytes[body + 7] << 8)) & 0x3fff,
        height: (bytes[body + 8] | (bytes[body + 9] << 8)) & 0x3fff,
      };
    }
    offset = body + size + (size % 2);
  }
  return null;
}

export function readImageSize(bytes: Uint8Array): ImageSize | null {
  return readPng(bytes) || readJpeg(bytes) || readWebp(bytes);
}
