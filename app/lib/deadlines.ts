import { extractDateText } from "./brochureParser";

// 報名日期提醒的核心邏輯（純函式，伺服器與測試共用）。
// 規則：報名時間在未來半年（180 天）內會發生的學校，每天彙整提醒。
// 報名期間已經過了的（例如去年的日期），依每年同一時間推算下一次，標示「預估」。
// 日期一律以台灣時間（+08:00）解讀。

export type ReminderInput = {
  id: string;
  title: string;
  website?: string;
  /** 學校設定裡的「報名開始」欄位原文，例如「115/3/23」 */
  registrationStart?: string;
  /** 學校設定裡的「報名截止」欄位原文，例如「114/12/22–115/1/19 中午12:00」或「待公告」 */
  registrationDeadline?: string;
  /** 去年（參考年度）的報名日期原文，今年還沒公告時拿來提示 */
  reference?: string;
  /** 學校設定裡的「放榜日期」欄位原文，例如「115/4/20 下午5:00」 */
  resultDate?: string;
  status?: string;
};

export type ReminderItem = {
  id: string;
  title: string;
  website?: string;
  status: string;
  /** 報名開始（台灣時間 ISO）；只寫了截止日時沒有 */
  start?: string;
  /** 報名截止（台灣時間 ISO）；只知道開始日、截止日還沒公告時沒有 */
  end?: string;
  endHasTime?: boolean;
  /** 日期來源：今年的欄位，或去年的參考日期 */
  source: "current" | "reference";
  /** 放榜時間（台灣時間 ISO）；欄位沒填或讀不出日期時沒有 */
  result?: string;
  resultHasTime?: boolean;
};

export type Phase = "notStarted" | "open";

export type DigestEntry = {
  item: ReminderItem;
  phase: Phase;
  /** 實際用來提醒的日期（過期的已推算到下一次） */
  start?: string;
  /** 沒有公告截止日時，以開始日當天結束代替（只用來判斷何時過期） */
  end: string;
  endKnown: boolean;
  /** 距離開始報名還有幾天（只有 notStarted） */
  daysToStart?: number;
  daysToEnd: number;
  /** 依去年日期推算的，不是正式公告 */
  estimated: boolean;
  /** 放榜時間（已跟著報名期間推算到同一年）；沒填時沒有 */
  result?: string;
  resultHasTime?: boolean;
};

/** 只提醒未來這麼多天內會發生的報名 */
export const HORIZON_DAYS = 180;
/** 顯示用的說法，要和 HORIZON_DAYS 一致 */
export const HORIZON_LABEL = "半年";

// 只有還沒報名的學校才需要提醒
const REMIND_STATUSES = new Set(["未開始", "報名中"]);
// 已經報名、在等放榜的學校：只提醒放榜時間
const RESULT_STATUSES = new Set(["已報名", "審查中", "待面試", "已面試", "放榜等待"]);

const TW_OFFSET_MS = 8 * 3600 * 1000;
const DEFAULT_END_HOUR = 23;
const DEFAULT_END_MINUTE = 59;

type Ymd = { y: number; m: number; d: number };

