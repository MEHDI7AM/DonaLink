import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { exportUserData } from "@/lib/gdpr";

export const dynamic = "force-dynamic";

/** GDPR right of access / portability: everything we hold about the signed-in user, as JSON. */
export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const data = await exportUserData(user.id);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": 'attachment; filename="donalink-my-data.json"',
      "cache-control": "no-store",
    },
  });
}
