export type ParsedBrochureField = {
  key: string;
  label: string;
  value: string;
};

export type DepartmentCandidate = {
  name: string;
  code?: string;
  quota?: string;
  /** 簡章中該系所專屬區塊的文字（有「碩士班別」之類的標題時才有） */
  section?: string;
};

export type ParsedBrochure = {
  school?: string;
  website?: string;
  department?: string;
  code?: string;
  quota?: string;
  workExpRequired?: string;
  applicationFee?: string;
  classSchedule?: string;
  brochureDate?: string;
  registrationDeadline?: string;
  documentDeadline?: string;
  examDate?: string;
  resultDate?: string;
  contact?: string;
  remarks?: string;
  scoring: { label: string; percentage: string }[];
  requiredDocuments: { label: string; required: boolean }[];
  /** 文件中出現的所有系所／組別，同一份文件有多個時讓使用者挑選 */
  departments: DepartmentCandidate[];
  rawText: string;
  fields: ParsedBrochureField[];
};

const DATE_RULES: { pattern: RegExp; key: keyof ParsedBrochure; label: string }[] = [
  { pattern: /簡章|公告招生|招生公告/, key: "brochureDate", label: "公告簡章" },
  { pattern: /報名.{0,12}(截止|至|時間|開始|期間|日期|登錄)|取得繳費帳號|報名專用碼|上網登錄報名/, key: "registrationDeadline", label: "報名截止" },
  { pattern: /備審|繳交資料|上傳資料|審查資料.*截止|書面資料|掛號郵寄|自行送件/, key: "documentDeadline", label: "備審截止" },
  { pattern: /面試|口試|筆試/, key: "examDate", label: "考試／面試" },
  { pattern: /放榜|榜單|錄取公告|成績通知單/, key: "resultDate", label: "放榜日期" },
];

const DOC_KEYWORDS = [
  "學歷",
  "成績單",
  "自傳",
  "履歷",
  "工作年資",
  "年資證明",
  "推薦函",
  "專業工作",
  "在職證明",
  "身分證",
  "畢業證書",
  "讀書計畫",
  "研究計畫",
];

// 日期：民國或西元；斜線、點、橫線、「年月日」皆可，統一輸出成民國「115/1/19」。
const DATE_TOKEN =
  /(?:民國\s*)?(\d{2,4})\s*(?:年|[\/.\-])\s*(\d{1,2})\s*(?:月|[\/.\-])\s*(\d{1,2})\s*日?/g;
// 星期；OCR 常把「二」讀成 =、「四」讀成 1、「日」讀成 8，括號內也常夾空白
// 也認「(星期一)」「（週三）」這種寫法
const WEEKDAY =
  /[（(]\s*(?:(?:星期|週|周|禮拜)[一二三四五六日天]|[一二三四五六日天=—\-_1-8iIl|])\s*[）)]/g;
// 「上午 9 時」「下午 11 時 59 分」→「上午9:00」「下午11:59」
const CN_CLOCK = /(上午|中午|下午|晚上)?\s*(\d{1,2})\s*時(?:\s*(\d{1,2})\s*分)?/g;
// 兩個日期之間可夾時間：「115.11.25 12:00～116.12.16」
const RANGE_JOIN = /^\s*(?:(?:上午|中午|下午|晚上)?\s*\d{1,2}[:：]\d{2})?\s*[–—\-~～至到起]+\s*$/;
const TIME_AFTER = /^\s*((?:上午|中午|下午|晚上)?\s*\d{1,2}[:：]\d{2})/;
// 結尾沒寫年份的區間：「115/1/5 至 1/19」「1月5日～1月19日」
const SHORT_END =
  /^\s*(?:(?:上午|中午|下午|晚上)?\s*\d{1,2}[:：]\d{2})?\s*[–—\-~～至到]+\s*(\d{1,2})\s*(?:月|[\/.])\s*(\d{1,2})\s*日?/;

type DateHit = { roc: string; year: number; month: number; day: number; end: number; start: number };

function toRocYear(y: number): number | null {
  if (y >= 100 && y <= 199) return y;
  if (y >= 2011 && y <= 2100) return y - 1911;
  return null;
}

function findDates(str: string): DateHit[] {
  const hits: DateHit[] = [];
  for (const m of str.matchAll(DATE_TOKEN)) {
    const year = toRocYear(Number(m[1]));
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (year === null || month < 1 || month > 12 || day < 1 || day > 31) continue;
    hits.push({
      roc: `${year}/${month}/${day}`,
      year,
      month,
      day,
      start: m.index!,
      end: m.index! + m[0].length,
    });
  }
  return hits;
}

