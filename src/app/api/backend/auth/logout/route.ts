import { NextResponse, type NextRequest } from "next/server";
import { callBackend, clearTokenCookie, readToken, rejectCrossSite } from "@/lib/server/backend";

export const dynamic = "force-dynamic";

/**
 * POST /api/backend/auth/logout → backend POST /auth/logout (revokes the current token).
 * The cookie is cleared whatever the backend answers, so signing out always works locally.
 */
export async function POST(req: NextRequest) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;

  const token = readToken(req);
  if (token) await callBackend(req, "/auth/logout", { method: "POST", token });

  const res = new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  clearTokenCookie(res);
  return res;
}
