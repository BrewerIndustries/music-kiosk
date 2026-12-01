import { NextRequest, NextResponse } from "next/server";
import { codeOk } from "@/lib/guest";
import { searchNice } from "@/lib/niceList";

export const dynamic = "force-dynamic";

// GET /api/guest/nice?code=&q= — the naughty-or-nice lookup (/nice): names that
// match what the guest typed, plus similar-looking ones. Party code, like the
// request page; the same names already scroll by on the TV.
export function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!codeOk(p.get("code"))) return NextResponse.json({ ok: false }, { status: 403 });
  return NextResponse.json({ ok: true, matches: searchNice((p.get("q") ?? "").slice(0, 60)) });
}
