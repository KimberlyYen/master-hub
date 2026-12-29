/** @jest-environment node */
import { mkdtemp, rm } from "fs/promises";
import os from "os";
import path from "path";
import { runReminders, syncSnapshot } from "./reminderRunner";
import { createFileStore, type ReminderStore } from "./reminderStore";
import { splitTelegramMessage } from "./telegram";

const tw = (iso: string) => new Date(`${iso}+08:00`);
const NOW = tw("2026-01-12T09:00:00");

let dir: string;
let store: ReminderStore;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "reminders-"));
  store = createFileStore(path.join(dir, "reminders.json"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const school = (over = {}) => ({
  id: "cycu-im",
  title: "中原大學 資訊管理學系",
  registrationDeadline: "114/12/22–115/1/19 中午12:00",
  status: "未開始",
  ...over,
});

describe("syncSnapshot", () => {
  it("存下有報名日期的學校；今年待公告的改用去年日期；完全沒日期的與已報名的不存", async () => {
    const snap = await syncSnapshot(
      store,
      "a@x.com",
      [
        school(),
        school({ id: "b", status: "已報名" }),
        school({ id: "c", registrationDeadline: "待公告", reference: "114/12/22–115/1/19" }),
        school({ id: "d", registrationDeadline: "待公告" }),
      ],
      NOW
    );

    expect(snap.items.map((i) => [i.id, i.source])).toEqual([
      ["cycu-im", "current"],
      ["c", "reference"],
    ]);
    expect((await store.get("a@x.com"))?.items).toHaveLength(2);
  });

  it("再次同步會整份取代（日期改了、狀態改了都以最新為準）", async () => {
    await syncSnapshot(store, "a@x.com", [school(), school({ id: "b" })], NOW);

    await syncSnapshot(store, "a@x.com", [school({ status: "已報名" }), school({ id: "b" })], NOW);

    expect((await store.get("a@x.com"))?.items.map((i) => i.id)).toEqual(["b"]);
  });
});

describe("runReminders", () => {
  it("未來半年內有報名的學校就發一則彙整訊息", async () => {
    await syncSnapshot(
      store,
      "a@x.com",
      [school(), school({ id: "c", registrationDeadline: "待公告", reference: "114/3/1–114/3/20" })],
      NOW
    );
    const sent: string[] = [];

    const r = await runReminders({ store, send: async (m) => void sent.push(m), now: NOW });

    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ userKey: "a@x.com", count: 2, sent: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("報名中・7 天後截止\n中原大學");
    expect(sent[0]).toContain("開始報名（預估）");
  });

  it("每天執行都會發；報名截止後離下一次還很遠就不再發", async () => {
    await syncSnapshot(store, "a@x.com", [school()], NOW);
    const sent: string[] = [];
    const send = async (m: string) => void sent.push(m);

    await runReminders({ store, send, now: tw("2026-01-12T09:00:00") });
    await runReminders({ store, send, now: tw("2026-01-13T09:00:00") });
    await runReminders({ store, send, now: tw("2026-01-14T09:00:00") });
    const afterDeadline = await runReminders({ store, send, now: tw("2026-01-20T09:00:00") });

    expect(sent).toHaveLength(3);
    expect(sent[2]).toContain("5 天後截止");
    expect(afterDeadline).toEqual([]); // 下一次是 2026-12-22，超過半年
  });

  it("沒有需要提醒的學校（都已報名）就不發", async () => {
    await syncSnapshot(store, "a@x.com", [school({ status: "已報名" })], NOW);
    const send = jest.fn();

    expect(await runReminders({ store, send, now: NOW })).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("發送失敗會回報錯誤，不會中斷其他人", async () => {
    await syncSnapshot(store, "a@x.com", [school()], NOW);
    await syncSnapshot(store, "b@x.com", [school({ id: "z" })], NOW);
    let calls = 0;

    const r = await runReminders({
      store,
      now: NOW,
      send: async () => {
        if (++calls === 1) throw new Error("Telegram 401: Unauthorized");
      },
    });

    expect(r[0]).toMatchObject({ sent: false, error: "Telegram 401: Unauthorized" });
    expect(r[1]).toMatchObject({ sent: true });
  });

  it("dryRun 只回傳訊息，不發送", async () => {
    await syncSnapshot(store, "a@x.com", [school()], NOW);
    const send = jest.fn();

    const r = await runReminders({ store, send, now: NOW, dryRun: true });

    expect(r[0].message).toContain("報名日期提醒");
    expect(send).not.toHaveBeenCalled();
  });

  it("多位使用者共用聊天室時，訊息標示是誰的", async () => {
    await syncSnapshot(store, "a@x.com", [school()], NOW);
    await syncSnapshot(store, "b@x.com", [school({ id: "z" })], NOW);
    const sent: string[] = [];

    await runReminders({ store, send: async (m) => void sent.push(m), now: NOW });

    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain("a@x.com");
    expect(sent[1]).toContain("b@x.com");
  });

  it("只指定某位使用者時只檢查他，且不加標示", async () => {
    await syncSnapshot(store, "a@x.com", [school()], NOW);
    await syncSnapshot(store, "b@x.com", [school({ id: "z" })], NOW);

    const r = await runReminders({ store, send: async () => {}, now: NOW, userKey: "b@x.com", dryRun: true });

    expect(r.map((x) => x.userKey)).toEqual(["b@x.com"]);
    expect(r[0].message).not.toContain("b@x.com");
  });
});

describe("splitTelegramMessage", () => {
  it("超過上限時依行拆成多則", () => {
    const lines = Array.from({ length: 200 }, (_, i) => `第 ${i} 行${"字".repeat(30)}`);
    const parts = splitTelegramMessage(lines.join("\n"));

    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 4000)).toBe(true);
    expect(parts.join("\n")).toBe(lines.join("\n"));
  });
});
