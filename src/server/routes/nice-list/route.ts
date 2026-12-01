import { NextRequest, NextResponse } from "next/server";
import { adminRoute } from "@/lib/auth";
import { addNice, listNice, setAllNice } from "@/lib/niceList";

// GET /api/nice-list — everyone on Santa's list (signed-in kiosk accounts).
export function GET(req: NextRequest) {
  return adminRoute(req, () => NextResponse.json({ list: listNice() }));
}

// POST /api/nice-list { name, verdict } — add someone.
// POST /api/nice-list { all: "nice" | "naughty" | "random" } — mark everyone at once.
export function POST(req: NextRequest) {
  return adminRoute(req, async () => {
    const b = (await req.json()) as { name?: unknown; verdict?: unknown; all?: unknown };
    if (b.all === "nice" || b.all === "naughty" || b.all === "random") {
      setAllNice(b.all);
      return NextResponse.json({ list: listNice() });
    }
    const r = addNice(b.name, b.verdict);
    if (typeof r === "string") return NextResponse.json({ error: r }, { status: 400 });
    return NextResponse.json({ entry: r, list: listNice() }, { status: 201 });
  });
}
