import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// 伺服器端讀取使用者輸入的網址並轉成純文字。
// 使用者可輸入任意網址，所以要擋掉內網位址（SSRF），並限制轉址次數、大小與時間。

export const MAX_REDIRECTS = 3;
export const MAX_BYTES = 2 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 10_000;

export class PageFetchError extends Error {}

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/(p|div|li|tr|h[1-6]|table|section|article|ul|ol)>|<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .split("\n")
    .map((line) => line.replace(/[ \t 　]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function extractTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? htmlToText(m[1]).replace(/\n/g, " ") : "";
}

/** 內網、迴圈、保留網段一律視為不可連線。 */
export function isBlockedAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (version === 6) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isBlockedAddress(mapped[1]);
    return (
      v === "::" ||
      v === "::1" ||
      v.startsWith("fc") ||
      v.startsWith("fd") ||
      /^fe[89ab]/.test(v)
    );
  }
  return true;
}

async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PageFetchError("網址格式不正確");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PageFetchError("只支援 http 與 https 網址");
  }
  if (url.username || url.password) {
    throw new PageFetchError("網址不可包含帳號密碼");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true }).catch(() => {
        throw new PageFetchError("找不到主機");
      })).map((a) => a.address);

  if (!addresses.length || addresses.some(isBlockedAddress)) {
    throw new PageFetchError("不允許讀取內部網路位址");
  }
  return url;
}

function detectCharset(contentType: string, head: string): string {
  const fromHeader = contentType.match(/charset=([\w-]+)/i)?.[1];
  const fromMeta = head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  return (fromHeader ?? fromMeta ?? "utf-8").toLowerCase();
}

async function readLimited(res: Response): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new PageFetchError("網頁內容超過 2MB，無法讀取");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export type FetchedPage = { text: string; title: string; finalUrl: string };

export async function fetchPublicPage(rawUrl: string): Promise<FetchedPage> {
  let url = await assertPublicHttpUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
          Accept: "text/html,application/xhtml+xml,text/plain",
          "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.5",
        },
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      throw new PageFetchError(
        name === "TimeoutError" ? "連線逾時（10 秒）" : "無法連線到該網址"
      );
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new PageFetchError("網站轉址異常");
      url = await assertPublicHttpUrl(new URL(location, url).toString());
      continue;
    }
    if (!res.ok) throw new PageFetchError(`網站回應 HTTP ${res.status}`);

    const contentType = res.headers.get("content-type") ?? "";
    if (!/text\/(html|plain)|application\/xhtml/i.test(contentType)) {
      throw new PageFetchError("此網址不是網頁（PDF 或圖片請改用上傳）");
    }

    const bytes = await readLimited(res);
    const head = new TextDecoder("latin1").decode(bytes.slice(0, 2048));
    let html: string;
    try {
      html = new TextDecoder(detectCharset(contentType, head)).decode(bytes);
    } catch {
      html = new TextDecoder("utf-8").decode(bytes);
    }
    return { text: htmlToText(html), title: extractTitle(html), finalUrl: url.toString() };
  }
  throw new PageFetchError("網站轉址次數過多");
}
