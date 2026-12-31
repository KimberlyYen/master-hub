"use client";

import { useEffect, useRef } from "react";
import { schools as defaultSchools, type School } from "../applications/data";
import { filterEnabled, loadDisabledIds, REMINDER_CHANGED_EVENT } from "../lib/reminderPrefs";
import { useUserStorage } from "./UserStorageProvider";

// 登入後定時把「學校的報名日期與申請狀態」同步到伺服器，讓排程每天發 Telegram 提醒。
// 資料原本只存在這個瀏覽器的 localStorage，伺服器看不到，所以要靠這裡送上去。
// 訪客不同步（資料只留在本機）。
// 在「追蹤設定」取消勾選的學校不會送上去，所以不會被提醒。

const SCHOOLS_KEY = "master-hub:schools";
const STATE_KEY = "master-hub:applications";
const INTERVAL_MS = 60_000;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function collect() {
  const schools = readJson<School[]>(SCHOOLS_KEY, defaultSchools);
  const state = readJson<Record<string, { status?: string }>>(STATE_KEY, {});
  const items = schools
    .filter((s) => !s.hidden)
    .map((s) => ({
      id: s.id,
      title: `${s.school} ${s.department}`,
      website: s.website,
      registrationStart: s.registrationStart,
      registrationDeadline: s.registrationDeadline,
      resultDate: s.resultDate,
      // 今年還沒公告日期時，提醒訊息會附上去年的日期
      reference: s.ref115?.registrationDeadline,
      status: state[s.id]?.status ?? "未開始",
    }));
  return filterEnabled(items, loadDisabledIds());
}

export default function ReminderSync() {
  const { isLoggedIn } = useUserStorage();
  const lastSent = useRef("");

  useEffect(() => {
    if (!isLoggedIn) return;
    let stopped = false;

    async function sync() {
      if (stopped) return;
      const body = JSON.stringify({ items: collect() });
      if (body === lastSent.current) return;
      try {
        const res = await fetch("/api/reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (res.ok) lastSent.current = body;
        // 伺服器沒設定儲存（503）或不允許（403）時重試也沒用，這個分頁就不再試
        else if (res.status === 503 || res.status === 403) stopped = true;
      } catch {
        // 網路問題，下一輪再試
      }
    }

    void sync();
    const timer = setInterval(() => void sync(), INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    // 在追蹤設定勾選或取消勾選後，不用等下一輪就立刻同步
    const onChanged = () => void sync();
    window.addEventListener(REMINDER_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(REMINDER_CHANGED_EVENT, onChanged);
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isLoggedIn]);

  return null;
}
