import {
  cleanOcrText,
  extractApplicationFee,
  extractDateText,
  mergeOcrTexts,
  parseBrochureText,
  patchForDepartment,
  parsedToFormPatch,
  splitRegistrationRange,
} from "./brochureParser";

describe("parseBrochureText", () => {
  it("從招簡文字擷取學校、日期與配分", () => {
    const text = `
      中原大學 資訊管理學系
      組別代號：5461N
      招生名額 23 名
      工作年資 1年以上
      網路報名時間 114/12/22–115/1/19 中午12:00 截止
      書面審查 40%
      面試 60%
      備審文件：自傳、學歷證明、工作年資證明
      聯絡電話 (03) 265-5403
    `;

    const parsed = parseBrochureText(text);

    expect(parsed.school).toBe("中原大學");
    expect(parsed.department).toContain("資訊管理");
    expect(parsed.code).toBe("5461N");
    expect(parsed.quota).toBe("23");
    expect(parsed.registrationDeadline).toContain("115/1/19");
    expect(parsed.scoring).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: expect.stringContaining("書面審查"), percentage: "40" }),
        expect.objectContaining({ label: "面試", percentage: "60" }),
      ])
    );
    expect(parsed.requiredDocuments.length).toBeGreaterThanOrEqual(2);
    expect(parsed.contact).toContain("265-5403");
  });
});

describe("extractDepartments", () => {
  const text = `
    中原大學 碩士在職專班招生
    資訊管理學系 5461N 招生 23 名
    資訊工程學系（大數據技術組） 4761N 招生 12 名
    電子工程學系
    報名時間 114/12/22–115/1/19
    書面審查 40%
  `;

  it("列出文件中所有系所，並帶出同一行的代碼與名額", () => {
    const parsed = parseBrochureText(text);

    expect(parsed.departments).toEqual([
      { name: "資訊管理學系", code: "5461N", quota: "23" },
      { name: "資訊工程學系", code: "4761N", quota: "12" },
      { name: "電子工程學系", code: undefined, quota: undefined },
    ]);
  });

  it("日期與名額不會被誤認成組別代碼", () => {
    const parsed = parseBrochureText("資訊管理學系 報名 115/1/19 招生 100 名");

    expect(parsed.departments).toEqual([
      { name: "資訊管理學系", code: undefined, quota: "100" },
    ]);
  });

  it("只有一個系所時只回傳一筆", () => {
    expect(parseBrochureText("中原大學 資訊管理學系\n招生 23 名").departments).toHaveLength(1);
  });
});

describe("extractDateText", () => {
  it.each([
    ["報名時間 115/1/19", "115/1/19"],
    ["報名時間 115.1.19", "115/1/19"],
    ["報名時間 115-01-19", "115/1/19"],
    ["報名時間 115年1月19日", "115/1/19"],
    ["報名時間 民國115年1月19日", "115/1/19"],
    ["報名時間 115 年 1 月 19 日", "115/1/19"],
    ["報名時間 2026/1/19", "115/1/19"],
    ["報名時間 2026-01-19", "115/1/19"],
    ["報名時間 2026年1月19日", "115/1/19"],
    ["報名時間 114/12/22–115/1/19", "114/12/22–115/1/19"],
    ["報名時間 114/12/22 至 115/1/19", "114/12/22–115/1/19"],
    ["報名時間 114年12月22日～115年1月19日", "114/12/22–115/1/19"],
    ["報名時間 2025/12/22 ~ 2026/1/19", "114/12/22–115/1/19"],
    ["報名時間 115/1/5 至 1/19", "115/1/5–115/1/19"],
    ["報名時間 114年12月22日至1月19日", "114/12/22–115/1/19"],
    ["報名時間 115/1/5 至 115/1/19 中午12:00 截止", "115/1/5–115/1/19 中午12:00"],
    ["報名截止 115/1/19 17:00", "115/1/19 17:00"],
  ])("%s → %s", (input, expected) => {
    expect(extractDateText(input)).toBe(expected);
  });

  it("不是日期的數字不誤判", () => {
    expect(extractDateText("招生 23 名 版本 1.2.3 電話 02-2730-1026")).toBeNull();
    expect(extractDateText("學費 12.5.30")).toBeNull();
  });
});

