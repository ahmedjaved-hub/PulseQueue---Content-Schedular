import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getInsightsCsvRows } from "@/server/core/inbox-insights-queries";
import { formatInsightsCsv } from "@/server/core/insights";
import { assertCan } from "@/server/core/permissions";
import {
  getCurrentUser,
  getWorkspaceContextBySlug,
} from "@/server/core/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const workspaceSlug = request.nextUrl.searchParams.get("workspace") ?? "";
  let workspaceId = "00000000-0000-0000-0000-000000000000";

  if (isSupabaseConfigured()) {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const ctx = await getWorkspaceContextBySlug(workspaceSlug, user.id);
    if (!ctx) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }
    try {
      assertCan(ctx.role, "insights:export");
    } catch {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    workspaceId = ctx.workspace.id;
  }

  const rows = await getInsightsCsvRows(workspaceId);
  const csv = formatInsightsCsv(rows);
  const stamp = new Date().toISOString().slice(0, 10);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="insights-${workspaceSlug || "workspace"}-${stamp}.csv"`,
    },
  });
}
