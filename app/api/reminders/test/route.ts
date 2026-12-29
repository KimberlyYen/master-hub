import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { readReminderTelegram, REMINDER_TELEGRAM_MISSING } from "../../../lib/reminderTelegram";
import { sendTelegramMessage } from "../../../lib/telegram";

// POST：傳一句固定的測試訊息到「報名日期提醒」專用的機器人，確認 token 與 Chat ID 設對了。
// 需要登入：避免任何人都能對你的機器人發訊息。
export async function POST() {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ ok: false, error: "登入 Google 帳號後才能使用。" }, { status: 403 });
  }

  const telegram = readReminderTelegram();
  if (!telegram) return NextResponse.json({ ok: false, error: REMINDER_TELEGRAM_MISSING }, { status: 400 });

  try {
    await sendTelegramMessage(
      telegram.token,
      telegram.chatId,
      "✅ <b>報名日期提醒 測試通知</b>\n若收到此訊息，提醒用的 Telegram 機器人設定正確。"
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "傳送失敗" }, { status: 502 });
  }
}