describe("extractApplicationFee", () => {
  it.each([
    ["報名費 2500 元", "2500"],
    ["報名費：新臺幣 2,500 元整", "2500"],
    ["報名費用 NT$2,500 元", "2500"],
    ["報名手續費 3,200元", "3200"],
    ["報名費 新台幣1,800元（含審查費）", "1800"],
  ])("%s → %s", (line, expected) => {
    expect(extractApplicationFee([line])).toBe(expected);
  });

  it("金額在標籤的下一行", () => {
    expect(extractApplicationFee(["報名費", "新臺幣 2,500 元"])).toBe("2500");
  });

  it("免收報名費不回傳金額", () => {
    expect(extractApplicationFee(["本校碩士在職專班免收報名費"])).toBeUndefined();
  });
});

describe("parseBrochureText 的格式容錯", () => {
  it("全形數字與 OCR 把數字讀成字母", () => {
    const parsed = parseBrochureText(
      "網路報名時間 １１４年１２月２２日至１１５年１月１９日\n報名費 新臺幣 ２,５００ 元\n面試 1l5/2/O7"
    );

    expect(parsed.registrationDeadline).toBe("114/12/22–115/1/19");
    expect(parsed.applicationFee).toBe("2500");
    expect(parsed.examDate).toBe("115/2/7");
  });

  it("標籤與日期分成兩行", () => {
    const parsed = parseBrochureText(
      "報名時間\n114/12/22–115/1/19\n面試日期\n115/2/7\n放榜日期\n115/2/20"
    );

    expect(parsed.registrationDeadline).toBe("114/12/22–115/1/19");
    expect(parsed.examDate).toBe("115/2/7");
    expect(parsed.resultDate).toBe("115/2/20");
  });

  it("下一行是另一個項目的標籤時不借用日期", () => {
    const parsed = parseBrochureText("報名時間\n面試日期 115/2/7");

    expect(parsed.registrationDeadline).toBeUndefined();
    expect(parsed.examDate).toBe("115/2/7");
  });
});

describe("組別代號格式", () => {
  it.each([
    ["組別代號：5461N", "5461N"],
    ["組別代號：8280", "8280"],
    ["招生代碼 060", "060"],
  ])("%s → %s", (line, expected) => {
    expect(parseBrochureText(`資訊管理學系\n${line}`).code).toBe(expected);
  });
});

describe("含星期與時間的日期（表格式簡章）", () => {
  it.each([
    ["115.11.25（三）12:00～12.16（三）17:00", "115/11/25–115/12/16 17:00"],
    ["116.3.8（一）～3.14（日）", "116/3/8–116/3/14"],
    ["通過第一階段篩選榜單 116.3.5（五）12:00", "116/3/5 12:00"],
    ["掛號郵寄 115.12.17（四）止（國內郵戳為憑）", "115/12/17"],
    ["115.12.17（四）17:00～116.1.16（六）12:00", "115/12/17–116/1/16 12:00"],
  ])("%s → %s", (input, expected) => {
    expect(extractDateText(input)).toBe(expected);
  });
});

describe("表格被拆行的重要日程表", () => {
  const table = `
    重要日程表
    1.上網取得繳費帳號及報名專
    用碼
    115.11.25（三）12:00～12.16（三）17:00
    6.上傳備審資料及補登錄資料
    寄
    件
    掛號郵寄 115.12.17（四）止（國內郵戳為憑）
    面試
    各專班以 1 天辦理為原則
    116.3.8（一）～3.14（日）
    公布榜單及
    通過第一階段篩選榜單 116.3.5（五）12:00
    公布榜單 116.3.24（三）12:00
  `;

  it("標籤與日期相隔數行也能對上", () => {
    const parsed = parseBrochureText(table);

    expect(parsed.registrationDeadline).toBe("115/11/25–115/12/16 17:00");
    expect(parsed.documentDeadline).toBe("115/12/17");
    expect(parsed.examDate).toBe("116/3/8–116/3/14");
    expect(parsed.resultDate).toBe("116/3/5 12:00");
  });
});

