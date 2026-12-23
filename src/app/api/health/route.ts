import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { systemHeartbeat } from "@/db/schema";

export const dynamic = "force-dynamic";

const MAX_TICK_STALENESS_MS = 5 * 60 * 1000;

export async function GET() {
  try {
    const db = getDb();
    const [row] = await db
      .select()
      .from(systemHeartbeat)
      .where(eq(systemHeartbeat.id, "primary"))
      .limit(1);

    const now = Date.now();
    const lastTickMs = row?.lastTickAt ? new Date(row.lastTickAt).getTime() : 0;
    const ageSeconds = lastTickMs ? Math.round((now - lastTickMs) / 1000) : null;
    const tickHealthy = lastTickMs > 0 && now - lastTickMs <= MAX_TICK_STALENESS_MS;

    return NextResponse.json(
      {
        ok: tickHealthy,
        dbConnected: true,
        lastTickAt: row?.lastTickAt?.toISOString() ?? null,
        tickAgeSeconds: ageSeconds,
      },
      { status: tickHealthy ? 200 : 503 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        dbConnected: false,
        error: err instanceof Error ? err.message : "Database unreachable",
      },
      { status: 503 }
    );
  }
}
