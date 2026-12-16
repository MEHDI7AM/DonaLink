import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { query } from "@/lib/db";
import { safeNext } from "@/lib/validate";

/** Marks a notification as read, then sends the user to where it points. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getSession();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.redirect(new URL("/notifications", req.url));
  const rows = await query<{ link: string | null }>(
    "UPDATE notifications SET read_at = coalesce(read_at, now()) WHERE id = $1 AND user_id = $2 RETURNING link",
    [id, user.id],
  );
  const target = safeNext(rows[0]?.link) ?? "/notifications";
  return NextResponse.redirect(new URL(target, req.url));
}
