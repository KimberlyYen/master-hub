// 在瀏覽器端讀取 PDF：先取文字層，掃描檔改輸出頁面圖片交給 OCR。
// pdfjs-dist 只能在瀏覽器執行，一律動態載入。

// 文字層讀取很快，簡章常有數十頁（每個系所一頁以上），所以讀多一點
export const PDF_MAX_TEXT_PAGES = 120;
// 掃描檔要逐頁 OCR，頁數太多會很慢
export const PDF_MAX_OCR_PAGES = 8;
// 文字層少於這個字數視為掃描檔，需要 OCR
export const PDF_MIN_TEXT_LENGTH = 40;

async function openPdf(file: File) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url
  ).toString();
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data }).promise;
}

export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

// 部分 PDF 的文字層用康熙部首（U+2F00–2FDF）與相容漢字（U+F900–FAFF）取代一般漢字，
// 例如「⼤」不等於「大」。只轉這兩個區段，全形標點維持原樣。
export function normalizeCjkRadicals(text: string): string {
  return text.replace(/[⼀-⿟豈-﫿]/g, (ch) => ch.normalize("NFKC"));
}

/** 取出前 PDF_MAX_TEXT_PAGES 頁的文字層，同一行的文字接在一起、行與行用換行分隔。 */
export async function extractPdfText(file: File): Promise<string> {
  const pdf = await openPdf(file);
  const pages = Math.min(pdf.numPages, PDF_MAX_TEXT_PAGES);
  const out: string[] = [];

  for (let n = 1; n <= pages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    let line = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      line += item.str;
      if (item.hasEOL) {
        out.push(line);
        line = "";
      }
    }
    if (line) out.push(line);
  }
  return normalizeCjkRadicals(out.join("\n"));
}

/** 將前 PDF_MAX_OCR_PAGES 頁轉成 PNG，供掃描檔 OCR 使用。 */
export async function renderPdfPages(file: File): Promise<Blob[]> {
  const pdf = await openPdf(file);
  const pages = Math.min(pdf.numPages, PDF_MAX_OCR_PAGES);
  const blobs: Blob[] = [];

  for (let n = 1; n <= pages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    );
    if (blob) blobs.push(blob);
  }
  return blobs;
}
