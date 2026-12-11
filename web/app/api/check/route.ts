import { NextRequest, NextResponse } from "next/server";
import { base, secretHeaders, whoFromReq } from "@/lib/server";
import { campusScope } from "@/lib/auth";

/** "Why is nothing calling?" report. A campus-limited counselor only receives their own campus. */
export async function GET(req: NextRequest) {
  if (!base()) return NextResponse.json({ error: "Backend not set up" }, { status: 503 });
  const who = whoFromReq(req);
  const only = campusScope(who.user, who.role);
  try {
    const r = await fetch(`${base()}/api/diagnose`, { headers: secretHeaders(), cache: "no-store" });
    if (!r.ok) return NextResponse.json({ error: `Backend answered ${r.status}` }, { status: 502 });
    const j = await r.json();
    if (only) j.campuses = (j.campuses ?? []).filter((c: { key: string }) => c.key === only);
    return NextResponse.json(j, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: "Backend not reachable: " + String(e).slice(0, 80) }, { status: 502 });
  }
}