/** 區間優先，沒有區間取該行最後一個日期；有時間（中午12:00）就接在後面。 */
export function extractDateText(raw: string): string | null {
  // 用空白取代，避免「5（五）12:00」黏成「512:00」
  const str = raw
    .replace(WEEKDAY, " ")
    .replace(CN_CLOCK, (_, period: string | undefined, h: string, m: string | undefined) =>
      `${period ?? ""}${h}:${(m ?? "0").padStart(2, "0")}`
    );
  const hits = findDates(str);
  if (!hits.length) return null;

  const withTime = (text: string, end: number) => {
    const t = str.slice(end).match(TIME_AFTER);
    return t ? `${text} ${t[1].replace(/\s+/g, "")}` : text;
  };

  for (let i = 0; i < hits.length; i++) {
    const cur = hits[i];
    const next = hits[i + 1];
    if (next && RANGE_JOIN.test(str.slice(cur.end, next.start))) {
      return withTime(`${cur.roc}–${next.roc}`, next.end);
    }
    const short = str.slice(cur.end).match(SHORT_END);
    if (short) {
      const month = Number(short[1]);
      const year = month < cur.month ? cur.year + 1 : cur.year;
      const endText = `${year}/${month}/${Number(short[2])}`;
      return withTime(`${cur.roc}–${endText}`, cur.end + short[0].length);
    }
  }
  const last = hits[hits.length - 1];
  return withTime(last.roc, last.end);
}

// 全形數字與符號轉半形，只動數字與日期用的符號，不動全形冒號等中文標點
function normalizeNumerals(text: string): string {
  return text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/／/g, "/")
    .replace(/．/g, ".")
    .replace(/－/g, "-")
    .replace(/～/g, "~");
}

// OCR 常把數字讀成字母：只修「含數字的數字／日期串」裡的 O、l、I、|，一般英文單字不動
function fixOcrDigits(text: string): string {
  return text.replace(
    /(?<![A-Za-z])[\dOolI|][\dOolI|]*(?:[\/.\-,][\dOolI|]+)+(?![A-Za-z])/g,
    (m) => (/\d/.test(m) ? m.replace(/[Oo]/g, "0").replace(/[lI|]/g, "1") : m)
  );
}

// 報名費：支援千分位、新臺幣、NT$、「元整」；免費不回傳金額
const FEE_LABEL = /報名費用?|報名手續費|手續費|報考費|考試費用|審查費|^費用/;
const FEE_AMOUNT = /(?:新臺幣|新台幣|NT\$?|\$)?\s*(\d{1,3}(?:,\d{3})+|\d{3,5})\s*元/;

export function extractApplicationFee(lines: string[]): string | undefined {
  for (let i = 0; i < lines.length; i++) {
    const label = lines[i].match(FEE_LABEL);
    if (!label) continue;
    const after = lines[i].slice(label.index! + label[0].length);
    const amount =
      after.match(FEE_AMOUNT) ??
      // 標籤自成一行、金額在下一行
      (lines[i].length <= 12 ? lines[i + 1]?.match(FEE_AMOUNT) : null);
    if (amount) return amount[1].replace(/,/g, "");
  }
  return undefined;
}

// OCR 會把網域大小寫弄亂（wWww），網域一律小寫；路徑區分大小寫，維持原樣
function normalizeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const m = url.match(/^(https?:\/\/[^/]+)(.*)$/i);
  return m ? m[1].toLowerCase() + m[2] : url;
}

const CN_DIGITS: Record<string, number> = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

function chineseYears(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const n = CN_DIGITS[raw] ?? Number(raw);
  return n ? `${n}年以上` : undefined;
}

function firstMatch(text: string, pattern: RegExp): string | undefined {
  const m = text.match(pattern);
  return m?.[1]?.trim();
}

function pushField(
  fields: ParsedBrochureField[],
  key: string,
  label: string,
  value: string | undefined
) {
  if (!value?.trim()) return;
  fields.push({ key, label, value: value.trim() });
}

const DEPARTMENT_NAME =
  /([\u4e00-\u9fffA-Za-z]{2,40}(?:學系|研究所|學位學程|學程|專班))(?:[（(]([^）)]{1,20})[）)])?/g;

