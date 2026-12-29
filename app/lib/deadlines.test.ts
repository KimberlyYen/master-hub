/** @jest-environment node */
import {
  buildDigest,
  buildReminderItems,
  buildReminderMessage,
  daysUntil,
  formatDue,
  parseRegistrationWindow,
  sanitizeInputs,
  type ReminderItem,
} from "./deadlines";

// 台灣時間 2026-01-12 09:00 = UTC 01:00
const tw = (iso: string) => new Date(`${iso}+08:00`);
const NOW = tw("2026-01-12T09:00:00");

function item(over: Partial<ReminderItem> = {}): ReminderItem {
  return {
    id: "s1",
    title: "中原大學 資訊管理學系",
    status: "未開始",
    end: "2026-01-19T12:00:00+08:00",
    endHasTime: true,
    ...over,
  };
}

describe("parseRegistrationWindow", () => {
  it("區間含時間：開始日與截止時間", () => {
    expect(parseRegistrationWindow("114/12/22–115/1/19 中午12:00")).toEqual({
      start: { iso: "2025-12-22T00:00:00+08:00" },
      end: { iso: "2026-01-19T12:00:00+08:00", hasTime: true },
    });
  });

  it("單一日期視為截止日，沒寫時間就算到 23:59", () => {
    expect(parseRegistrationWindow("115/1/19")).toEqual({
      start: undefined,
      end: { iso: "2026-01-19T23:59:00+08:00", hasTime: false },
    });
  });

  it.each([
    ["115/1/19 下午3:00", "2026-01-19T15:00:00+08:00"],
    ["115/1/19 晚上8:30", "2026-01-19T20:30:00+08:00"],
    ["115/1/19 17:00", "2026-01-19T17:00:00+08:00"],
    ["115/1/19（同報名截止）", "2026-01-19T23:59:00+08:00"],
  ])("%s", (text, iso) => {
    expect(parseRegistrationWindow(text)?.end.iso).toBe(iso);
  });

  it.each(["待公告", "", undefined, "115/2/30", "尚未公布"])("讀不出日期：%s", (text) => {
    expect(parseRegistrationWindow(text)).toBeNull();
  });
});

describe("buildReminderItems", () => {
  const base = { id: "a", title: "A 大學" };

  it("有區間：記下開始與截止", () => {
    const [it0] = buildReminderItems([{ ...base, registrationDeadline: "114/12/22–115/1/19 17:00" }]);

    expect(it0.start).toBe("2025-12-22T00:00:00+08:00");
    expect(it0.end).toBe("2026-01-19T17:00:00+08:00");
    expect(it0.reference).toBeUndefined();
  });

  it("只有截止日：沒有開始日", () => {
    const [it0] = buildReminderItems([{ ...base, registrationDeadline: "115/1/19" }]);

    expect(it0.start).toBeUndefined();
    expect(it0.end).toBe("2026-01-19T23:59:00+08:00");
  });

  it("今年待公告或讀不出日期：仍列入，附上去年的日期", () => {
    const items = buildReminderItems([
      { ...base, registrationDeadline: "待公告", reference: "114/12/22–115/1/19 中午12:00" },
      { id: "b", title: "B 大學", registrationDeadline: "另行公告" },
      { id: "c", title: "C 大學" },
    ]);

    expect(items.map((i) => [i.id, i.end, i.reference])).toEqual([
      ["a", undefined, "114/12/22–115/1/19 中午12:00"],
      ["b", undefined, undefined],
      ["c", undefined, undefined],
    ]);
  });

  it.each(["已報名", "審查中", "待面試", "放棄", "錄取", "未錄取"])("狀態是「%s」就不列入", (status) => {
    expect(buildReminderItems([{ ...base, registrationDeadline: "115/1/19", status }])).toEqual([]);
  });

  it("未開始、報名中都要列入", () => {
    expect(
      buildReminderItems([
        { ...base, registrationDeadline: "115/1/19", status: "未開始" },
        { id: "b", title: "B", registrationDeadline: "115/1/19", status: "報名中" },
      ])
    ).toHaveLength(2);
  });
});

describe("daysUntil（以台灣日曆日計算）", () => {
  it("台灣已經是隔天、UTC 還是前一天時，以台灣為準", () => {
    // 台灣 2026-01-13 01:00 = UTC 2026-01-12 17:00
    const now = new Date("2026-01-12T17:00:00Z");

    expect(daysUntil("2026-01-13T12:00:00+08:00", now)).toBe(0);
    expect(daysUntil("2026-01-19T12:00:00+08:00", now)).toBe(6);
  });

  it("過期為負數", () => {
    expect(daysUntil("2026-01-10T12:00:00+08:00", NOW)).toBe(-2);
  });
});

