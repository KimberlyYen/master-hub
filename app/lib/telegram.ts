// Telegram 單則訊息上限 4096 字，超過要拆開送
const LIMIT = 4000;

export function splitTelegramMessage(html: string): string[] {
  if (html.length <= LIMIT) return [html];
  const chunks: string[] = [];
  let current = "";
  for (const line of html.split("\n")) {
    if (current && current.length + line.length + 1 > LIMIT) {
      chunks.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + line;
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function sendTelegramMessage(token: string, chatId: string, html: string): Promise<void> {
  for (const text of splitTelegramMessage(html)) {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      // 不把 token 帶進錯誤訊息
      throw new Error(`Telegram ${res.status}: ${body.description ?? res.statusText}`);
    }
  }
}
