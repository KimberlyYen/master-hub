import {
  filterEnabled,
  getDisabledSnapshot,
  loadDisabledIds,
  parseDisabled,
  REMINDER_CHANGED_EVENT,
  REMINDER_DISABLED_KEY,
  setAllEnabled,
  setSchoolEnabled,
} from "./reminderPrefs";

beforeEach(() => localStorage.clear());

describe("parseDisabled", () => {
  it.each([null, undefined, "", "不是 JSON", "{}", '"a"', "123"])("讀不出來就當作沒有取消任何學校：%s", (raw) => {
    expect(parseDisabled(raw as string | null | undefined).size).toBe(0);
  });

  it("只收字串，其他型別丟掉", () => {
    expect([...parseDisabled('["a", 1, null, "b", {"x":1}]')]).toEqual(["a", "b"]);
  });
});

describe("勾選狀態", () => {
  it("預設全部都要提醒", () => {
    expect(loadDisabledIds().size).toBe(0);
    expect(getDisabledSnapshot()).toBe("[]");
  });

  it("取消勾選會記下來，再勾回去就移除", () => {
    setSchoolEnabled("a", false);
    setSchoolEnabled("b", false);
    expect([...loadDisabledIds()].sort()).toEqual(["a", "b"]);

    setSchoolEnabled("a", true);
    expect([...loadDisabledIds()]).toEqual(["b"]);
  });

  it("重複取消勾選同一間不會重複記錄", () => {
    setSchoolEnabled("a", false);
    setSchoolEnabled("a", false);

    expect(JSON.parse(localStorage.getItem(REMINDER_DISABLED_KEY)!)).toEqual(["a"]);
  });

  it("全不選／全選只動傳進來的學校，不影響其他紀錄", () => {
    setSchoolEnabled("deleted-school", false);

    setAllEnabled(["a", "b", "c"], false);
    expect([...loadDisabledIds()].sort()).toEqual(["a", "b", "c", "deleted-school"]);

    setAllEnabled(["a", "b", "c"], true);
    expect([...loadDisabledIds()]).toEqual(["deleted-school"]);
  });

  it("每次變更都會發出通知事件，讓同步元件立刻同步", () => {
    const listener = jest.fn();
    window.addEventListener(REMINDER_CHANGED_EVENT, listener);

    setSchoolEnabled("a", false);
    setAllEnabled(["a"], true);

    expect(listener).toHaveBeenCalledTimes(2);
    window.removeEventListener(REMINDER_CHANGED_EVENT, listener);
  });

  it("localStorage 內容壞掉時不會出錯", () => {
    localStorage.setItem(REMINDER_DISABLED_KEY, "{壞掉");

    expect(loadDisabledIds().size).toBe(0);
    expect(() => setSchoolEnabled("a", false)).not.toThrow();
  });
});

describe("filterEnabled", () => {
  it("濾掉取消勾選的學校", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

    expect(filterEnabled(items, new Set(["b"]))).toEqual([{ id: "a" }, { id: "c" }]);
    expect(filterEnabled(items, new Set())).toEqual(items);
    expect(filterEnabled(items, new Set(["a", "b", "c"]))).toEqual([]);
  });
});
