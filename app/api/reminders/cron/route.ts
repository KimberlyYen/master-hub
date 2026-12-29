import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runReminders } from "../../../lib/reminderRunner";
import { getReminderStore, ReminderStorageError } from "../../../lib/reminderStore";
import { sendTelegramMessage } from "../../../lib/telegram";
import { readNotifyConfig } from "../../config/notify/route";

function secretMatches(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// GET：由 Vercel Cron 每天呼叫（Vercel 會自動帶 Authorization: Bearer CRON_SECRET）。
// 加 ?dryRun=1 只回傳會發的內容，不發送也不記錄。
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    // 這個路徑不需登入，沒有密鑰保護就等於任何人都能觸發
    return NextResponse.json({ error: "CRON_SECRET 未設定" }, { status: 503 });
  }
  if (secret && !secretMatches(req.headers.get("authorization"), secret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  const config = await readNotifyConfig();
  if (!dryRun && !(config.telegramToken && config.telegramChatId)) {
    return NextResponse.json({ ok: false, error: "尚未設定 Telegram" }, { status: 400 });
  }

  try {
    const results = await runReminders({
      store: getReminderStore(),
      send: (message) => sendTelegramMessage(config.telegramToken!, config.telegramChatId!, message),
      now: new Date(),
      dryRun,
    });
    return NextResponse.json({
      ok: results.every((r) => !r.error),
      dryRun,
      results: results.map((r) => (dryRun ? r : { userKey: r.userKey, count: r.count, sent: r.sent, error: r.error })),
      ranAt: new Date().toISOString(),
    });
  } catch (e) {
    if (e instanceof ReminderStorageError) return NextResponse.json({ ok: false, error: e.message }, { status: 503 });
    return NextResponse.json({ ok: false, error: "排程執行失敗" }, { status: 500 });
  }
}
