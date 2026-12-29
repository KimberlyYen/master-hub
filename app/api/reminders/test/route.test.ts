/** @jest-environment node */
const authMock = jest.fn();
jest.mock("../../../../auth", () => ({ auth: () => authMock() }));

import { POST } from "./route";

let fetchMock: jest.Mock;
const OLD = process.env;

beforeEach(() => {
  process.env = { ...OLD, REMINDER_TELEGRAM_TOKEN: "REMTOKEN", REMINDER_TELEGRAM_CHAT_ID: "42", TELEGRAM_TOKEN: "SCRAPER", TELEGRAM_CHAT_ID: "9" };
  authMock.mockResolvedValue({ user: { email: "a@x.com" } });
  fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  process.env = OLD;
});

describe("POST /api/reminders/test", () => {
  it("用提醒專用的機器人傳測試訊息，不用爬蟲的", async () => {
    const res = await POST();

    expect((await res.json()).ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("botREMTOKEN/");
    expect(url).not.toContain("SCRAPER");
    expect(JSON.parse(init.body).chat_id).toBe("42");
  });

  it("未登入回 403，不傳訊息", async () => {
    authMock.mockResolvedValue(null);

    const res = await POST();

    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("只設了爬蟲機器人、沒設提醒機器人時回 400，不傳訊息", async () => {
    delete process.env.REMINDER_TELEGRAM_TOKEN;

    const res = await POST();

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Telegram 回錯誤時回 502 並帶原因，且不含 token", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, statusText: "x", json: async () => ({ description: "Unauthorized" }) });

    const res = await POST();
    const json = await res.json();

    expect(res.status).toBe(502);
    expect(json.error).toContain("Unauthorized");
    expect(JSON.stringify(json)).not.toContain("REMTOKEN");
  });
});
