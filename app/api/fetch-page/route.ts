import { NextRequest, NextResponse } from "next/server";
import { fetchPublicPage, PageFetchError } from "../../lib/pageText";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url) {
    return NextResponse.json({ error: "請輸入網址" }, { status: 400 });
  }

  try {
    return NextResponse.json(await fetchPublicPage(url));
  } catch (err) {
    if (err instanceof PageFetchError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    return NextResponse.json({ error: "讀取網頁失敗" }, { status: 500 });
  }
}
