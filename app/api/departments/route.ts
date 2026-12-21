import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-server";
import { getAllowedDepartmentIds, getHrAccessContext } from "@/lib/hr-permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await getHrAccessContext();

    if (!ctx) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    if (!ctx.isFullHrOrCeo && !ctx.isPromotedHR) {
      return NextResponse.json(
        { error: "HR access required" },
        { status: 403 }
      );
    }

    const admin = await createAdminClient();
    let query = admin
      .from("departments")
      .select("id, name")
      .order("name", { ascending: true });

    if (!ctx.isFullHrOrCeo) {
      const allowedDeptIds = getAllowedDepartmentIds(
        ctx,
        "employees.directory",
        "view"
      );
      if (allowedDeptIds !== null) {
        query =
          allowedDeptIds.length > 0
            ? query.in("id", allowedDeptIds)
            : query.limit(0);
      }
    }

    const { data: departments, error } = await query;

    if (error) throw error;

    return NextResponse.json(
      { departments: departments ?? [] },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/departments failed:", error);

    return NextResponse.json(
      { error: "Unable to load departments." },
      { status: 500 }
    );
  }
}
