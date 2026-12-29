"use client";

import { useState } from "react";
import {
  parseBrochureText,
  parsedToFormPatch,
  type BrochureFormPatch,
  type ParsedBrochure,
} from "../lib/brochureParser";

type Props = {
  onApply: (patch: BrochureFormPatch) => void;
};

export default function BrochureUrlImport({ onApply }: Props) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"idle" | "reading" | "done" | "error">("idle");
  const [parsed, setParsed] = useState<ParsedBrochure | null>(null);
  const [finalUrl, setFinalUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleRead() {
    if (!url.trim()) return;
    setStatus("reading");
    setError(null);
    setParsed(null);

    try {
      const res = await fetch("/api/fetch-page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "讀取網頁失敗");
        setStatus("error");
        return;
      }

      const result = parseBrochureText(data.text);
      if (!result.fields.length) {
        setError("網頁中找不到可辨識的招生資料，請改貼簡章頁面網址或手動輸入。");
        setStatus("error");
        return;
      }
      setParsed(result);
      setFinalUrl(data.finalUrl);
      setStatus("done");
    } catch {
      setError("讀取網頁失敗，請確認網路連線後再試。");
      setStatus("error");
    }
  }

  function handleApply() {
    if (!parsed) return;
    onApply({ ...parsedToFormPatch(parsed), website: finalUrl });
  }

  return (
    <div className="rounded-lg border border-dashed border-blue-200 bg-blue-50/50 p-4 space-y-3">
      <div>
        <p className="text-sm font-semibold text-zinc-700">從網址讀取資料</p>
        <p className="text-xs text-zinc-500 mt-0.5">
          貼上系所或招生簡章網頁的網址，由伺服器讀取頁面文字並辨識欄位
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            // 這個元件在新增學校的 <form> 內，Enter 只觸發讀取、不送出外層表單
            if (e.key === "Enter") {
              e.preventDefault();
              void handleRead();
            }
          }}
          placeholder="https://..."
          aria-label="招簡網頁網址"
          className="flex-1 min-w-[14rem] rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={() => void handleRead()}
          disabled={status === "reading" || !url.trim()}
          className="rounded-lg border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          {status === "reading" ? "讀取中…" : "讀取網址"}
        </button>
      </div>

      {error && (
        <p className="text-xs text-red-600 rounded-lg bg-red-50 border border-red-100 px-3 py-2">
          {error}
        </p>
      )}

      {parsed && status === "done" && (
        <div className="space-y-3 rounded-lg border border-green-200 bg-white p-3">
          <p className="text-xs font-semibold text-green-700">
            讀取到 {parsed.fields.length} 項資料
          </p>
          <ul className="space-y-1.5 max-h-48 overflow-y-auto">
            {parsed.fields.map((f) => (
              <li key={f.key} className="text-xs text-zinc-600">
                <span className="font-medium text-zinc-700">{f.label}：</span>
                {f.value}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={handleApply}
            className="rounded-lg px-3 py-1.5 text-xs font-medium bg-green-600 text-white hover:bg-green-700 transition-colors"
          >
            套用至表單
          </button>
        </div>
      )}
    </div>
  );
}
