import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Session } from "next-auth";
import { schools as defaultSchools } from "../applications/data";
import { REMINDER_CHANGED_EVENT, REMINDER_DISABLED_KEY } from "../lib/reminderPrefs";
import ReminderSettings from "./ReminderSettings";
import ReminderSync from "./ReminderSync";
import { UserStorageProvider } from "./UserStorageProvider";

const session = { user: { email: "a@x.com", name: "A" }, expires: "2099-01-01" } as Session;
const total = defaultSchools.filter((s) => !s.hidden).length;

const overview = { telegram: true, updatedAt: null, total: 0, upcoming: [] };

let fetchMock: jest.Mock;

beforeEach(() => {
  localStorage.clear();
  fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return { ok: true, status: 200, json: async () => ({ ok: true }) };
    return { ok: true, status: 200, json: async () => overview };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

function renderCard(loggedIn = true) {
  return render(
    <UserStorageProvider session={loggedIn ? session : null} isGuest={!loggedIn}>
      <ReminderSettings />
    </UserStorageProvider>
  );
}

const disabledIds = (): string[] => JSON.parse(localStorage.getItem(REMINDER_DISABLED_KEY) ?? "[]");

describe("ReminderSettings：勾選要提醒的學校", () => {
  it("登入後列出所有學校，預設全部勾選", async () => {
    renderCard();

    const boxes = await screen.findAllByRole("checkbox");

    expect(boxes).toHaveLength(total);
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByText(`已勾選 ${total} / ${total}`)).toBeInTheDocument();
  });

  it("取消勾選一間：存起來、計數變少、發出變更通知", async () => {
    const changed = jest.fn();
    window.addEventListener(REMINDER_CHANGED_EVENT, changed);
    renderCard();

    const [first] = await screen.findAllByRole("checkbox");
    fireEvent.click(first);

    expect((first as HTMLInputElement).checked).toBe(false);
    expect(disabledIds()).toEqual([defaultSchools[0].id]);
    expect(screen.getByText(`已勾選 ${total - 1} / ${total}`)).toBeInTheDocument();
    expect(changed).toHaveBeenCalled();
    window.removeEventListener(REMINDER_CHANGED_EVENT, changed);
  });

  it("再勾回去就恢復提醒", async () => {
    renderCard();
    const [first] = await screen.findAllByRole("checkbox");

    fireEvent.click(first);
    fireEvent.click(first);

    expect(disabledIds()).toEqual([]);
    expect((first as HTMLInputElement).checked).toBe(true);
  });

  it("全不選與全選", async () => {
    renderCard();
    await screen.findAllByRole("checkbox");

    fireEvent.click(screen.getByRole("button", { name: "全不選" }));
    expect(disabledIds()).toHaveLength(total);
    expect(screen.getByText(`已勾選 0 / ${total}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "全選" }));
    expect(disabledIds()).toEqual([]);
    expect(screen.getByText(`已勾選 ${total} / ${total}`)).toBeInTheDocument();
  });

  it("已經取消勾選的設定，重新開啟頁面時還在", async () => {
    localStorage.setItem(REMINDER_DISABLED_KEY, JSON.stringify([defaultSchools[1].id]));

    renderCard();
    const boxes = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];

    expect(boxes.filter((b) => !b.checked)).toHaveLength(1);
    expect(boxes[1].checked).toBe(false);
  });

  it("隱藏的學校不列在清單裡", async () => {
    const stored = defaultSchools.map((s, i) => ({ ...s, hidden: i === 0 }));
    localStorage.setItem("master-hub:schools", JSON.stringify(stored));

    renderCard();

    expect(await screen.findAllByRole("checkbox")).toHaveLength(total - 1);
  });

  it("訪客看不到清單，只看到要登入的說明", () => {
    renderCard(false);

    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getByText(/請用 Google 帳號登入才能使用/)).toBeInTheDocument();
  });
});

describe("ReminderSync：只同步有勾選的學校，勾選變動後立刻同步", () => {
  const postedIds = (): string[][] =>
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === "POST")
      .map(([, init]) => JSON.parse(init.body as string).items.map((i: { id: string }) => i.id));

  it("取消勾選的學校不會被送到伺服器", async () => {
    localStorage.setItem(REMINDER_DISABLED_KEY, JSON.stringify([defaultSchools[0].id]));

    render(
      <UserStorageProvider session={session} isGuest={false}>
        <ReminderSync />
      </UserStorageProvider>
    );

    await waitFor(() => expect(postedIds()).toHaveLength(1));
    expect(postedIds()[0]).toHaveLength(total - 1);
    expect(postedIds()[0]).not.toContain(defaultSchools[0].id);
  });

  it("勾選變動時馬上重新同步，不用等一分鐘", async () => {
    render(
      <UserStorageProvider session={session} isGuest={false}>
        <ReminderSync />
        <ReminderSettings />
      </UserStorageProvider>
    );
    await waitFor(() => expect(postedIds()).toHaveLength(1));
    expect(postedIds()[0]).toHaveLength(total);

    const [first] = await screen.findAllByRole("checkbox");
    act(() => {
      fireEvent.click(first);
    });

    await waitFor(() => expect(postedIds()).toHaveLength(2));
    expect(postedIds()[1]).toHaveLength(total - 1);
    expect(postedIds()[1]).not.toContain(defaultSchools[0].id);
  });

  it("全部取消勾選時送出空清單（伺服器端就不會再提醒）", async () => {
    localStorage.setItem(REMINDER_DISABLED_KEY, JSON.stringify(defaultSchools.map((s) => s.id)));

    render(
      <UserStorageProvider session={session} isGuest={false}>
        <ReminderSync />
      </UserStorageProvider>
    );

    await waitFor(() => expect(postedIds()).toEqual([[]]));
  });

  it("訪客不會同步", async () => {
    render(
      <UserStorageProvider session={null} isGuest={true}>
        <ReminderSync />
      </UserStorageProvider>
    );
    await act(async () => {});

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ReminderSettings：通知測試按鈕", () => {
  const testCalls = () => fetchMock.mock.calls.filter(([url]) => url === "/api/notify/test");

  it("按下後只要求測 Telegram，成功時顯示提示", async () => {
    renderCard();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/notify/test") return { ok: true, status: 200, json: async () => ({ ok: true }) };
      if (init?.method === "POST") return { ok: true, status: 200, json: async () => ({ ok: true }) };
      return { ok: true, status: 200, json: async () => overview };
    });

    fireEvent.click(await screen.findByRole("button", { name: "通知測試" }));

    expect(await screen.findByText(/測試訊息已傳送/)).toBeInTheDocument();
    expect(testCalls()).toHaveLength(1);
    expect(JSON.parse(testCalls()[0][1].body)).toEqual({ only: "telegram" });
  });

  it("失敗時顯示伺服器回的錯誤原因", async () => {
    renderCard();
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/notify/test")
        return { ok: false, status: 502, json: async () => ({ ok: false, error: "Telegram: 401 Unauthorized" }) };
      return { ok: true, status: 200, json: async () => overview };
    });

    fireEvent.click(await screen.findByRole("button", { name: "通知測試" }));

    expect(await screen.findByText("Telegram: 401 Unauthorized")).toBeInTheDocument();
  });

  it("提醒資料讀取失敗時，通知測試仍可按", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/reminders") return { ok: false, status: 503, json: async () => ({ error: "需要 Supabase" }) };
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });
    renderCard();

    expect(await screen.findByText("需要 Supabase")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "通知測試" })).toBeEnabled();
  });

  it("訪客看不到按鈕", async () => {
    renderCard(false);
    await act(async () => {});

    expect(screen.queryByRole("button", { name: "通知測試" })).not.toBeInTheDocument();
  });
});
