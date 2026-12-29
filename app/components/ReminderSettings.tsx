"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { School } from "../applications/data";
import {
  getDisabledServerSnapshot,
  getDisabledSnapshot,
  parseDisabled,
  setAllEnabled,
  setSchoolEnabled,
  subscribeDisabled,
} from "../lib/reminderPrefs";
import { HORIZON_LABEL } from "../lib/deadlines";
import { useSchools } from "../lib/schoolStore";
import { useUserStorage } from "./UserStorageProvider";

type Entry = {
  title: string;
  phase: "notStarted" | "open";
  daysToStart?: number;
  daysToEnd: number;
  start: string | null;
  /** 沒有公告截止日時為 null */
  end: string | null;
  estimated: boolean;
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
  const tag = e.estimated ? "（預估）" : "";
  if (e.phase === "notStarted") {
    return `${countdown(e.daysToStart!, "開始報名")}${tag}，${e.end ? `截止 ${e.end}` : "截止日待公告"}`;
  }
  if (!e.end) return `今天開始報名${tag}，截止日待公告`;
  return `報名中・${countdown(e.daysToEnd, "截止")}${tag}（${e.end}）`;
}

async function fetchOverview(): Promise<{ data?: Overview; error?: string }> {
  try {
    const res = await fetch("/api/reminders");
    const json = await res.json().catch(() => ({}));
    return res.ok ? { data: json } : { error: json.error ?? "讀取提醒設定失敗" };
  } catch {
    return { error: "讀取提醒設定失敗" };
  }
}

// 學校清單旁邊的小字：讓人看得出這間有沒有報名日期可以提醒
function dateHint(s: School): string {
  const parts = [
    s.registrationStart ? `開始 ${s.registrationStart}` : null,
    s.registrationDeadline ? `截止 ${s.registrationDeadline}` : null,
  ].filter(Boolean);
  if (parts.length) return parts.join("　");
  return s.ref115?.registrationDeadline ? `去年 ${s.ref115.registrationDeadline}` : "尚無報名日期";
}

export default function ReminderSettings() {
  const { isLoggedIn } = useUserStorage();
  const { schools, loaded } = useSchools();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const aliveRef = useRef(true);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const disabledRaw = useSyncExternalStore(subscribeDisabled, getDisabledSnapshot, getDisabledServerSnapshot);
  const disabled = useMemo(() => parseDisabled(disabledRaw), [disabledRaw]);
  const listed = useMemo(() => schools.filter((s) => !s.hidden), [schools]);
  const checkedCount = listed.filter((s) => !disabled.has(s.id)).length;

  const apply = useCallback((r: { data?: Overview; error?: string }) => {
    if (!aliveRef.current) return;
    if (r.data) {
      setData(r.data);
      setError(null);
    } else setError(r.error ?? "讀取提醒設定失敗");
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    if (isLoggedIn) void fetchOverview().then(apply);
    return () => {
      aliveRef.current = false;
      clearTimeout(refreshTimer.current);
    };
  }, [isLoggedIn, apply]);

  // 勾選後同步元件會馬上把新的清單送到伺服器，稍等一下再重新讀取，上方的提醒預覽才會跟著變
  function refreshSoon() {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => void fetchOverview().then(apply), 1500);
  }

  function toggle(id: string, enabled: boolean) {
    setSchoolEnabled(id, enabled);
    refreshSoon();
  }

  function toggleAll(enabled: boolean) {
    setAllEnabled(
      listed.map((s) => s.id),
      enabled
    );
    refreshSoon();
  }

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
          text: json.sent > 0 ? `已傳送 ${json.sent} 項提醒到 Telegram` : `未來${HORIZON_LABEL}內沒有需要提醒的學校`,
        });
    } catch {
      setMsg({ ok: false, text: "傳送失敗，請稍後再試" });
    } finally {
      setBusy(false);
    }
  }

  // 只傳一句固定的測試訊息，用來確認 Telegram 連線；不依賴學校資料，也不受提醒同步狀態影響
  async function testNotify() {
    setTesting(true);
    setTestMsg(null);
    try {
      const res = await fetch("/api/notify/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ only: "telegram" }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) setTestMsg({ ok: true, text: "測試訊息已傳送，請到 Telegram 確認有沒有收到" });
      else setTestMsg({ ok: false, text: json.error ?? "測試失敗" });
    } catch {
      setTestMsg({ ok: false, text: "測試失敗，請稍後再試" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
      <div>
        <p className="text-sm font-semibold text-zinc-700">報名日期提醒（Telegram）</p>
        <p className="text-xs text-zinc-400 mt-0.5">
          報名時間在未來{HORIZON_LABEL}內會發生的學校（已經在報名中的一律列入），每天早上 9 點會傳一則彙整到 Telegram。
          已經過了的日期會依每年同一時間推算下一次，標示「預估」。狀態改成「已報名」或之後的學校不再列入。
          只有下方勾選的學校會提醒。
        </p>
      </div>

      {!isLoggedIn && (
        <p className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2 text-xs text-amber-700">
          請用 Google 帳號登入才能使用。訪客資料只存在本機瀏覽器，伺服器看不到，也不會發提醒。
        </p>
      )}

      {isLoggedIn && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void testNotify()}
            disabled={testing}
            className="rounded-lg px-4 py-2 text-sm border border-zinc-200 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {testing ? "測試中..." : "通知測試"}
          </button>
          {testMsg && <p className={`text-xs ${testMsg.ok ? "text-green-600" : "text-red-600"}`}>{testMsg.text}</p>}
        </div>
      )}

      {isLoggedIn && error && (
        <p className="rounded-lg bg-red-50 border border-red-100 px-3 py-2 text-xs text-red-600">{error}</p>
      )}

      {isLoggedIn && loaded && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-zinc-600">
              要提醒的學校
              <span className="ml-2 font-normal text-zinc-400">
                已勾選 {checkedCount} / {listed.length}
              </span>
            </p>
            <div className="flex items-center gap-3 text-xs">
              <button type="button" onClick={() => toggleAll(true)} className="text-blue-600 hover:underline">
                全選
              </button>
              <button type="button" onClick={() => toggleAll(false)} className="text-blue-600 hover:underline">
                全不選
              </button>
            </div>
          </div>
          {listed.length === 0 ? (
            <p className="text-xs text-zinc-400">學校設定裡還沒有學校。</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto rounded-lg border border-zinc-100 divide-y divide-zinc-100">
              {listed.map((s) => (
                <li key={s.id}>
                  <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-zinc-50">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                      checked={!disabled.has(s.id)}
                      onChange={(e) => toggle(s.id, e.target.checked)}
                    />
                    <span className="min-w-0 text-xs">
                      <span className="block font-medium text-zinc-700">
                        {s.school} {s.department}
                      </span>
                      <span className="block truncate text-zinc-400">{dateHint(s)}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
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
              ? `未來${HORIZON_LABEL}內有 ${data.total} 間學校會報名（最後同步：${new Date(data.updatedAt).toLocaleString("zh-TW")}）`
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