describe("buildDigest：報名日期還沒到就列入", () => {
  it("離報名截止還很久也要列入（沒有天數上限）", () => {
    const far = item({ end: "2026-06-30T12:00:00+08:00" });

    const [e] = buildDigest([far], NOW);

    expect(e.phase).toBe("open");
    expect(e.daysToEnd).toBe(169);
  });

  it("還沒開始報名：標示距開始幾天，也帶出截止日", () => {
    const [e] = buildDigest([item({ start: "2026-02-01T00:00:00+08:00", end: "2026-02-20T12:00:00+08:00" })], NOW);

    expect(e).toMatchObject({ phase: "notStarted", daysToStart: 20, daysToEnd: 39 });
  });

  it("報名開始當天起算「報名中」", () => {
    const start = item({ start: "2026-01-12T00:00:00+08:00" });

    expect(buildDigest([start], NOW)[0].phase).toBe("open");
  });

  it("今年尚未公告日期的也列入", () => {
    const [e] = buildDigest([item({ end: undefined, endHasTime: undefined, reference: "114/12/22–115/1/19" })], NOW);

    expect(e.phase).toBe("unannounced");
  });

  it("已截止的不列入；截止當天時間還沒到仍列入、時間過了就不列", () => {
    const dueToday = item({ end: "2026-01-12T12:00:00+08:00" });

    expect(buildDigest([item({ end: "2026-01-11T12:00:00+08:00" })], NOW)).toEqual([]);
    expect(buildDigest([dueToday], NOW)).toHaveLength(1);
    expect(buildDigest([dueToday], tw("2026-01-12T13:00:00"))).toEqual([]);
  });

  it("每天都一樣會列入（沒有已提醒的紀錄）", () => {
    const i = item();

    expect(buildDigest([i], tw("2026-01-12T09:00:00"))).toHaveLength(1);
    expect(buildDigest([i], tw("2026-01-13T09:00:00"))).toHaveLength(1);
    expect(buildDigest([i], tw("2026-01-14T09:00:00"))).toHaveLength(1);
  });

  it("依下一個要到的日期排序，尚未公告的排最後", () => {
    const entries = buildDigest(
      [
        item({ id: "unannounced", end: undefined, endHasTime: undefined }),
        item({ id: "far", end: "2026-03-01T12:00:00+08:00" }),
        item({ id: "soon", end: "2026-01-14T12:00:00+08:00" }),
        item({ id: "notStarted", start: "2026-01-20T00:00:00+08:00", end: "2026-02-10T12:00:00+08:00" }),
      ],
      NOW
    );

    expect(entries.map((e) => e.item.id)).toEqual(["soon", "notStarted", "far", "unannounced"]);
  });
});

describe("訊息格式", () => {
  it("依階段顯示倒數與日期", () => {
    const msg = buildReminderMessage(
      buildDigest(
        [
          item({ id: "a", title: "A 大學", end: "2026-01-12T17:00:00+08:00" }),
          item({ id: "b", title: "B 大學", end: "2026-01-14T12:00:00+08:00" }),
          item({ id: "c", title: "C 大學", end: "2026-01-19T12:00:00+08:00" }),
          item({ id: "d", title: "D 大學", end: "2026-03-01T12:00:00+08:00" }),
          item({ id: "e", title: "E 大學", start: "2026-02-01T00:00:00+08:00", end: "2026-02-20T12:00:00+08:00" }),
          item({ id: "f", title: "F 大學", end: undefined, endHasTime: undefined, reference: "114/12/22–115/1/19" }),
          item({ id: "g", title: "G 大學", end: undefined, endHasTime: undefined }),
        ],
        NOW
      )
    );

    expect(msg).toContain("<b>報名日期提醒</b>（7 項還沒到報名截止）");
    expect(msg).toContain("🔴 報名中・今天截止　A 大學");
    expect(msg).toContain("🟠 報名中・2 天後截止　B 大學");
    expect(msg).toContain("🟡 報名中・7 天後截止　C 大學");
    expect(msg).toContain("⚪ 報名中・48 天後截止　D 大學");
    expect(msg).toContain("🟢 20 天後開始報名　E 大學");
    expect(msg).toContain("開始 115/2/1（日）　截止 115/2/20（五） 12:00");
    expect(msg).toContain("📢 尚未公告日期　F 大學");
    expect(msg).toContain("去年：114/12/22–115/1/19（今年尚未公告）");
    expect(msg).toContain("今年的報名日期尚未公告");
  });

  it("標題與網址中的 HTML 字元會跳脫，非 http(s) 網址不放連結", () => {
    const evil = item({ id: "e", title: "E", website: "javascript:alert(1)" });
    const fancy = item({
      title: '<b>"A"</b> & 大學',
      website: 'https://x.test/?a=1&b="2"',
    });

    const msg = buildReminderMessage(buildDigest([fancy, evil], NOW));

    expect(msg).toContain("&lt;b&gt;&quot;A&quot;&lt;/b&gt; &amp; 大學");
    expect(msg).toContain('href="https://x.test/?a=1&amp;b=&quot;2&quot;"');
    expect(msg).not.toContain("javascript:");
  });

  it("多位使用者共用聊天室時標示是誰的", () => {
    expect(buildReminderMessage(buildDigest([item()], NOW), "a@x.com")).toContain("a@x.com");
  });

  it("formatDue：沒有時間就不顯示", () => {
    expect(formatDue("2026-01-19T23:59:00+08:00", false)).toBe("115/1/19（一）");
    expect(formatDue("2026-01-19T12:00:00+08:00", true)).toBe("115/1/19（一） 12:00");
  });
});

describe("sanitizeInputs", () => {
  it("丟掉格式不對的項目，限制長度與數量，擋掉非 http 網址", () => {
    const out = sanitizeInputs([
      { id: "a", title: "A", registrationDeadline: "115/1/19", reference: "114/12/22", website: "javascript:1" },
      { id: "", title: "沒有 id" },
      "字串",
      null,
      { id: "b", title: "x".repeat(500) },
    ]);

    expect(out).toHaveLength(2);
    expect(out[0].website).toBeUndefined();
    expect(out[0].reference).toBe("114/12/22");
    expect(out[1].title).toHaveLength(120);
  });

  it("不是陣列就回傳空陣列；超過 300 筆只取前 300", () => {
    expect(sanitizeInputs({ a: 1 })).toEqual([]);
    expect(sanitizeInputs(Array.from({ length: 400 }, (_, i) => ({ id: `${i}`, title: "t" })))).toHaveLength(300);
  });
});
