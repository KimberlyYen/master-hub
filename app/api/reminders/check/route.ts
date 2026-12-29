import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { runReminders } from "../../../lib/reminderRunner";
import { getReminderStore, ReminderStorageError } from "../../../lib/reminderStore";
import { sendTelegramMessage } from "../../../lib/telegram";
import { readNotifyConfig } from "../../config/notify/route";

// POST：立即把「我的」提醒彙整傳到 Telegram（和每天的排程用同一套規則）
export async function POST() {
  const session = await auth();
  const userKey = session?.user?.email?.trim().toLowerCase();
  if (!userKey) {
    return NextResponse.json({ error: "登入 Google 帳號後才能使用 Telegram 日期提醒。" }, { status: 403 });
  }

  const config = await readNotifyConfig();
  if (!config.telegramToken || !config.telegramChatId) {
    return NextResponse.json({ error: "尚未設定 Telegram，請先在上方「通知設定」填寫並測試。" }, { status: 400 });
  }
  const { telegramToken, telegramChatId } = config;

  try {
    const results = await runReminders({
      store: getReminderStore(),
      send: (message) => sendTelegramMessage(telegramToken, telegramChatId, message),
      now: new Date(),
      userKey,
    });
    const failed = results.find((r) => r.error);
    if (failed) return NextResponse.json({ error: failed.error }, { status: 502 });
    return NextResponse.json({ ok: true, sent: results.reduce((n, r) => n + (r.sent ? r.count : 0), 0) });
  } catch (e) {
    if (e instanceof ReminderStorageError) return NextResponse.json({ error: e.message }, { status: 503 });
    return NextResponse.json({ error: "檢查提醒失敗" }, { status: 500 });
  }
}