describe("每個系所有自己的區塊", () => {
  const brochure = `
    國立中山大學 116 學年度研究所招生考試簡章
    報名時間 115.11.25（三）12:00～12.16（三）17:00
    面試 116.3.8（一）～3.14（日）
    請洽詢報考專班
    務必至報名系統確認
    碩士班別 生物科學系碩士在職專班
    考試組別 ／名額 (無分組) 在職生 6 名
    考試 費用 2000元
    碩士班別 資訊管理學系碩士在職專班
    具上述資格者，尚須在公私立機構服務一年以上
    考試組別
    ／名額 (無分組) 在職生 11 名
    審查【佔30%】
    面試【佔70%】
    ※第一階段成績計算方式=審查成績*30%。
    費用 2500元
    附註 在夜間及週末上課為原則。
    ※電話：(07)5252000轉4702
  `;

  it("只列出區塊標題的系所，不收句子片段", () => {
    const parsed = parseBrochureText(brochure);

    expect(parsed.departments.map((d) => d.name)).toEqual([
      "生物科學系碩士在職專班",
      "資訊管理學系碩士在職專班",
    ]);
    expect(parsed.departments[1].quota).toBe("11");
  });

  it("選定系所後，名額、費用、配分等以該區塊為準，日期沿用整份簡章", () => {
    const parsed = parseBrochureText(brochure);
    const patch = patchForDepartment(parsed, parsed.departments[1]);

    expect(patch.department).toBe("資訊管理學系碩士在職專班");
    expect(patch.quota).toBe("11");
    expect(patch.applicationFee).toBe("2500");
    expect(patch.workExpRequired).toBe("1年以上");
    expect(patch.contact).toBe("(07)5252000轉4702");
    expect(patch.classSchedule).toBe("夜間及週末上課為原則");
    expect(patch.remarks).toBe("在夜間及週末上課為原則。");
    expect(patch.scoring).toEqual([
      { label: "審查", percentage: "30" },
      { label: "面試", percentage: "70" },
    ]);
    // 匯入時報名期間拆成「報名開始」與「報名截止」兩個欄位
    expect(patch.registrationStart).toBe("115/11/25");
    expect(patch.registrationDeadline).toBe("115/12/16 17:00");
    expect(patch.examDate).toBe("116/3/8–116/3/14");
  });

  it("系所欄位不會把「報名系統」的「系」當結尾", () => {
    expect(parseBrochureText("務必至報名系統確認").department).toBeUndefined();
  });
});

describe("服務年資與聯絡電話寫法", () => {
  it.each([
    ["尚須在公私立機構服務一年以上", "1年以上"],
    ["須具工作經驗滿 2 年", "2年以上"],
    ["具有 3 年以上工作年資", "3年以上"],
  ])("%s → %s", (line, expected) => {
    expect(parseBrochureText(line).workExpRequired).toBe(expected);
  });

  it("電話含分機", () => {
    expect(parseBrochureText("電話：(07)5252000轉4702").contact).toBe("(07)5252000轉4702");
  });
});

