import { buildDigest, buildReminderItems, buildResultDigest, buildReminderMessage, sanitizeInputs } from "./deadlines";
import type { ReminderStore, Snapshot } from "./reminderStore";

/** 瀏覽器同步上來的學校資料 → 存成這位使用者的快照。 */
export async function syncSnapshot(
  store: ReminderStore,
  userKey: string,
  rawInputs: unknown,
  now: Date
): Promise<Snapshot> {
  const snapshot: Snapshot = {
    userKey,
    items: buildReminderItems(sanitizeInputs(rawInputs), now),
    updatedAt: now.toISOString(),
  };
  await store.put(snapshot);
  return snapshot;
}

export type RunResult = {
  userKey: string;
  count: number;
  message?: string;
  sent: boolean;
  error?: string;
};

/**
 * 檢查每位使用者的快照：未來半年內有報名、或等著放榜的學校，就發一則彙整訊息到 Telegram。
 * 每次執行都會重新彙整當下的狀況，沒有「已提醒」的記錄，所以每天都會收到。
 */
export async function runReminders(deps: {
  store: ReminderStore;
  send: (message: string) => Promise<void>;
  now: Date;
  userKey?: string;
  dryRun?: boolean;
}): Promise<RunResult[]> {
  const { store, send, now, userKey, dryRun } = deps;
  const snapshots = userKey
    ? [await store.get(userKey)].filter((s): s is Snapshot => s !== null)
    : await store.list();
  const results: RunResult[] = [];

  for (const snap of snapshots) {
    const entries = buildDigest(snap.items, now);
    const waiting = buildResultDigest(snap.items, now);
    if (!entries.length && !waiting.length) continue;

    // 多位使用者共用同一個聊天室時，標示這則是誰的
    const label = !userKey && snapshots.length > 1 ? snap.userKey : undefined;
    const message = buildReminderMessage(entries, label, waiting);

    if (dryRun) {
      results.push({ userKey: snap.userKey, count: entries.length + waiting.length, message, sent: false });
      continue;
    }
    try {
      await send(message);
      results.push({ userKey: snap.userKey, count: entries.length + waiting.length, message, sent: true });
    } catch (e) {
      results.push({
        userKey: snap.userKey,
        count: entries.length + waiting.length,
        message,
        sent: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return results;
}
