/** 將 canvas 轉為 24-bit 未壓縮 BMP（瀏覽器 canvas 不支援 toBlob('image/bmp')）。 */
export async function canvasToBmpBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('瀏覽器不支援 BMP 匯出');

  const width = canvas.width;
  const height = canvas.height;
  const source = context.getImageData(0, 0, width, height).data;
  // 每行以 4 bytes 對齊
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelSize = rowSize * height;
  const buffer = new ArrayBuffer(54 + pixelSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  bytes[0] = 0x42; // B
  bytes[1] = 0x4d; // M
  view.setUint32(2, 54 + pixelSize, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true); // BITMAPINFOHEADER
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bpp
  view.setUint32(34, pixelSize, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);

  // BMP 的像素由下往上儲存，順序為 BGR
  for (let y = 0; y < height; y += 1) {
    const sourceRow = (height - 1 - y) * width * 4;
    const targetRow = 54 + y * rowSize;
    for (let x = 0; x < width; x += 1) {
      const sourceIndex = sourceRow + x * 4;
      const targetIndex = targetRow + x * 3;
      bytes[targetIndex] = source[sourceIndex + 2];
      bytes[targetIndex + 1] = source[sourceIndex + 1];
      bytes[targetIndex + 2] = source[sourceIndex];
    }
  }

  return new Blob([buffer], { type: 'image/bmp' });
}
