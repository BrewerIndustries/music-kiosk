import { NextRequest, NextResponse } from "next/server";
import { adminRoute } from "@/lib/auth";
import { commercialTiming, currentCommercial, editCommercials, inWindow, listCommercials } from "@/lib/commercials";

const payload = () => ({
  list: listCommercials().map((c) => ({ ...c, live: inWindow(c) })),
  ...commercialTiming(),
  showing: currentCommercial(),
});

// GET /api/commercials — the TV commercials, their timing, and what's on now.
export function GET(req: NextRequest) {
  return adminRoute(req, () => NextResponse.json(payload()));
}

// POST /api/commercials — one change (see editCommercials).
export function POST(req: NextRequest) {
  return adminRoute(req, async () => {
    const err = editCommercials((await req.json()) as Record<string, unknown>);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    return NextResponse.json(payload());
  });
}
