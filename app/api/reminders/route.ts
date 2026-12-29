import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { buildDigest, formatDue } from "../../lib/deadlines";
import { syncSnapshot } from "../../lib/reminderRunner";
import { getReminderStore, ReminderStorageError } from "../../lib/reminderStore";
import { readNotifyConfig } from "../config/notify/route";

// 只有登入的 Google 帳號可以同步與查看提醒。
// 訪客資料只存在本機瀏覽器，而且任何人都能成為訪客，若允許訪客寫入，
// 誰都能把任意文字塞進你的 Telegram，所以訪客一律拒絕。
async function loggedInUserKey(): Promise<string | null> {
  const session = await auth();
  return session?.user?.email?.trim().toLowerCase() || null;
}

const GUEST_ERROR = "登入 Google 帳號後才能使用 Telegram 日期提醒（訪客資料只存在本機）。";

function storageError(e: unknown) {
  if (e instanceof ReminderStorageError) {
    return NextResponse.json({ error: e.message }, { status: 503 });
  }
  return NextResponse.json({ error: "提醒資料處理失敗" }, { status: 500 });
}

async function telegramConfigured(): Promise<boolean> {
  const c = await readNotifyConfig();
  return !!(c.telegramToken && c.telegramChatId);
}

// GET：目前同步到伺服器的提醒排程
export async function GET() {
  const userKey = await loggedInUserKey();
  if (!userKey) return NextResponse.json({ error: GUEST_ERROR }, { status: 403 });

  try {
    const snap = await getReminderStore().get(userKey);
    const entries = buildDigest(snap?.items ?? [], new Date());
    const upcoming = entries.slice(0, 12).map((e) => ({
      title: e.item.title,
      phase: e.phase,
      daysToStart: e.daysToStart,
      daysToEnd: e.daysToEnd,
      start: e.item.start ? formatDue(e.item.start, false) : null,
      end: e.item.end ? formatDue(e.item.end, !!e.item.endHasTime) : null,
      reference: e.item.reference ?? null,
    }));

    return NextResponse.json({
      telegram: await telegramConfigured(),
      updatedAt: snap?.updatedAt ?? null,
      total: entries.length,
      upcoming,
    });
  } catch (e) {
    return storageError(e);
  }
}

// POST：瀏覽器把學校的報名日期與狀態同步上來
export async function POST(req: NextRequest) {
  const userKey = await loggedInUserKey();
  if (!userKey) return NextResponse.json({ error: GUEST_ERROR }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  try {
    const snap = await syncSnapshot(getReminderStore(), userKey, body.items, new Date());
    return NextResponse.json({ ok: true, count: snap.items.length });
  } catch (e) {
    return storageError(e);
  }
}
