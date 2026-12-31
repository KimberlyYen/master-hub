/** @jest-environment node */
import {
  buildDigest,
  buildReminderItems,
  buildReminderMessage,
  buildResultDigest,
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
    source: "current",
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

describe("parseRegistrationWindow：沒有年份的日期", () => {
  // 台灣時間 2026-12-29
  const now = tw("2026-12-29T09:00:00");

  it("「1/25」「1月25日」先取今年，彙整時再依需要推算到明年", () => {
    expect(parseRegistrationWindow("1/25", now)).toEqual({
      start: undefined,
      end: { iso: "2026-01-25T23:59:00+08:00", hasTime: false },
    });
    expect(parseRegistrationWindow("1月25日", now)?.end.iso).toBe("2026-01-25T23:59:00+08:00");
  });

  it.each([
    ["1/25–2/10", "2026-01-25T00:00:00+08:00", "2026-02-10T23:59:00+08:00"],
    ["1/25–30", "2026-01-25T00:00:00+08:00", "2026-01-30T23:59:00+08:00"],
    ["12/20–1/10", "2026-12-20T00:00:00+08:00", "2027-01-10T23:59:00+08:00"],
  ])("區間 %s", (text, start, end) => {
    const w = parseRegistrationWindow(text, now);

    expect(w?.start?.iso).toBe(start);
    expect(w?.end.iso).toBe(end);
  });

  it.each(["2/30", "13/5", "待公告", "115/2/30"])("不是有效日期：%s", (text) => {
    expect(parseRegistrationWindow(text, now)).toBeNull();
  });
});

describe("parseRegistrationWindow：雲科大的寫法", () => {
  it("「115 年 3 月 23 日(星期一)上午 9 時起至 115 年 4 月 15 日(星期三)下午 11 時 59 分止」", () => {
    expect(
      parseRegistrationWindow("115 年 3 月 23 日(星期一)上午 9 時起至 115 年 4 月 15 日(星期三)下午 11 時 59 分止")
    ).toEqual({
      start: { iso: "2026-03-23T00:00:00+08:00" },
      end: { iso: "2026-04-15T23:59:00+08:00", hasTime: true },
    });
  });
});

describe("buildReminderItems", () => {
  const base = { id: "a", title: "A 大學" };

  it("有區間：記下開始與截止", () => {
    const [it0] = buildReminderItems([{ ...base, registrationDeadline: "114/12/22–115/1/19 17:00" }], NOW);

    expect(it0.start).toBe("2025-12-22T00:00:00+08:00");
    expect(it0.end).toBe("2026-01-19T17:00:00+08:00");
    expect(it0.source).toBe("current");
  });

  it("今年待公告：改用去年的參考日期", () => {
    const [it0] = buildReminderItems(
      [{ ...base, registrationDeadline: "待公告", reference: "114/12/22–115/1/19 中午12:00" }],
      NOW
    );

    expect(it0).toMatchObject({
      source: "reference",
      start: "2025-12-22T00:00:00+08:00",
      end: "2026-01-19T12:00:00+08:00",
    });
  });

  it("今年和去年都沒有日期的學校無法判斷報名時間，不列入", () => {
    expect(
      buildReminderItems(
        [
          { ...base, registrationDeadline: "待公告" },
          { id: "b", title: "B", registrationDeadline: "另行公告", reference: "不詳" },
          { id: "c", title: "C" },
        ],
        NOW
      )
    ).toEqual([]);
  });

  it.each(["已報名", "審查中", "待面試", "放棄", "錄取", "未錄取"])("狀態是「%s」就不列入", (status) => {
    expect(buildReminderItems([{ ...base, registrationDeadline: "115/1/19", status }], NOW)).toEqual([]);
  });

  it("未開始、報名中都要列入", () => {
    expect(
      buildReminderItems(
        [
          { ...base, registrationDeadline: "115/1/19", status: "未開始" },
          { id: "b", title: "B", registrationDeadline: "115/1/19", status: "報名中" },
        ],
        NOW
      )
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

describe("buildDigest：報名時間在未來半年（180 天）內就提醒", () => {
  it("已經在報名中的一律列入，即使截止日在半年以後", () => {
    const running = item({ start: "2026-01-05T00:00:00+08:00", end: "2026-12-31T12:00:00+08:00" });

    const [e] = buildDigest([running], NOW);

    expect(e).toMatchObject({ phase: "open", daysToEnd: 353, estimated: false });
  });

  it("還沒開始報名：開始日在半年內才列入（剛好 180 天算）", () => {
    const edge = item({ start: "2026-07-11T00:00:00+08:00", end: "2026-08-01T12:00:00+08:00" });
    const tooFar = item({ start: "2026-07-12T00:00:00+08:00", end: "2026-08-01T12:00:00+08:00" });
    const fiveMonths = item({ start: "2026-06-01T00:00:00+08:00", end: "2026-06-20T12:00:00+08:00" });

    expect(buildDigest([edge], NOW)).toHaveLength(1); // 剛好 180 天
    expect(buildDigest([tooFar], NOW)).toEqual([]); // 181 天
    expect(buildDigest([fiveMonths], NOW)).toHaveLength(1); // 140 天：原本 90 天的範圍會漏掉
  });

  it("只知道截止日（不知道是否已開始）：截止日在半年內才列入", () => {
    expect(buildDigest([item({ end: "2026-07-11T12:00:00+08:00" })], NOW)).toHaveLength(1);
    expect(buildDigest([item({ end: "2026-07-12T12:00:00+08:00" })], NOW)).toEqual([]);
  });

  it("還沒開始報名：標示距開始幾天，也帶出截止日", () => {
    const [e] = buildDigest([item({ start: "2026-02-01T00:00:00+08:00", end: "2026-02-20T12:00:00+08:00" })], NOW);

    expect(e).toMatchObject({ phase: "notStarted", daysToStart: 20, daysToEnd: 39, estimated: false });
  });

  it("報名開始當天起算「報名中」", () => {
    expect(buildDigest([item({ start: "2026-01-12T00:00:00+08:00" })], NOW)[0].phase).toBe("open");
  });

  it("報名期間已經結束的，推算到明年同一時間並標示預估", () => {
    const past = item({
      start: "2025-03-23T00:00:00+08:00",
      end: "2025-04-15T12:00:00+08:00",
    });

    const [e] = buildDigest([past], NOW);

    expect(e).toMatchObject({
      phase: "notStarted",
      start: "2026-03-23T00:00:00+08:00",
      end: "2026-04-15T12:00:00+08:00",
      daysToStart: 70,
      estimated: true,
    });
  });

  it("推算出的下一次超過半年就先不列", () => {
    const past = item({ start: "2025-12-22T00:00:00+08:00", end: "2026-01-05T12:00:00+08:00" });

    expect(buildDigest([past], NOW)).toEqual([]); // 下一次是 2026-12-22，344 天後
  });

  it("去年的參考日期永遠標示預估，即使還沒過", () => {
    expect(buildDigest([item({ source: "reference" })], NOW)[0].estimated).toBe(true);
  });

  it("截止當天：時間還沒到仍列入；過了就算已截止，明年同一天遠超過半年所以不列", () => {
    const dueToday = item({ end: "2026-01-12T12:00:00+08:00" });

    expect(buildDigest([dueToday], NOW)[0]).toMatchObject({ daysToEnd: 0, estimated: false });
    expect(buildDigest([dueToday], tw("2026-01-12T13:00:00"))).toEqual([]);
  });

  it("2/29 的日期推到非閏年時用 2/28", () => {
    const leap = item({ end: "2024-02-29T12:00:00+08:00" });

    expect(buildDigest([leap], tw("2025-12-15T09:00:00"))[0].end).toBe("2026-02-28T12:00:00+08:00");
  });

  it("每天都會列入", () => {
    expect(buildDigest([item()], tw("2026-01-12T09:00:00"))).toHaveLength(1);
    expect(buildDigest([item()], tw("2026-01-15T09:00:00"))).toHaveLength(1);
  });

  it("沒有截止日的舊版快照項目不列入", () => {
    expect(buildDigest([{ ...item(), end: undefined } as unknown as ReminderItem], NOW)).toEqual([]);
  });

  it("依下一個要到的日期排序", () => {
    const entries = buildDigest(
      [
        item({ id: "far", end: "2026-03-30T12:00:00+08:00" }),
        item({ id: "soon", end: "2026-01-14T12:00:00+08:00" }),
        item({ id: "notStarted", start: "2026-01-20T00:00:00+08:00", end: "2026-02-10T12:00:00+08:00" }),
      ],
      NOW
    );

    expect(entries.map((e) => e.item.id)).toEqual(["soon", "notStarted", "far"]);
  });
});

describe("使用者舉的兩個例子（今天是台灣時間 2026-12-29）", () => {
  const today = tw("2026-12-29T09:00:00");

  it("台中科大「1/25」：今年的 1/25 已過，推算到 2027-01-25 並提醒", () => {
    const items = buildReminderItems([{ id: "nutc", title: "台中科大", registrationDeadline: "1/25" }], today);

    const [e] = buildDigest(items, today);

    expect(e).toMatchObject({ phase: "open", end: "2027-01-25T23:59:00+08:00", daysToEnd: 27, estimated: true });
  });

  it("雲科大網路報名登錄 115/3/23 上午 9 時 至 115/4/15 下午 11 時 59 分：推算到 2027 年並提醒", () => {
    const items = buildReminderItems(
      [
        {
          id: "yuntech",
          title: "雲科大 資訊管理系",
          registrationDeadline: "115 年 3 月 23 日(星期一)上午 9 時起至 115 年 4 月 15 日(星期三)下午 11 時 59 分止",
        },
      ],
      today
    );

    const [e] = buildDigest(items, today);

    expect(e).toMatchObject({
      phase: "notStarted",
      start: "2027-03-23T00:00:00+08:00",
      end: "2027-04-15T23:59:00+08:00",
      daysToStart: 84,
      estimated: true,
    });
  });
});

describe("訊息格式", () => {
  it("依階段顯示倒數、日期，預估的標示出來並加註", () => {
    const msg = buildReminderMessage(
      buildDigest(
        [
          item({ id: "a", title: "A 大學", end: "2026-01-12T17:00:00+08:00" }),
          item({ id: "b", title: "B 大學", end: "2026-01-14T12:00:00+08:00" }),
          item({ id: "c", title: "C 大學", end: "2026-01-19T12:00:00+08:00" }),
          item({ id: "d", title: "D 大學", end: "2026-03-01T12:00:00+08:00" }),
          item({ id: "e", title: "E 大學", start: "2026-02-01T00:00:00+08:00", end: "2026-02-20T12:00:00+08:00" }),
          item({ id: "f", title: "F 大學", end: "2025-02-20T12:00:00+08:00" }),
        ],
        NOW
      )
    );

    expect(msg).toContain("<b>報名日期提醒</b>（未來半年內 6 間）");
    expect(msg).toContain("🔴 報名中・今天截止\nA 大學");
    expect(msg).toContain("🟠 報名中・2 天後截止\nB 大學");
    expect(msg).toContain("🟡 報名中・7 天後截止\nC 大學");
    expect(msg).toContain("⚪ 報名中・48 天後截止\nD 大學");
    expect(msg).toContain("🟢 20 天後開始報名\nE 大學\n開始 115/2/1（日）\n截止 115/2/20（五） 12:00");
    expect(msg).toContain("⚪ 報名中・39 天後截止（預估）\nF 大學");
    expect(msg).toContain("※ 標「預估」的是依去年的報名日期推算");
  });

  it("沒有預估項目時不加註", () => {
    expect(buildReminderMessage(buildDigest([item()], NOW))).not.toContain("預估");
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

describe("報名開始欄位", () => {
  const base = { id: "a", title: "A 大學" };
  // 台灣時間 2026-12-29
  const today = tw("2026-12-29T09:00:00");

  it("開始日與截止日分開填：兩個都用", () => {
    const [i] = buildReminderItems(
      [{ ...base, registrationStart: "116/3/23", registrationDeadline: "116/4/15 下午11:59" }],
      today
    );

    expect(i).toMatchObject({
      start: "2027-03-23T00:00:00+08:00",
      end: "2027-04-15T23:59:00+08:00",
      endHasTime: true,
      source: "current",
    });
  });

  it("開始日欄位優先於截止欄位裡的區間開頭", () => {
    const [i] = buildReminderItems(
      [{ ...base, registrationStart: "116/3/25", registrationDeadline: "116/3/20–116/4/15" }],
      today
    );

    expect(i.start).toBe("2027-03-25T00:00:00+08:00");
  });

  it("開始日晚於截止日是填錯，忽略它", () => {
    const [i] = buildReminderItems(
      [{ ...base, registrationStart: "116/5/1", registrationDeadline: "116/3/20–116/4/15" }],
      today
    );

    expect(i.start).toBe("2027-03-20T00:00:00+08:00");
  });

  it("只填開始日、截止日待公告：只提醒開始", () => {
    const [i] = buildReminderItems(
      [{ ...base, registrationStart: "116/3/23", registrationDeadline: "待公告", reference: "114/12/22–115/1/19" }],
      today
    );

    expect(i).toMatchObject({ start: "2027-03-23T00:00:00+08:00", source: "current" });
    expect(i.end).toBeUndefined();
  });

  it("只知道開始日：先倒數，開始當天提醒，過了就推到明年", () => {
    const [i] = buildReminderItems([{ ...base, registrationStart: "116/3/23" }], today);

    const before = buildDigest([i], today)[0];
    const onDay = buildDigest([i], tw("2027-03-23T09:00:00"))[0];
    const after = buildDigest([i], tw("2027-03-24T09:00:00"));

    expect(before).toMatchObject({ phase: "notStarted", daysToStart: 84, endKnown: false, estimated: false });
    expect(onDay).toMatchObject({ phase: "open", endKnown: false, estimated: false });
    expect(after).toEqual([]); // 過了開始日，下一次是明年，超過半年
  });

  it("只知道開始日的訊息：寫「截止日待公告」", () => {
    const items = buildReminderItems([{ ...base, registrationStart: "116/3/23" }], today);

    const msg = buildReminderMessage(buildDigest(items, today));

    expect(msg).toContain("🟢 84 天後開始報名\nA 大學\n開始 116/3/23（二）\n截止日待公告");
  });

  it("開始當天、截止日未知：標題是「今天開始報名」", () => {
    const items = buildReminderItems([{ ...base, registrationStart: "116/3/23" }], tw("2027-03-01T09:00:00"));

    const msg = buildReminderMessage(buildDigest(items, tw("2027-03-23T09:00:00")));

    expect(msg).toContain("🟢 今天開始報名\nA 大學");
  });

  it("開始日填「待公告」之類讀不出來時，退回截止欄位的區間", () => {
    const [i] = buildReminderItems(
      [{ ...base, registrationStart: "待公告", registrationDeadline: "116/3/20–116/4/15" }],
      today
    );

    expect(i.start).toBe("2027-03-20T00:00:00+08:00");
  });

  it("sanitizeInputs 會帶過報名開始欄位並限制長度", () => {
    const [i] = sanitizeInputs([{ id: "a", title: "A", registrationStart: "1".repeat(500) }]);

    expect(i.registrationStart).toHaveLength(120);
  });
});


describe("訊息版面：每個項目四行", () => {
  it("狀態、學校、開始、截止各一行，項目之間不混在同一行", () => {
    const msg = buildReminderMessage(
      buildDigest(
        [
          item({ id: "a", title: "輔仁大學 資訊管理學系碩士在職專班", start: "2025-12-15T00:00:00+08:00", end: "2026-01-14T17:00:00+08:00" }),
          item({ id: "b", title: "B 大學", end: "2026-01-20T12:00:00+08:00" }),
        ],
        NOW
      )
    );

    expect(msg.split("\n")).toEqual([
      "⏰ <b>報名日期提醒</b>（未來半年內 2 間）",
      "",
      "🟠 報名中・2 天後截止",
      "輔仁大學 資訊管理學系碩士在職專班",
      "開始 114/12/15（一）",
      "截止 115/1/14（三） 17:00",
      "⚪ 報名中・8 天後截止",
      "B 大學",
      "截止 115/1/20（二） 12:00",
    ]);
  });

  it("不再使用全形空格縮排或把日期擠在同一行", () => {
    const msg = buildReminderMessage(buildDigest([item({ start: "2026-01-01T00:00:00+08:00" })], NOW));

    expect(msg).not.toContain("　");
  });
});

describe("放榜時間", () => {
  const base = { id: "r", title: "R 大學", website: undefined };

  it("報名階段的學校：放榜日附在項目底下", () => {
    const items = buildReminderItems(
      [{ ...base, registrationDeadline: "115/2/20", resultDate: "115/4/20 下午5:00", status: "報名中" }],
      NOW
    );
    const msg = buildReminderMessage(buildDigest(items, NOW));
    expect(msg).toContain("放榜 115/4/20（一） 17:00");
  });

  it("已報名等放榜的學校：列在「等放榜」，沒有放榜日的不列", () => {
    const items = buildReminderItems(
      [
        { ...base, id: "a", title: "A", resultDate: "115/1/20", status: "已報名" },
        { ...base, id: "b", title: "B", status: "審查中" },
        { ...base, id: "c", title: "C", resultDate: "115/1/5", status: "放榜等待" },
        { ...base, id: "d", title: "D", resultDate: "115/1/20", status: "錄取" },
      ],
      NOW
    );
    const waiting = buildResultDigest(items, NOW);
    expect(waiting.map((w) => w.item.id)).toEqual(["a"]);
    expect(waiting[0].days).toBe(8);

    const msg = buildReminderMessage([], undefined, waiting);
    expect(msg).toContain("放榜提醒");
    expect(msg).toContain("8 天後放榜");
    expect(msg).toContain("放榜 115/1/20（二）");
  });

  it("放榜日超過半年的不列", () => {
    const items = buildReminderItems([{ ...base, resultDate: "116/6/1", status: "已報名" }], NOW);
    expect(buildResultDigest(items, NOW)).toEqual([]);
  });

  it("sanitizeInputs 保留並限制 resultDate 長度", () => {
    const [i] = sanitizeInputs([{ id: "a", title: "A", resultDate: "1".repeat(500) }]);
    expect(i.resultDate).toHaveLength(120);
  });
});
