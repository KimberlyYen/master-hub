/** @jest-environment node */
import { NextRequest } from "next/server";

const sendMail = jest.fn(async () => ({}));
jest.mock("nodemailer", () => ({ __esModule: true, default: { createTransport: () => ({ sendMail }) } }));
jest.mock("../../config/notify/route", () => ({
  readNotifyConfig: async () => ({
    telegramToken: "T",
    telegramChatId: "C",
    emailTo: "to@x.com",
    emailFrom: "from@x.com",
    emailPassword: "pw",
  }),
}));

import { POST } from "./route";

const req = (body: unknown) =>
  new NextRequest("http://localhost/api/notify/test", { method: "POST", body: JSON.stringify(body) });

let fetchMock: jest.Mock;
beforeEach(() => {
  sendMail.mockClear();
  fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe("POST /api/notify/test", () => {
  it("沒指定時，Telegram 與 Email 都測", async () => {
    const json = await (await POST(req({}))).json();

    expect(json.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("only=telegram 時不寄 Email", async () => {
    const json = await (await POST(req({ only: "telegram" }))).json();

    expect(json.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