// 每個系所各有一個區塊，標題像「碩士班別 資訊管理學系碩士在職專班」
const SECTION_HEADING =
  /^(?:碩士班別|碩士班組別|報考班別|報考系所|專班名稱|班別)\s*[:：]?\s*([\u4e00-\u9fffA-Za-z0-9（）()／、\-]{3,50}?(?:學系|研究所|學位學程|學程|專班))\s*(?:[（(][^）)]*[）)])?\s*$/;

export function splitDepartmentSections(lines: string[]): { name: string; text: string }[] {
  const sections: { name: string; lines: string[] }[] = [];
  for (const line of lines) {
    const heading = line.match(SECTION_HEADING);
    if (heading) sections.push({ name: heading[1], lines: [line] });
    else sections.at(-1)?.lines.push(line);
  }
  return sections.map((sec) => ({ name: sec.name, text: sec.lines.join("\n") }));
}

// 句子片段不是系所名稱（「請洽詢報考專班」「依各專班」之類）
const NOT_A_DEPARTMENT = /[請於至依或洽是否實際以託攜並未得再期望本試當]|報考|錄取|學年度|各專班|所屬|同一/;

/** 優先用每個系所的專屬區塊；沒有區塊標題時，逐行找系所名稱。 */
export function extractDepartments(lines: string[]): DepartmentCandidate[] {
  const sections = splitDepartmentSections(lines);
  if (sections.length) {
    const seen = new Map<string, DepartmentCandidate>();
    for (const sec of sections) {
      if (seen.has(sec.name)) continue;
      const parsed = parseBrochureCore(sec.text, false);
      seen.set(sec.name, {
        name: sec.name,
        code: parsed.code,
        quota: parsed.quota,
        section: sec.text,
      });
    }
    return [...seen.values()];
  }

  const found = new Map<string, DepartmentCandidate>();

  for (const line of lines) {
    const names = [...line.matchAll(DEPARTMENT_NAME)];
    // 一行出現多個系所時代碼與名額對不上，只收名稱
    const single = names.length === 1;
    for (const m of names) {
      const name = m[1].replace(/^.*大學/, "").trim();
      // 「碩士在職專班」之類的招生標題不是系所
      if (name.length < 3 || /^(碩士|博士|在職)/.test(name) || NOT_A_DEPARTMENT.test(name) || found.has(name)) continue;
      found.set(name, {
        name,
        code: single ? line.match(/(?:^|\s)(\d{4}[A-Z]|\d{3,4}[A-Z]?)(?!\s*名)(?=\s|$)/)?.[1] : undefined,
        quota: single ? line.match(/(\d{1,3})\s*名/)?.[1] : undefined,
      });
    }
  }
  return [...found.values()];
}

const CJK = "\\u4e00-\\u9fff\\u3000-\\u303f（）「」【】《》、，。：；！？";

/**
 * OCR 文字清理：tesseract 會在中文字之間插空白、吃掉日期的點、混入表格框線。
 * 只用在 OCR 結果；有文字層的 PDF 不需要。
 */
