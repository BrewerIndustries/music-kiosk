import { NextRequest, NextResponse } from "next/server";
import { adminRoute } from "@/lib/auth";
import { deleteNice, listNice, updateNice } from "@/lib/niceList";

type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/nice-list/<id> { verdict?, name? }
export function PATCH(req: NextRequest, ctx: Ctx) {
  return adminRoute(req, async () => {
    const { id } = await ctx.params;
    const err = updateNice(id, (await req.json()) as { name?: unknown; verdict?: unknown });
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    return NextResponse.json({ list: listNice() });
  });
}

// DELETE /api/nice-list/<id>
export function DELETE(req: NextRequest, ctx: Ctx) {
  return adminRoute(req, async () => {
    deleteNice((await ctx.params).id);
    return NextResponse.json({ list: listNice() });
  });
}
