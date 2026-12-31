# 研究所-報名追蹤 ( Master Hub )

**給正在報考研究所的你** — 一個幫你集中管理多校申請、備審文件與重要時程的追蹤工具。

同時要準備好幾間學校的簡章、報名截止日、備審資料與面試日期？Master Hub 把這些資訊收在同一個地方，減少漏看公告、錯過截止日的風險。

線上版本：[master-hub-dun.vercel.app](https://master-hub-dun.vercel.app)

---

## 適合誰使用？

- 正在準備報考**碩士班**（含在職專班、一般生）的上班族或學生
- 同時申請**多所學校、多個系所**，需要比較志願與進度
- 想追蹤各校**報名、備審、面試**等關鍵日期，不想靠記憶或散落各處的筆記
- 希望系所官網有更新時能**自動提醒**，不用每天手動刷新網頁

---

## 你可以用它做什麼

| 功能 | 對你的幫助 |
|------|-----------|
| **申請追蹤** | 記錄每間學校的申請狀態（報名中、審查中、待面試、錄取等），勾選必繳文件是否完成 |
| **前三志願** | 標記第一～第三志願，一眼看出優先順序 |
| **文件總覽** | 跨校檢視必繳文件清單，集中管理備審進度 |
| **申請時程** | 甘特圖呈現報名、備審、面試等日期，避免撞期 |
| **自動爬蟲** | 定期抓取系所官網，偵測招生時程更新並提示是否套用 |
| **通知提醒** | 可設定 Telegram 或 Email，爬蟲完成後自動通知 |
| **附件上傳** | 上傳備審相關檔案（需 Supabase 設定，選用） |
| **多語系** | 支援 Google 翻譯切換語言，方便查閱外文簡章頁面時對照介面 |

---

## 快速開始（使用者）

1. 開啟 [master-hub-dun.vercel.app](https://master-hub-dun.vercel.app)
2. 使用 **Google 帳號登入**，或選擇 **以訪客身分繼續**（資料僅保存在本機瀏覽器）
3. 在 **研究所申請追蹤** 頁查看內建學校，或至 **學校設定** 新增你想報考的系所
4. 更新各校申請狀態、勾選文件、標記志願
5. 至 **追蹤設定** 設定爬蟲頻率與通知方式，讓系統幫你盯官網更新

> **小提醒：** 訪客模式的資料存在你的瀏覽器裡，清除快取或換裝置會消失；長期使用建議用 Google 登入（目前仍以本機資料為主，方便個人管理）。

---

## 內建學校

| 學校 | 系所 |
|------|------|
| 中原大學 | 資訊管理、資訊工程 |
| 輔仁大學 | 資訊管理、資訊工程 |
| 台灣科技大學 | EMRD |
| 大同科技大學 | 資訊工程 |
| 淡江大學 | 資訊工程、資訊管理 |

可在 **學校設定** 頁新增、編輯或隱藏學校，依你的報考清單客製化。

---

## 開發者指南

### 技術棧

- [Next.js 16](https://nextjs.org/)（App Router）
- [React 19](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [Tailwind CSS 4](https://tailwindcss.com/)
- [Auth.js / next-auth](https://authjs.dev/)（Google OAuth）
- [Supabase](https://supabase.com/)（檔案儲存，選用）
- [Jest](https://jestjs.io/) + [React Testing Library](https://testing-library.com/react)

### 本機開發

**需求：** Node.js 20+、npm

```bash
git clone https://github.com/KimberlyYen/master-hub.git
cd master-hub
npm install
npm run dev
```

開啟 [http://localhost:3000](http://localhost:3000)。

### 環境變數

複製並編輯 `.env.local`（此檔案不會被 git 追蹤）：

```bash
# Google 登入（必填）
AUTH_SECRET=                    # openssl rand -base64 32
AUTH_TRUST_HOST=true            # 本機 dev 建議開啟，port 變動時不必改 AUTH_URL
# AUTH_URL=                     # 正式環境再設為你的網域，例如 https://master-hub-dun.vercel.app
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
AUTH_ALLOWED_EMAILS=            # 選填，逗號分隔允許的 Gmail

# Supabase（附件上傳，選用）
SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=

# 通知 — Telegram（選用）
TELEGRAM_TOKEN=
TELEGRAM_CHAT_ID=

# 報名日期提醒專用的 Telegram 機器人（與上面爬蟲報告的機器人分開，各用各的）
REMINDER_TELEGRAM_TOKEN=
REMINDER_TELEGRAM_CHAT_ID=

# 通知 — Email（選用）
EMAIL_TO=
EMAIL_FROM=
EMAIL_PASSWORD=
EMAIL_SMTP=
EMAIL_PORT=587

# Cron 驗證（選用，用於 /api/notify）
CRON_SECRET=
```

未設定 Supabase 時，附件相關功能會停用，其餘功能仍可正常使用。

### 報名日期提醒（Telegram）

報名時間在**未來半年（180 天）內會發生**的學校（已經在報名中的一律列入），每天早上 9 點（台灣時間）會傳一則彙整到 Telegram：

- **尚未開始報名**：顯示距開始幾天，以及截止日。
- **報名中**：顯示距截止幾天，越接近截止標示越醒目（7 天內黃、3 天內橘、當天紅）。
- **日期已經過了的**（例如去年的報名日期、今年待公告時用的去年參考日期）：依每年同一時間推算下一次，並標示「預估」，提醒你留意今年的正式公告。
- 日期可以寫完整的民國／西元日期、中文寫法（例如「115 年 3 月 23 日(星期一)上午 9 時起至 115 年 4 月 15 日(星期三)下午 11 時 59 分止」），也可以只寫月日（例如「1/25」，自動取下一次）。
- 學校設定的「基本資訊」有「報名開始」欄位，與「報名截止」分開填。匯入簡章時，報名期間會自動拆成這兩格。只填了開始日、截止日還沒公告時，也會提醒開始報名，並註明「截止日待公告」。
- 今年與去年都沒有日期的學校，無法判斷報名時間，不會提醒；還沒開始報名、且開始日在半年以後的也先不提醒。

**放榜時間**：學校設定的「放榜日期」會附在報名提醒的最後一行；狀態是「已報名／審查中／待面試／已面試／放榜等待」的學校，放榜日在未來半年內的，會另外列在訊息下方的「等放榜」區塊（沒填放榜日的不列）。狀態改成錄取、備取、未錄取或放棄後就不再提醒。

要提醒哪幾間學校，可以在「追蹤設定」的「報名日期提醒」卡片勾選：預設全部勾選，新增的學校也預設會提醒；取消勾選的學校不會同步到伺服器，自然不會被提醒。勾選狀態存在這個瀏覽器，勾選後立刻生效。

運作方式：登入後，瀏覽器每分鐘把「報名日期與申請狀態」同步到伺服器；GitHub Actions 的排程（`.github/workflows/reminder-cron.yml`）每天 09:00（台灣時間）呼叫 `/api/reminders/cron` 彙整並發送。同步發生在你開啟網頁的時候，所以若很久沒開網頁就先改了狀態（例如已經報名），彙整訊息仍會用上次同步的狀態。**只有 Google 登入的帳號會同步與提醒，訪客資料只存在本機、不提醒。**

線上（Vercel）需要：

1. 設定提醒專用的 Telegram 機器人（`REMINDER_TELEGRAM_TOKEN`、`REMINDER_TELEGRAM_CHAT_ID`），可按「報名日期提醒」卡片的「通知測試」確認。這個機器人與爬蟲報告用的 `TELEGRAM_TOKEN` 分開，沒設就不會發提醒，也不會退回用爬蟲的機器人。
2. 設定 `CRON_SECRET`（任意隨機字串）。排程路徑不需登入，沒有這個密鑰會直接回 503。
3. 設定 Supabase（`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`），並在 SQL Editor 建立資料表。Vercel 的檔案系統是唯讀暫存，存不住提醒資料：

```sql
create table if not exists reminder_snapshots (
  user_key   text primary key,
  items      jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
-- 只允許伺服器端（service role）存取，避免被瀏覽器直接讀寫
alter table reminder_snapshots enable row level security;
```

本機開發不需要 Supabase，資料會存在 `data/reminders.json`。想先看會發什麼而不真的發送：`GET /api/reminders/cron?dryRun=1`（需帶 `Authorization: Bearer <CRON_SECRET>`）；也可以在「追蹤設定」頁按「立即傳送一次」。

排程改由 GitHub Actions 觸發，因為 Vercel Hobby 的 cron 只保證在指定的那一小時內執行。到 GitHub repo → Settings → Secrets and variables → Actions 新增兩個 secret：`REMINDER_APP_URL`（線上網址，例如 `https://xxx.vercel.app`）與 `CRON_SECRET`（與 Vercel 的值相同）。GitHub 的排程在尖峰時段仍可能延遲數分鐘；可在 Actions 頁籤按「Run workflow」手動測試。

### Google OAuth 設定

1. 前往 [Google Cloud Console](https://console.cloud.google.com/) → APIs & Services → Credentials
2. 建立 **OAuth 2.0 Client ID**（Web application）
3. 設定授權重新導向 URI（本機 port 依 `npm run dev` 顯示為準）：
   - 本機：`http://localhost:3000/api/auth/callback/google`（若改用 3002 等 port 需一併加入）
   - 正式：`https://master-hub-dun.vercel.app/api/auth/callback/google`
4. 將 Client ID / Secret 填入 `.env.local` 或 Vercel 環境變數
5. 若只要特定帳號能登入，設定 `AUTH_ALLOWED_EMAILS=your@gmail.com`

### 指令

| 指令 | 說明 |
|------|------|
| `npm run dev` | 啟動開發伺服器 |
| `npm run build` | 建置正式版 |
| `npm run start` | 啟動正式版伺服器 |
| `npm run lint` | 執行 ESLint |
| `npm test` | 執行 Jest 測試 |
| `npm run test:watch` | Jest 監看模式 |

### 專案結構

```
app/
├── applications/     # 申請追蹤主頁與學校資料
├── documents/        # 文件總覽
├── gantt/            # 申請時程甘特圖
├── tracking/         # 爬蟲追蹤設定
├── settings/         # 學校資料管理
├── login/            # 登入頁（Google OAuth、訪客模式）
├── api/              # API Routes（爬蟲、上傳、通知）
├── components/       # 共用 UI 元件
└── lib/              # 狀態管理、爬蟲、日期解析等
```

使用者資料（申請進度、志願、附件紀錄）主要儲存在瀏覽器 `localStorage`；上傳的檔案則存放於 Supabase Storage。

### 部署

本專案可部署至 [Vercel](https://vercel.com/)。連結 GitHub repo 後，在 Vercel 專案設定中填入上述環境變數，並 **Redeploy** 使設定生效。

```bash
npm run build   # 本地驗證建置是否成功
```

---

## 授權

Private project.