function parseRocDate(text: string): Ymd | null {
  const m = text.match(/^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) return null;
  const y = Number(m[1]) + 1911;
  const month = Number(m[2]);
  const d = Number(m[3]);
  const check = new Date(Date.UTC(y, month - 1, d));
  // 2/30 之類的不存在日期
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return { y, m: month, d };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toIso(date: Ymd, hour: number, minute: number): string {
  return `${date.y}-${pad(date.m)}-${pad(date.d)}T${pad(hour)}:${pad(minute)}:00+08:00`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const MD = String.raw`(\d{1,2})\s*(?:月|\/|\.)\s*(\d{1,2})\s*日?`;
// 沒寫年份的日期：「1/25」「1月25日」「1/25–2/10」「1/25–30」。前面不能緊接數字或斜線，避免誤抓「115/2/30」的一部分
const YEARLESS = new RegExp(
  `^\\D*?(?<![\\d/.])${MD}(?:\\s*[–—\\-~～至到起]+\\s*(?:(\\d{1,2})\\s*(?:月|\\/|\\.)\\s*)?(\\d{1,2})\\s*日?)?`
);

export type RegistrationWindow = {
  start?: { iso: string };
  end: { iso: string; hasTime: boolean };
};

/** 解析「報名截止」欄位。待公告、讀不出日期時回傳 null。 */
export function parseRegistrationWindow(
  text: string | undefined,
  now: Date = new Date()
): RegistrationWindow | null {
  if (!text) return null;
  const normalized = extractDateText(text);
  if (!normalized) return parseYearlessWindow(text, now);

  const m = normalized.match(
    /^(\d+\/\d+\/\d+)(?:–(\d+\/\d+\/\d+))?(?:\s+(上午|中午|下午|晚上)?(\d{1,2}):(\d{2}))?$/
  );
  if (!m) return null;

  // 只有一個日期時視為截止日
  const endDate = parseRocDate(m[2] ?? m[1]);
  const startDate = m[2] ? parseRocDate(m[1]) : null;
  if (!endDate) return null;

  let hour = DEFAULT_END_HOUR;
  let minute = DEFAULT_END_MINUTE;
  let hasTime = false;
  if (m[4] !== undefined) {
    hour = Number(m[4]);
    minute = Number(m[5]);
    if ((m[3] === "下午" || m[3] === "晚上") && hour < 12) hour += 12;
    if (hour > 23 || minute > 59) return null;
    hasTime = true;
  }

  return {
    start: startDate ? { iso: toIso(startDate, 0, 0) } : undefined,
    end: { iso: toIso(endDate, hour, minute), hasTime },
  };
}

/**
 * 只寫了月日、沒寫年份的日期，年份先取「今年」（台灣時間）；
 * 如果已經過了，彙整時會自動推算到明年同一天。
 */
function parseYearlessWindow(text: string, now: Date): RegistrationWindow | null {
  const m = text.match(YEARLESS);
  if (!m) return null;
  const year = new Date(now.getTime() + TW_OFFSET_MS).getUTCFullYear();

  const startMonth = Number(m[1]);
  const startDay = Number(m[2]);
  if (startMonth < 1 || startMonth > 12 || startDay < 1 || startDay > daysInMonth(year, startMonth)) {
    return null;
  }

  // m[4] 有值代表寫了結束日；「1/25–30」只寫日時，月份沿用開始的月份
  const hasRange = m[4] !== undefined;
  const endMonth = hasRange ? Number(m[3] ?? m[1]) : startMonth;
  const endDay = hasRange ? Number(m[4]) : startDay;
  if (endMonth < 1 || endMonth > 12) return null;

  // 結束早於開始代表跨年，例如「12/20–1/10」
  const endYear = endMonth < startMonth || (endMonth === startMonth && endDay < startDay) ? year + 1 : year;
  if (endDay < 1 || endDay > daysInMonth(endYear, endMonth)) return null;

  return {
    start: hasRange ? { iso: toIso({ y: year, m: startMonth, d: startDay }, 0, 0) } : undefined,
    end: {
      iso: toIso({ y: endYear, m: endMonth, d: endDay }, DEFAULT_END_HOUR, DEFAULT_END_MINUTE),
      hasTime: false,
    },
  };
}

/** 「報名開始」欄位只取日期（開始時間不影響提醒）。 */
function parseStartDate(text: string | undefined, now: Date): string | null {
  const w = parseRegistrationWindow(text, now);
  if (!w) return null;
  const iso = w.start?.iso ?? w.end.iso;
  return `${iso.slice(0, 10)}T00:00:00+08:00`;
}

/**
 * 報名時間的來源，依序：
 * 1. 今年的「報名開始」與「報名截止」欄位（開始日欄位優先於截止欄位裡的區間開頭）；
 * 2. 只填了開始日、截止日還沒公告：只提醒開始；
 * 3. 兩個欄位都讀不出日期（待公告）：改用去年的參考日期。
 * 都沒有日期的學校無法判斷報名時間，不列入。
 */
export function buildReminderItems(inputs: ReminderInput[], now: Date = new Date()): ReminderItem[] {
  const items: ReminderItem[] = [];
  for (const input of inputs) {
    const status = input.status ?? "未開始";
    const result = parseRegistrationWindow(input.resultDate, now)?.end;
    const resultFields = result ? { result: result.iso, resultHasTime: result.hasTime } : {};
    const base = { id: input.id, title: input.title, website: input.website, status, ...resultFields };

    if (RESULT_STATUSES.has(status)) {
      // 沒有放榜日期就沒有東西可提醒
      if (result) items.push({ ...base, source: "current" });
      continue;
    }
    if (!REMIND_STATUSES.has(status)) continue;

    const deadline = parseRegistrationWindow(input.registrationDeadline, now);
    const ownStart = parseStartDate(input.registrationStart, now);

    if (deadline) {
      const rangeStart = deadline.start?.iso;
      // 開始日欄位晚於截止日時是填錯，忽略它
      const start = ownStart && ownStart < deadline.end.iso ? ownStart : rangeStart;
      items.push({ ...base, start, end: deadline.end.iso, endHasTime: deadline.end.hasTime, source: "current" });
    } else if (ownStart) {
      items.push({ ...base, start: ownStart, source: "current" });
    } else {
      const ref = parseRegistrationWindow(input.reference, now);
      if (ref) {
        items.push({
          ...base,
          start: ref.start?.iso,
          end: ref.end.iso,
          endHasTime: ref.end.hasTime,
          source: "reference",
        });
      }
    }
  }
  return items;
}

function dayNumber(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day) / 86400000;
}

/** 以台灣日曆日計算還有幾天（今天為 0，過期為負數）。 */
export function daysUntil(dueIso: string, now: Date): number {
  const tw = new Date(now.getTime() + TW_OFFSET_MS);
  const today = dayNumber(tw.getUTCFullYear(), tw.getUTCMonth() + 1, tw.getUTCDate());
  const due = dayNumber(Number(dueIso.slice(0, 4)), Number(dueIso.slice(5, 7)), Number(dueIso.slice(8, 10)));
  return due - today;
}

/** 把台灣時間 ISO 字串的年份加 n 年（2/29 在非閏年變成 2/28）。 */
function shiftYears(iso: string, n: number): string {
  if (n === 0) return iso;
  const y = Number(iso.slice(0, 4)) + n;
  const m = Number(iso.slice(5, 7));
  const d = Math.min(Number(iso.slice(8, 10)), daysInMonth(y, m));
  return `${y}-${pad(m)}-${pad(d)}${iso.slice(10)}`;
}

/**
 * 整理「未來 HORIZON_DAYS 天內會發生」的報名：
 * - 報名期間還沒結束的，照原日期；已經結束的，依每年同一時間推算下一次（標示預估）。
 * - 已經在報名中（開始日已過）的一律列入；還沒開始的，開始日（只知道截止日時看截止日）
 *   超過 HORIZON_DAYS 天以後的不列。
 * 依下一個要到的日期由近到遠排序。
 */
export function buildDigest(items: ReminderItem[], now: Date): DigestEntry[] {
  const entries: DigestEntry[] = [];
  for (const item of items) {
    if (!item.end && !item.start) continue; // 舊版快照（尚未公告的項目）沒有日期，無法判斷

    // 沒有公告截止日時，開始日當天結束就算過期
    const endBase = item.end ?? `${item.start!.slice(0, 10)}T23:59:00+08:00`;
    let years = 0;
    while (years < 10 && new Date(shiftYears(endBase, years)).getTime() < now.getTime()) years++;
    if (new Date(shiftYears(endBase, years)).getTime() < now.getTime()) continue;

    const start = item.start ? shiftYears(item.start, years) : undefined;
    const end = shiftYears(endBase, years);
    const daysToStart = start ? daysUntil(start, now) : undefined;
    const notStarted = daysToStart !== undefined && daysToStart > 0;

    const running = start !== undefined && !notStarted;
    if (!running && daysUntil(notStarted ? start! : end, now) > HORIZON_DAYS) continue;

    entries.push({
      item,
      phase: notStarted ? "notStarted" : "open",
      start,
      end,
      endKnown: !!item.end,
      daysToStart: notStarted ? daysToStart : undefined,
      daysToEnd: daysUntil(end, now),
      estimated: item.source === "reference" || years > 0,
      result: item.result ? shiftYears(item.result, years) : undefined,
      resultHasTime: item.resultHasTime,
    });
  }

  const next = (e: DigestEntry) => new Date(e.phase === "notStarted" ? e.start! : e.end).getTime();
  return entries.sort((a, b) => next(a) - next(b));
}

export type ResultEntry = {
  item: ReminderItem;
  result: string;
  hasTime: boolean;
  days: number;
};

/** 已報名、在等放榜的學校：放榜日在未來 HORIZON_DAYS 天內（含今天）的，由近到遠。 */
export function buildResultDigest(items: ReminderItem[], now: Date): ResultEntry[] {
  const entries: ResultEntry[] = [];
  for (const item of items) {
    if (!RESULT_STATUSES.has(item.status) || !item.result) continue;
    const days = daysUntil(item.result, now);
    if (days < 0 || days > HORIZON_DAYS) continue;
    entries.push({ item, result: item.result, hasTime: !!item.resultHasTime, days });
  }
  return entries.sort((a, b) => a.result.localeCompare(b.result));
}

// ── Telegram 訊息 ────────────────────────────────────────────────────────────

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function formatDue(iso: string, hasTime: boolean): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const time = hasTime ? ` ${iso.slice(11, 16)}` : "";
  return `${y - 1911}/${m}/${d}（${weekday}）${time}`.trim();
}

