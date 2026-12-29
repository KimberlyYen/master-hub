"use client";

import { useEffect, useState } from "react";
import { useUserStorage } from "./UserStorageProvider";

type Entry = {
  title: string;
  phase: "notStarted" | "open" | "unannounced";
  daysToStart?: number;
  daysToEnd?: number;
  start: string | null;
  end: string | null;
  reference: string | null;
};

type Overview = {
  telegram: boolean;
  updatedAt: string | null;
  total: number;
  upcoming: Entry[];
};

function countdown(days: number, suffix: string): string {
  return days === 0 ? `今天${suffix}` : days === 1 ? `明天${suffix}` : `${days} 天後${suffix}`;
}

function describe(e: Entry): string {
  if (e.phase === "unannounced") {
    return e.reference ? `尚未公告（去年：${e.reference}）` : "今年的報名日期尚未公告";
  }
  if (e.phase === "notStarted") {
    return `${countdown(e.daysToStart!, "開始報名")}，截止 ${e.end}`;
  }
  return `報名中・${countdown(e.daysToEnd!, "截止")}（${e.end}）`;
}

export default function ReminderSettings() {
  const { isLoggedIn } = useUserStorage();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!isLoggedIn) return;
    let alive = true;
    fetch("/api/reminders")
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!alive) return;
        if (res.ok) setData(json);
        else setError(json.error ?? "讀取提醒設定失敗");
      })
      .catch(() => alive && setError("讀取提醒設定失敗"));
    return () => {
      alive = false;
    };
  }, [isLoggedIn]);

  async function checkNow() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/reminders/check", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: json.error ?? "傳送失敗" });
      else
        setMsg({
          ok: true,
          text: json.sent > 0 ? `已傳送 ${json.sent} 項提醒到 Telegram` : "目前沒有報名日期還沒到的學校",
        });
    } catch {
      setMsg({ ok: false, text: "傳送失敗，請稍後再試" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
      <div>
        <p className="text-sm font-semibold text-zinc-700">報名日期提醒（Telegram）</p>
        <p className="text-xs text-zinc-400 mt-0.5">
          只要當年度的報名日期還沒到（包含今年尚未公告日期的學校），每天早上 9 點會傳一則彙整到 Telegram。
          狀態改成「已報名」或之後、報名截止後的學校不再列入。
        </p>
      </div>

      {!isLoggedIn && (
        <p className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2 text-xs text-amber-700">
          請用 Google 帳號登入才能使用。訪客資料只存在本機瀏覽器，伺服器看不到，也不會發提醒。
        </p>
      )}

      {isLoggedIn && error && (
        <p className="rounded-lg bg-red-50 border border-red-100 px-3 py-2 text-xs text-red-600">{error}</p>
      )}

      {isLoggedIn && data && (
        <div className="space-y-3">
          {!data.telegram && (
            <p className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2 text-xs text-amber-700">
              尚未設定 Telegram，請先在上方「通知設定」填寫並測試。
            </p>
          )}
          <p className="text-xs text-zinc-500">
            {data.updatedAt
              ? `目前有 ${data.total} 間學校的報名日期還沒到（最後同步：${new Date(data.updatedAt).toLocaleString("zh-TW")}）`
              : "尚未同步。開啟「研究所申請追蹤」頁面後約一分鐘內會自動同步。"}
          </p>

          {data.upcoming.length > 0 && (
            <ul className="space-y-1.5">
              {data.upcoming.map((e, i) => (
                <li key={`${e.title}-${i}`} className="text-xs text-zinc-600">
                  <span className="font-medium text-zinc-700">{e.title}</span>
                  {"　"}
                  <span className="text-zinc-500">{describe(e)}</span>
                </li>
              ))}
              {data.total > data.upcoming.length && (
                <li className="text-xs text-zinc-400">…還有 {data.total - data.upcoming.length} 間</li>
              )}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void checkNow()}
              disabled={busy || !data.telegram}
              className="rounded-lg px-4 py-2 text-sm border border-zinc-200 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {busy ? "傳送中..." : "立即傳送一次"}
            </button>
            {msg && <p className={`text-xs ${msg.ok ? "text-green-600" : "text-red-600"}`}>{msg.text}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
