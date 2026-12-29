import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, message: "Unauthorized access." }, { status: 401 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const query = await client.query(
        `SELECT p.id, p.email, p.full_name, p.role, p.avatar_url,
                p.created_at, p.updated_at,
                e.profile_photo_url, e.designation, e.is_manager
         FROM public.profiles p
         JOIN public.employees e ON e.user_id = p.id
         WHERE p.id = $1
         LIMIT 1`,
        [actorId]
      );

      const row = query.rows[0];
      if (!row || row.is_manager !== true) {
        return { status: 403, body: { success: false, message: "Project Manager access required." } };
      }

      return {
        status: 200,
        body: {
          success: true,
          profile: {
            id: row.id,
            email: row.email,
            full_name: row.full_name || row.email || "Project Manager",
            role: "employee",
            avatar_url: row.profile_photo_url || row.avatar_url || null,
            created_at: row.created_at ? new Date(row.created_at).toISOString() : "",
            updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : "",
          },
          designation: row.designation || null,
        },
      };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Project Manager Profile GET:", error);
    return NextResponse.json({ success: false, message: "Unable to load project manager profile." }, { status: 500 });
  }
}
