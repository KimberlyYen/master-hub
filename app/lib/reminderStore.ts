import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { getSupabaseAdmin, isSupabaseConfigured } from "./supabaseClient";
import type { ReminderItem } from "./deadlines";

// 每個登入使用者一份「提醒快照」：瀏覽器同步上來的、報名日期還沒到的學校。
// Vercel 的檔案系統是唯讀暫存，存不住資料，所以線上一定要用 Supabase；本機開發才用檔案。

export type Snapshot = {
  userKey: string;
  items: ReminderItem[];
  updatedAt: string;
};

export interface ReminderStore {
  get(userKey: string): Promise<Snapshot | null>;
  put(snapshot: Snapshot): Promise<void>;
  list(): Promise<Snapshot[]>;
}

export class ReminderStorageError extends Error {}

const TABLE = "reminder_snapshots";

type Row = { user_key: string; items: ReminderItem[]; updated_at: string };

const fromRow = (r: Row): Snapshot => ({
  userKey: r.user_key,
  items: r.items ?? [],
  updatedAt: r.updated_at,
});

export function createSupabaseStore(): ReminderStore {
  const db = () => getSupabaseAdmin();
  return {
    async get(userKey) {
      const { data, error } = await db().from(TABLE).select("*").eq("user_key", userKey).maybeSingle();
      if (error) throw new ReminderStorageError(`Supabase 讀取失敗：${error.message}`);
      return data ? fromRow(data as Row) : null;
    },
    async put(s) {
      const { error } = await db()
        .from(TABLE)
        .upsert({ user_key: s.userKey, items: s.items, updated_at: s.updatedAt });
      if (error) throw new ReminderStorageError(`Supabase 寫入失敗：${error.message}`);
    },
    async list() {
      const { data, error } = await db().from(TABLE).select("*");
      if (error) throw new ReminderStorageError(`Supabase 讀取失敗：${error.message}`);
      return ((data ?? []) as Row[]).map(fromRow);
    },
  };
}

const FILE = path.join(process.cwd(), "data", "reminders.json");

export function createFileStore(file = FILE): ReminderStore {
  const read = async (): Promise<Record<string, Snapshot>> => {
    try {
      return JSON.parse(await readFile(file, "utf-8"));
    } catch {
      return {};
    }
  };
  return {
    async get(userKey) {
      return (await read())[userKey] ?? null;
    },
    async put(s) {
      const all = await read();
      all[s.userKey] = s;
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(all, null, 2));
    },
    async list() {
      return Object.values(await read());
    },
  };
}

export function getReminderStore(): ReminderStore {
  if (isSupabaseConfigured()) return createSupabaseStore();
  if (process.env.VERCEL) {
    throw new ReminderStorageError(
      "線上環境需要 Supabase 才能儲存提醒資料，請設定 SUPABASE_URL 與 SUPABASE_SERVICE_ROLE_KEY，並建立 reminder_snapshots 資料表（見 README）。"
    );
  }
  return createFileStore();
}
