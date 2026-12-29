// 哪幾間學校要發 Telegram 提醒的勾選狀態（只存在這個瀏覽器）。
// 記的是「取消勾選」的學校：預設全部提醒，之後新增的學校也會自動提醒。
// 沒勾選的學校不會被同步到伺服器，伺服器端自然不會對它們發提醒。

export const REMINDER_DISABLED_KEY = "master-hub:reminder-disabled";
export const REMINDER_CHANGED_EVENT = "master-hub:reminders-changed";

const EMPTY = "[]";

export function parseDisabled(raw: string | null | undefined): Set<string> {
  try {
    const parsed: unknown = JSON.parse(raw ?? EMPTY);
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

export function loadDisabledIds(): Set<string> {
  return parseDisabled(localStorage.getItem(REMINDER_DISABLED_KEY));
}

function save(ids: Set<string>) {
  localStorage.setItem(REMINDER_DISABLED_KEY, JSON.stringify([...ids].sort()));
  // 同一個分頁寫 localStorage 不會觸發 storage 事件，另外通知同步元件與畫面
  window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
}

export function setSchoolEnabled(id: string, enabled: boolean) {
  const ids = loadDisabledIds();
  if (enabled) ids.delete(id);
  else ids.add(id);
  save(ids);
}

/** 全選／全不選：只動傳進來的這些學校，其他（例如已刪除學校的紀錄）維持原樣。 */
export function setAllEnabled(allIds: string[], enabled: boolean) {
  const ids = loadDisabledIds();
  for (const id of allIds) {
    if (enabled) ids.delete(id);
    else ids.add(id);
  }
  save(ids);
}

export function filterEnabled<T extends { id: string }>(items: T[], disabled: Set<string>): T[] {
  return items.filter((item) => !disabled.has(item.id));
}

// useSyncExternalStore 用：讓畫面隨勾選狀態更新（本分頁的變更與其他分頁的變更都會收到）
export function subscribeDisabled(onChange: () => void): () => void {
  window.addEventListener(REMINDER_CHANGED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(REMINDER_CHANGED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function getDisabledSnapshot(): string {
  return localStorage.getItem(REMINDER_DISABLED_KEY) ?? EMPTY;
}

export function getDisabledServerSnapshot(): string {
  return EMPTY;
}
