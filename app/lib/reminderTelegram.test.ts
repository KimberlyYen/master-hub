import { readReminderTelegram } from "./reminderTelegram";

describe("readReminderTelegram", () => {
  it("token 與 chatId 都有時回傳（並去掉前後空白）", () => {
    expect(readReminderTelegram({ REMINDER_TELEGRAM_TOKEN: " T ", REMINDER_TELEGRAM_CHAT_ID: "123 " } as never)).toEqual({
      token: "T",
      chatId: "123",
    });
  });

  it("缺一個就視為未設定", () => {
    expect(readReminderTelegram({ REMINDER_TELEGRAM_TOKEN: "T" } as never)).toBeNull();
    expect(readReminderTelegram({ REMINDER_TELEGRAM_CHAT_ID: "1" } as never)).toBeNull();
  });

  it("不會退回使用爬蟲報告的 TELEGRAM_TOKEN / TELEGRAM_CHAT_ID", () => {
    expect(readReminderTelegram({ TELEGRAM_TOKEN: "scraper", TELEGRAM_CHAT_ID: "9" } as never)).toBeNull();
  });
});