function countdown(days: number, suffix: string): string {
  return days === 0 ? `今天${suffix}` : days === 1 ? `明天${suffix}` : `${days} 天後${suffix}`;
}

function headline(e: DigestEntry): string {
  const tag = e.estimated ? "（預估）" : "";
  if (e.phase === "notStarted") return `🟢 ${countdown(e.daysToStart!, "開始報名")}${tag}`;
  // 只知道開始日：到了開始日當天就是「今天開始報名」
  if (!e.endKnown) return `🟢 今天開始報名${tag}`;
  const days = e.daysToEnd;
  const icon = days === 0 ? "🔴" : days <= 3 ? "🟠" : days <= 7 ? "🟡" : "⚪";
  return `${icon} 報名中・${countdown(days, "截止")}${tag}`;
}

function safeUrl(url: string | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

export function buildReminderMessage(
  entries: DigestEntry[],
  label?: string,
  results: ResultEntry[] = []
): string {
  const who = label ? `　${esc(label)}` : "";
  const lines = [
    entries.length
      ? `⏰ <b>報名日期提醒</b>（未來${HORIZON_LABEL}內 ${entries.length} 間）${who}`
      : `📣 <b>放榜提醒</b>（未來${HORIZON_LABEL}內 ${results.length} 間）${who}`,
    "",
  ];
  for (const e of entries) {
    const url = safeUrl(e.item.website);
    const title = esc(e.item.title);
    // 每個項目：狀態、學校、開始、截止、放榜（沒有的就少一行）
    lines.push(headline(e));
    lines.push(url ? `<a href="${esc(url)}">${title}</a>` : title);
    if (e.start) lines.push(`開始 ${formatDue(e.start, false)}`);
    lines.push(e.endKnown ? `截止 ${formatDue(e.end, !!e.item.endHasTime)}` : "截止日待公告");
    if (e.result) lines.push(`放榜 ${formatDue(e.result, !!e.resultHasTime)}`);
  }
  if (results.length) {
    if (entries.length) lines.push("", `📣 <b>等放榜</b>（${results.length} 間）`, "");
    for (const r of results) {
      const url = safeUrl(r.item.website);
      const title = esc(r.item.title);
      lines.push(`📣 ${countdown(r.days, "放榜")}`);
      lines.push(url ? `<a href="${esc(url)}">${title}</a>` : title);
      lines.push(`放榜 ${formatDue(r.result, r.hasTime)}`);
    }
  }
  if (entries.some((e) => e.estimated)) {
    lines.push("", "※ 標「預估」的是依去年的報名日期推算，今年的正式日期請留意公告。");
  }
  return lines.join("\n");
}

// ── 伺服器收到的資料檢查 ─────────────────────────────────────────────────────

const MAX_INPUTS = 300;

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** 瀏覽器送來的資料不可信：型別、長度、數量都檢查。 */
export function sanitizeInputs(raw: unknown): ReminderInput[] {
  if (!Array.isArray(raw)) return [];
  const out: ReminderInput[] = [];
  for (const entry of raw.slice(0, MAX_INPUTS)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const id = text(e.id, 80);
    const title = text(e.title, 120);
    if (!id || !title) continue;
    out.push({
      id,
      title,
      website: safeUrl(text(e.website, 300)) ?? undefined,
      registrationStart: text(e.registrationStart, 120),
      registrationDeadline: text(e.registrationDeadline, 120),
      reference: text(e.reference, 120),
      resultDate: text(e.resultDate, 120),
      status: text(e.status, 20),
    });
  }
  return out;
}