export function cleanOcrText(text: string): string {
  return text
    .replace(new RegExp(`([${CJK}])[ \\t]+(?=[${CJK}])`, "g"), "$1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/(?:^|\s)\|(?=\s|$)/gm, " ")
    // 「1163.8」其實是「116.3.8」：民國年後面的點被吃掉
    .replace(/\b(11\d)(1[0-2]|[1-9])\.(\d{1,2})\b(?!\.\d)/g, "$1.$2.$3");
}

function bigrams(text: string): Set<string> {
  const t = text.replace(/\s+/g, "");
  const set = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
}

function isSimilar(a: Set<string>, b: Set<string>): boolean {
  if (!a.size || !b.size) return false;
  let shared = 0;
  for (const g of a) if (b.has(g)) shared++;
  return shared / (a.size + b.size - shared) >= 0.5;
}

/**
 * 多組 OCR 結果合併：以第一份為底，其餘只補上「沒有相似行」的行。
 * 讀壞的版本常產生同一行的亂碼變體，不跳過會讓亂碼堆進結果。
 */
export function mergeOcrTexts(texts: string[]): string {
  const merged: { line: string; grams: Set<string> }[] = [];
  for (const text of texts) {
    for (const line of text.split("\n")) {
      const grams = bigrams(line);
      if (!line.trim()) continue;
      if (merged.some((m) => isSimilar(m.grams, grams))) continue;
      merged.push({ line, grams });
    }
  }
  return merged.map((m) => m.line).join("\n");
}

/** 選定系所後：該系所專屬區塊的欄位優先，其餘（日期、學校）沿用整份簡章。 */
export function patchForDepartment(
  parsed: ParsedBrochure,
  candidate: DepartmentCandidate
): BrochureFormPatch {
  const patch = parsedToFormPatch(parsed);
  patch.department = candidate.name;
  if (candidate.code) patch.code = candidate.code;
  if (candidate.quota) patch.quota = candidate.quota;
  if (!candidate.section) return patch;
  delete patch.remarks;

  const own = parsedToFormPatch(parseBrochureCore(candidate.section, false));
  // 區塊內抓到的學校常是「教育部立案之本國大學」這類句子，不採用
  for (const key of Object.keys(own) as (keyof BrochureFormPatch)[]) {
    if (key === "school" || key === "department" || key === "website") continue;
    const value = own[key];
    if (value === undefined || (Array.isArray(value) && !value.length)) continue;
    (patch as Record<string, unknown>)[key] = value;
  }
  return patch;
}

export function parseBrochureText(rawText: string): ParsedBrochure {
  return parseBrochureCore(rawText, true);
}

// withDepartments=false：解析單一系所區塊時不再偵測系所，避免區塊標題造成無限遞迴
function parseBrochureCore(rawText: string, withDepartments: boolean): ParsedBrochure {
  const text = rawText.replace(/\r/g, "\n");
  const lines = fixOcrDigits(normalizeNumerals(text))
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const joined = lines.join("\n");
  const fields: ParsedBrochureField[] = [];

  const school =
    firstMatch(joined, /([\u4e00-\u9fff]{2,12}大學)/) ??
    firstMatch(joined, /([\u4e00-\u9fff]{2,12}科技大學)/);
  const departmentRaw =
    firstMatch(joined, /([\u4e00-\u9fffA-Za-z0-9（）／\-· ]{2,40}(?:學系|系所|系(?!統)))/);
  // 「考試系所」「報考系所」是表格欄名，不是系所
  const department =
    departmentRaw && !/(?:考試|報考|招生|各|本|所屬)系所$/.test(departmentRaw) ? departmentRaw : undefined;
  const website = normalizeUrl(
    firstMatch(joined, /網\s*址[:：\s]*(https?:\/\/[^\s)）」]+)/i) ??
      firstMatch(joined, /(https?:\/\/[^\s)）」]+)/i)
  );
  const code =
    firstMatch(joined, /(?:組別代號|招生代碼|代號)[:：\s]*(\d{3,4}[A-Z]?)/i) ??
    firstMatch(joined, /\b(\d{4}[A-Z])\b/);
  const quota =
    firstMatch(joined, /(?:招生|核定|錄取|名額).*?(\d{1,3})\s*名/) ??
    firstMatch(joined, /(\d{1,3})\s*名(?:\s|$)/);
  const workExpRequired =
    firstMatch(joined, /(?:工作經驗|工作年資|年資).*?(\d+\s*年以上?)/) ??
    chineseYears(joined.match(/(?:服務|工作|任職)\s*(?:滿)?\s*([一二兩三四五六七八九十]|\d+)\s*年(?:以上)?/)?.[1]) ??
    // 「工作經驗滿 2 年」「3 年以上工作年資」
    chineseYears(joined.match(/(?:工作經驗|工作年資|相關經驗)[^\n，,]{0,6}?([一二兩三四五六七八九十]|\d+)\s*年/)?.[1]) ??
    chineseYears(joined.match(/([一二兩三四五六七八九十]|\d+)\s*年以上\s*(?:的)?(?:相關)?(?:工作|服務)?(?:經驗|年資)/)?.[1]) ??
    (/(?:工作經驗|工作年資).{0,8}1\s*年/.test(joined) ? "1年以上" : undefined);
  const applicationFee = extractApplicationFee(lines);
  const classSchedule =
    firstMatch(joined, /(?:上課時間|授課時間)[:：]?\s*([^\n]{4,40})/) ??
    firstMatch(joined, /((?:夜間|週末|假日|平日)[^\n。，]{0,12}上課[^\n。，]{0,8})/);
  const contact =
    firstMatch(joined, /(\(\d{2,4}\)\s*\d{3,4}[-–]\d{3,4}(?:\s*(?:分機|轉)\s*\d{2,5})?)/) ??
    firstMatch(joined, /(\(\d{2,4}\)\s*\d{6,8}(?:\s*轉\s*\d{2,5})?)/) ??
    firstMatch(joined, /(\d{2,4}[-–]\d{3,4}[-–]\d{3,4})/);

  const parsed: ParsedBrochure = {
    school,
    website,
    department,
    code,
    quota,
    workExpRequired,
    applicationFee,
    classSchedule,
    contact,
    scoring: [],
    requiredDocuments: [],
    departments: withDepartments ? extractDepartments(lines) : [],
    rawText: text,
    fields,
  };

  // 簡章只有一個專班區塊時，名稱以標題為準（比逐行猜準）
  if (parsed.departments.length === 1 && parsed.departments[0].section) {
    parsed.department = parsed.departments[0].name;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of DATE_RULES) {
      if (!rule.pattern.test(line) || parsed[rule.key as keyof ParsedBrochure]) continue;
      let dateStr = extractDateText(line);
      // 標籤自成一行、日期在後面幾行（表格被拆行）；碰到另一個項目的標籤就停止。
      // 公告簡章的標籤太常見，只看下一行
      if (!dateStr && line.length <= 20) {
        const reach = rule.key === "brochureDate" ? 1 : 3;
        for (let j = 1; j <= reach && !dateStr; j++) {
          const next = lines[i + j];
          if (!next || DATE_RULES.some((r) => r.pattern.test(next))) break;
          dateStr = extractDateText(next);
        }
      }
      if (!dateStr) continue;
      (parsed as Record<string, unknown>)[rule.key] = dateStr;
      pushField(fields, rule.key, rule.label, dateStr);
    }
  }

  const scoringMatches = [...joined.matchAll(/(.{2,24}?)\s*(\d{1,3})\s*[%％]/g)];
  const scoring = scoringMatches
    .map((m) => ({
      // 表格列「及 | 科目一 | 資料審查 “|」（框線已被清成兩個空白）：項目名稱是最靠近百分比的那一格
      label: (m[1].split(/[|｜]|\s{2,}/).map((c) => c.trim()).filter((c) => c.replace(/[“”"'‘’\s]/g, "")).at(-1) ?? m[1])
        .replace(/^[：:\s\d.]+/, "")
        .replace(/[【《\[（(]?(?:佔|占)[:：]?$/, "")
        .replace(/[【《\[（(]$/, "")
        // 表格框線與引號、「科目一」之類的列標題
        .replace(/[|“”"'‘’]/g, " ")
        .replace(/^\s*科目\s*[一二三四五六\d]\s*/, "")
        .trim(),
      percentage: m[2],
    }))
    .filter((r) => r.label.length >= 2 && Number(r.percentage) <= 100);
  // 「審查成績*30%」「總成績=…」是計算公式的重複描述，不是配分項目
  const scoringItems = scoring.filter(
    (r, i, all) =>
      !/[*×=＝+＋:：]|計算|\d|^系所[「『“"]?電?$|聯絡|網址/.test(r.label) &&
      // 同百分比、標籤只差一個字（OCR 把「審查」讀成「考查」）視為重複
      all.findIndex(
        (x) =>
          x.percentage === r.percentage &&
          x.label.length === r.label.length &&
          [...x.label].filter((ch, k) => ch !== r.label[k]).length <= 1
      ) === i
  );

  if (scoringItems.length) {
    parsed.scoring = scoringItems.slice(0, 6);
    pushField(
      fields,
      "scoring",
      "考試配分",
      scoringItems.map((s) => `${s.label} ${s.percentage}%`).join("、")
    );
  }

  const docSet = new Set<string>();
  const addDoc = (label: string, line: string) => {
    if (label.length < 2 || docSet.has(label)) return;
    docSet.add(label);
    parsed.requiredDocuments.push({
      label,
      required: !/選繳|選填|非必要/.test(line),
    });
  };
  for (const line of lines) {
    // 「備審文件：自傳、學歷證明、工作年資證明」一行列出多份文件，逐一拆開
    const list = line.match(/^(?:備審|應繳|繳交|必繳)(?:文件|資料)[:：]\s*(.+)$/);
    if (list) {
      for (const item of list[1].split(/[、，,；;]/)) addDoc(item.trim().slice(0, 40), line);
      continue;
    }
    for (const kw of DOC_KEYWORDS) {
      if (!line.includes(kw)) continue;
      // 「工作年資累計達一年以上」是報考資格，不是要繳的文件
      if (/累計|達.{0,2}年|年以上/.test(line) && !/證明|證書|證件/.test(line)) continue;
      const cleaned = line
        .replace(/^[\d.、\s]+/, "")
        .replace(/[（(][^）)]*[）)]/g, "")
        .replace(/[（(][^）)]*$/, "")
        // 表格兩欄被併成一行時，只留左欄的文件名稱：截到「※」前，去掉日期與寄件說明
        .split(/[※◎]/)[0]
        .split(/[,，；;]/)[0]
        .replace(/(?:掛號郵寄|自行送件).*$/, "")
        .replace(/\d{2,4}[./]\d{1,2}[./]\d{1,2}.*$/, "")
        // 「報名 2. 學歷證件」「系所 |2. 學習及研究計畫」：只留編號之後（編號是 1～2 位數）
        .replace(/^.*?[\s|]\d{1,2}\.(?!\d)\s*/, "")
        .replace(/\s{2,}/g, " ")
        .replace(/[。．.]+$/, "")
        .trim();
      // 太長的是整段說明的片段；含拉丁字母或框線的多半是 OCR 亂碼
      if (cleaned.length > 30 || /[|]|[A-Za-z]{2,}/.test(cleaned)) continue;
      addDoc(cleaned, line);
    }
  }

  if (parsed.requiredDocuments.length) {
    pushField(
      fields,
      "requiredDocuments",
      "備審文件",
      parsed.requiredDocuments.map((d) => d.label).join("、")
    );
  }

  // 「附註」「備註」開頭的行優先；沒有才退回含關鍵字的行
  const labelledRemark = lines
    .find((l) => /^(?:附註|備註|注意事項?)[:：\s]/.test(l))
    ?.replace(/^(?:附註|備註|注意事項?)[:：\s]*/, "");
  const remarkLine =
    labelledRemark ??
    lines.find((l) => /^[※◎•‧\s]*(?:注意|備註)|未達|不予錄取|取消報名/.test(l));
  if (remarkLine) {
    parsed.remarks = remarkLine.slice(0, 200);
    pushField(fields, "remarks", "備註", parsed.remarks);
  }

  pushField(fields, "school", "學校名稱", school);
  pushField(fields, "department", "系所名稱", parsed.department);
  pushField(fields, "website", "系所網址", website);
  pushField(fields, "code", "組別代號", code);
  pushField(fields, "quota", "招生名額", quota);
  pushField(fields, "workExpRequired", "工作年資", workExpRequired);
  pushField(fields, "applicationFee", "報名費", applicationFee);
  pushField(fields, "classSchedule", "上課時間", classSchedule);
  pushField(fields, "contact", "聯絡方式", contact);

  parsed.fields = fields.filter(
    (f, i, arr) => arr.findIndex((x) => x.key === f.key) === i
  );

  return parsed;
}

export type BrochureFormPatch = {
  website?: string;
  school?: string;
  department?: string;
  code?: string;
  quota?: string;
  workExpRequired?: string;
  applicationFee?: string;
  classSchedule?: string;
  brochureDate?: string;
  registrationStart?: string;
  registrationDeadline?: string;
  documentDeadline?: string;
  examDate?: string;
  resultDate?: string;
  contact?: string;
  remarks?: string;
  scoring?: { label: string; percentage: string }[];
  requiredDocuments?: { label: string; required: boolean }[];
};

/** 「114/12/22–115/1/19 中午12:00」拆成開始日與截止；沒有區間時只有截止。 */
export function splitRegistrationRange(text: string | undefined): {
  start?: string;
  deadline?: string;
} {
  if (!text) return {};
  const i = text.indexOf("–");
  if (i < 0) return { deadline: text };
  return { start: text.slice(0, i).trim() || undefined, deadline: text.slice(i + 1).trim() || undefined };
}

export function parsedToFormPatch(parsed: ParsedBrochure): BrochureFormPatch {
  return {
    school: parsed.school,
    website: parsed.website,
    department: parsed.department,
    code: parsed.code,
    quota: parsed.quota,
    workExpRequired: parsed.workExpRequired,
    applicationFee: parsed.applicationFee,
    classSchedule: parsed.classSchedule,
    brochureDate: parsed.brochureDate,
    registrationStart: splitRegistrationRange(parsed.registrationDeadline).start,
    registrationDeadline: splitRegistrationRange(parsed.registrationDeadline).deadline,
    documentDeadline: parsed.documentDeadline,
    examDate: parsed.examDate,
    resultDate: parsed.resultDate,
    contact: parsed.contact,
    remarks: parsed.remarks,
    scoring: parsed.scoring.length ? parsed.scoring : undefined,
    requiredDocuments: parsed.requiredDocuments.length
      ? parsed.requiredDocuments
      : undefined,
  };
}