describe("OCR 截圖（中山大學重要日程表的實際辨識結果）", () => {
  // tesseract 實際輸出：中文字間有空白、日期的點被吃掉、星期被讀成 (=) (1) (8)、夾雜表格框線
  const ocr = [
    "115 年 10 月 1 日 本 校 116 學 年 度 第 2 次 招生 委員 會 通過",
    "國 立 中 山大 學 116 學 年 度 研究 所 招生 考試 簡章",
    "《 碩 士 在 職 專 班 》",
    "重要 日 程 表",
    "必 | 上 網 取得 繳費 帳號 及 報名 專 | 115.11.25 (三 ) 12:00~12.16 (=) 17:00",
    "‧ 考 生 完成 報名 登錄 後 , 務 必 至 報名 系 統 【 已 完成 報名",
    "掛號 郵寄 115.12.17 (四 ) 止 (國 內 郵戳 為 憑 )",
    "自 行 送 件 115.12.17 ( 四) 17:00 止",
    "上 網 申請 退 費 115.12.17 (四 ) 17:00~116.1.16 (六 ) 12:00",
    "面試 1163.8 (一 ) ~3.14 (8)",
    "各 專 班 以 1 天 辦理 為 原 則 各 專 班 網 站 至 遲 於 面試 3 天 前 公告 日 期",
    "公布 榜 單 及",
    "通過 第 一 階段 篩選 榜 單",
    "Ps 上 網 列 印 成 績 通 知 單 1163.5 ( 五) 17:00 起 7% 3 %4&",
    "上 網 查詢 結果 1163.9 (=) 17:00~3.15 (一 ) 17:00",
  ].join("\n");

  it("cleanOcrText 去掉中文字間空白並補回日期的點", () => {
    const cleaned = cleanOcrText(ocr);

    expect(cleaned).toContain("國立中山大學 116 學年度研究所招生考試簡章");
    expect(cleaned).toContain("116.3.8 (一) ~3.14 (8)");
    expect(cleaned).toContain("116.3.5 (五) 17:00");
    // 正常的「115.12.17」不能被誤改
    expect(cleaned).toContain("115.12.17 (四) 止");
  });

  it("日期、學校都讀得到，雜訊不會變成配分", () => {
    const parsed = parseBrochureText(cleanOcrText(ocr));

    expect(parsed.school).toBe("國立中山大學");
    expect(parsed.registrationDeadline).toBe("115/11/25–115/12/16 17:00");
    expect(parsed.documentDeadline).toBe("115/12/17");
    expect(parsed.examDate).toBe("116/3/8–116/3/14");
    expect(parsed.resultDate).toBe("116/3/5 17:00");
    expect(parsed.scoring).toEqual([]);
    expect(parsed.department).toBeUndefined();
  });
});

describe("表格欄名與括號", () => {
  it("「考試系所」是表格欄名，不當成系所", () => {
    const parsed = parseBrochureText("※不另寄發\n一階段\n考試系所\n（預定）");

    expect(parsed.department).toBeUndefined();
  });

  it("OCR 把兩欄併成一行時，文件名稱只留左欄", () => {
    const parsed = parseBrochureText("境外學歷 (力) 切結書 ※ 持此類學歷 掛號郵寄 115.12.17 (四) 止");

    expect(parsed.requiredDocuments[0].label).toBe("境外學歷 切結書");
  });

  it("備審文件的括號只刪括號本身，不連同後面的字一起刪", () => {
    const parsed = parseBrochureText("境外學歷(力)切結書※持此類學歷（力）報考才需寄繳");

    expect(parsed.requiredDocuments[0].label).toBe("境外學歷切結書");
  });
});

describe("OCR 截圖（雲科大資管數位學習專班的實際辨識結果）", () => {
  // 放大並去掉浮水印後 tesseract 的實際輸出（節錄）
  const ocr = [
    "壹 拾 肆 、 人 系 所 分 則 招生 規定",
    "招生 系 所 rr ar vm 2 Ean 5 開 @",
    "專 班 名 稱 資訊 管理 系 資訊 科技 服務 管理 數 位 學 習 碩 士 在 職 專 班 (秋季 班 )",
    "Fa 2 https://www.mis.yuntech.edu.tw/",
    "特 定 報 考 2. 工 作 年 資 累 計 達 一 年 以 上 。 (2) 居 住 境 外 之 香港 澳門 居民 。",
    "審 查 方 式 | ff 審查 方式 | 配分 比 例 | 同 分 參 和 酌 順 序",
    "及 | 科目 一 | 資料 審查 “| 50% | 2 |",
    "1. 身 分 證件 (本 國 生 : 國 民 身 分 證 正 、 反 面 ; 非 本 國 生 : 護照 封面 、 個 人 資",
    "報名 2. 學 歷 ( 力 ) 證 件 。",
    "1. 自 傳 ( 須 包 含 學 經 歷 )",
    "2. 學 習 及 研究 計 畫",
    "網 ak © https://wWww.mis.yuntech.edu.tw/",
    "系 所 「 電 3% 1 (05)534-2601 分 機 5307",
    "聯絡 方式 | 聯 絡 人 : 柯 小 姐",
    "電子 郵件 : kocheer@yuntech.edu.tw",
  ].join("\n");

  const parsed = parseBrochureText(cleanOcrText(ocr));

  it("專班名稱、年資、網址、電話（含分機）", () => {
    expect(parsed.department).toBe("資訊管理系資訊科技服務管理數位學習碩士在職專班");
    expect(parsed.workExpRequired).toBe("1年以上");
    expect(parsed.website).toBe("https://www.mis.yuntech.edu.tw/");
    expect(parsed.contact).toBe("(05)534-2601 分機 5307");
  });

  it("配分只留真正的項目，「電話」被讀成「電 3%」的雜訊不收", () => {
    expect(parsed.scoring).toEqual([{ label: "資料審查", percentage: "50" }]);
  });

  it("備審文件不含報考資格說明", () => {
    const labels = parsed.requiredDocuments.map((d) => d.label);

    expect(labels).toEqual(expect.arrayContaining(["自傳", "學習及研究計畫"]));
    expect(labels.some((l) => l.includes("年以上"))).toBe(false);
  });
});

