import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `
            SELECT role
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (profile?.role !== "hr") {
          return {
            status: 403,
            body: { error: "HR access required" },
          };
        }

        const departmentsResult = await client.query(
          `
            SELECT id, name
            FROM public.departments
            ORDER BY name ASC
          `
        );

        return {
          status: 200,
          body: {
            departments: departmentsResult.rows ?? [],
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("GET /api/departments failed:", error);

    return NextResponse.json(
      { error: "Unable to load departments." },
      { status: 500 }
    );
  }
}
