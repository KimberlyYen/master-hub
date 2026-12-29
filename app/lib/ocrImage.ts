// 圖片 OCR 前處理（只在瀏覽器執行）。
// 簡章截圖常有淡色浮水印、很寬的字距，直接辨識會漏字：
// 放大後轉灰階再二值化，淡色浮水印與底色會變成白色，只留深色文字。

export type OcrVariant = { scale: number; threshold: number };

// 不同參數各有漏讀，多跑幾組再合併，讀到的機率比任何單一設定高
export const OCR_VARIANTS: OcrVariant[] = [
  // 第一組是合併時的底，實測這組最準
  { scale: 2, threshold: 150 },
  { scale: 1.5, threshold: 170 },
  { scale: 2, threshold: 200 },
];

const MAX_WIDTH = 3000;

export async function preprocessForOcr(source: Blob, variant: OcrVariant): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  // 原圖已經很大就不再放大，避免記憶體吃太多
  const scale = Math.max(1, Math.min(variant.scale, MAX_WIDTH / bitmap.width));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const luma = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const v = luma < variant.threshold ? 0 : 255;
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("canvas export failed");
  return blob;
}
