// 報名日期提醒專用的 Telegram 機器人。
// 與「爬蟲報告」用的 TELEGRAM_TOKEN / TELEGRAM_CHAT_ID 分開，兩邊各自一個機器人，不共用也不互相退回。
export type ReminderTelegram = { token: string; chatId: string };

export function readReminderTelegram(env: NodeJS.ProcessEnv = process.env): ReminderTelegram | null {
  const token = env.REMINDER_TELEGRAM_TOKEN?.trim();
  const chatId = env.REMINDER_TELEGRAM_CHAT_ID?.trim();
  return token && chatId ? { token, chatId } : null;
}

export const REMINDER_TELEGRAM_MISSING =
  "尚未設定提醒用的 Telegram 機器人，請設定 REMINDER_TELEGRAM_TOKEN 與 REMINDER_TELEGRAM_CHAT_ID。";
