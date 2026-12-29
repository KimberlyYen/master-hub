import { extractDateText } from "./brochureParser";

// 報名日期提醒的核心邏輯（純函式，伺服器與測試共用）。
// 規則：當年度的報名日期還沒到（含尚未公告日期）就每天彙整提醒，直到報名截止為止。
// 日期一律以台灣時間（+08:00）解讀。

export type ReminderInput = {
  id: string;
  title: string;
  website?: string;
  /** 學校設定裡的「報名截止」欄位原文，例如「114/12/22–115/1/19 中午12:00」或「待公告」 */
  registrationDeadline?: string;
  /** 去年（參考年度）的報名日期原文，今年還沒公告時拿來提示 */
  reference?: string;
  status?: string;
};

export type ReminderItem = {
  id: string;
  title: string;
  website?: string;
  status: string;
  /** 報名開始（台灣時間 ISO）；只寫了截止日時沒有 */
  start?: string;
  /** 報名截止（台灣時間 ISO）；今年還沒公告時沒有 */
  end?: string;
  endHasTime?: boolean;
  /** 去年的報名日期，今年尚未公告時顯示 */
  reference?: string;
};

export type Phase = "notStarted" | "open" | "unannounced";

export type DigestEntry = {
  item: ReminderItem;
  phase: Phase;
  /** 距離開始報名還有幾天（只有 notStarted） */
  daysToStart?: number;
  /** 距離報名截止還有幾天（有公告截止日時） */
  daysToEnd?: number;
};

// 只有還沒報名的學校才需要提醒
const REMIND_STATUSES = new Set(["未開始", "報名中"]);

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

export type RegistrationWindow = {
  start?: { iso: string };
  end: { iso: string; hasTime: boolean };
};

/** 解析「報名截止」欄位。待公告、讀不出日期時回傳 null。 */
export function parseRegistrationWindow(text: string | undefined): RegistrationWindow | null {
  if (!text) return null;
  const normalized = extractDateText(text);
  if (!normalized) return null;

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

/** 去年的報名日期：讀得出來就整理成統一格式，讀不出來就不顯示。 */
function normalizeReference(text: string | undefined): string | undefined {
  return text ? (extractDateText(text) ?? undefined) : undefined;
}

export function buildReminderItems(inputs: ReminderInput[]): ReminderItem[] {
  const items: ReminderItem[] = [];
  for (const input of inputs) {
    const status = input.status ?? "未開始";
    if (!REMIND_STATUSES.has(status)) continue;

    const base = { id: input.id, title: input.title, website: input.website, status };
    const window = parseRegistrationWindow(input.registrationDeadline);
    if (window) {
      items.push({
        ...base,
        start: window.start?.iso,
        end: window.end.iso,
        endHasTime: window.end.hasTime,
      });
    } else {
      // 今年的日期還沒公告：仍然列入，提醒你留意公告
      items.push({ ...base, reference: normalizeReference(input.reference) });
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

/**
 * 整理「報名日期還沒到」的學校：
 * - 還沒開始報名、報名中（截止時間還沒過）、今年尚未公告日期，都列入。
 * - 已截止的不列。
 * 依下一個要到的日期由近到遠排序，尚未公告的排在最後。
 */
export function buildDigest(items: ReminderItem[], now: Date): DigestEntry[] {
  const entries: DigestEntry[] = [];
  for (const item of items) {
    if (!item.end) {
      entries.push({ item, phase: "unannounced" });
      continue;
    }
    if (now.getTime() > new Date(item.end).getTime()) continue;

    const daysToEnd = daysUntil(item.end, now);
    const daysToStart = item.start ? daysUntil(item.start, now) : undefined;
    if (daysToStart !== undefined && daysToStart > 0) {
      entries.push({ item, phase: "notStarted", daysToStart, daysToEnd });
    } else {
      entries.push({ item, phase: "open", daysToEnd });
    }
  }

  const next = (e: DigestEntry) => new Date(e.phase === "notStarted" ? e.item.start! : e.item.end!).getTime();
  return entries.sort((a, b) => {
    if (a.phase === "unannounced" || b.phase === "unannounced") {
      return a.phase === b.phase ? a.item.title.localeCompare(b.item.title, "zh-Hant") : a.phase === "unannounced" ? 1 : -1;
    }
    return next(a) - next(b);
  });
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
  if (e.phase === "unannounced") return "📢 尚未公告日期";
  if (e.phase === "notStarted") return `🟢 ${countdown(e.daysToStart!, "開始報名")}`;
  const days = e.daysToEnd!;
  const icon = days === 0 ? "🔴" : days <= 3 ? "🟠" : days <= 7 ? "🟡" : "⚪";
  return `${icon} 報名中・${countdown(days, "截止")}`;
}

function safeUrl(url: string | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

export function buildReminderMessage(entries: DigestEntry[], label?: string): string {
  const lines = [
    `⏰ <b>報名日期提醒</b>（${entries.length} 項還沒到報名截止）${label ? `　${esc(label)}` : ""}`,
    "",
  ];
  for (const e of entries) {
    const url = safeUrl(e.item.website);
    const title = esc(e.item.title);
    lines.push(`${headline(e)}　${url ? `<a href="${esc(url)}">${title}</a>` : title}`);

    if (e.phase === "unannounced") {
      lines.push(
        e.item.reference
          ? `　　去年：${esc(e.item.reference)}（今年尚未公告）`
          : "　　今年的報名日期尚未公告"
      );
      continue;
    }
    const parts: string[] = [];
    if (e.item.start) parts.push(`開始 ${formatDue(e.item.start, false)}`);
    parts.push(`截止 ${formatDue(e.item.end!, !!e.item.endHasTime)}`);
    lines.push(`　　${parts.join("　")}`);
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
      registrationDeadline: text(e.registrationDeadline, 120),
      reference: text(e.reference, 120),
      status: text(e.status, 20),
    });
  }
  return out;
}