describe("mergeOcrTexts", () => {
  it("以第一份為底，只補沒出現過的行（忽略空白差異）", () => {
    const merged = mergeOcrTexts(["配分 50%\n面試 面談", "配 分 50%\n科目二 面試 50%"]);

    expect(merged).toBe("配分 50%\n面試 面談\n科目二 面試 50%");
  });
});

describe("備審文件清單", () => {
  it("「備審文件：A、B、C」拆成多筆", () => {
    const parsed = parseBrochureText("備審文件：自傳、學歷證明、工作年資證明");

    expect(parsed.requiredDocuments.map((d) => d.label)).toEqual([
      "自傳",
      "學歷證明",
      "工作年資證明",
    ]);
  });
});

describe("中文寫法的報名期間（雲科大網路報名登錄）", () => {
  it.each([
    [
      "115 年 3 月 23 日(星期一)上午 9 時起至 115 年 4 月 15 日(星期三)下午 11 時 59 分止",
      "115/3/23–115/4/15 下午11:59",
    ],
    ["115 年 3 月 23 日(星期一)上午 9 時起至 115 年 4 月 15 日(星期三)中午 12 時止", "115/3/23–115/4/15 中午12:00"],
    ["115年3月23日（週一）上午9時30分 至 115年4月15日（週三）下午5時", "115/3/23–115/4/15 下午5:00"],
    ["115 年 4 月 15 日(星期三)下午 11 時 59 分止", "115/4/15 下午11:59"],
  ])("%s", (input, expected) => {
    expect(extractDateText(input)).toBe(expected);
  });

  it("「報名時間」裡的「時」不會被當成時刻", () => {
    expect(extractDateText("報名時間 115/1/19")).toBe("115/1/19");
  });
});

describe("報名開始與報名截止拆成兩個欄位", () => {
  it.each([
    ["114/12/22–115/1/19 中午12:00", "114/12/22", "115/1/19 中午12:00"],
    ["115/3/23–115/4/15 下午11:59", "115/3/23", "115/4/15 下午11:59"],
    ["115/1/19", undefined, "115/1/19"],
    [undefined, undefined, undefined],
  ])("%s", (text, start, deadline) => {
    expect(splitRegistrationRange(text)).toEqual({ start, deadline });
  });

  it("匯入雲科大寫法的報名期間：開始與截止各填一格", () => {
    const parsed = parseBrochureText(
      "網路報名登錄日期 115 年 3 月 23 日(星期一)上午 9 時起至 115 年 4 月 15 日(星期三)下午 11 時 59 分止"
    );

    const patch = parsedToFormPatch(parsed);

    expect(patch.registrationStart).toBe("115/3/23");
    expect(patch.registrationDeadline).toBe("115/4/15 下午11:59");
  });

  it("只有一個日期時，只填報名截止", () => {
    const patch = parsedToFormPatch(parseBrochureText("網路報名截止 115/1/19"));

    expect(patch.registrationStart).toBeUndefined();
    expect(patch.registrationDeadline).toBe("115/1/19");
  });
});

