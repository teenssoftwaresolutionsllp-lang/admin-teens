import { NextRequest, NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { getS3SignedUrl } from "@/lib/s3";

type RouteContext = {
  params: Promise<{ employeeId: string }>;
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: RouteContext
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const { employeeId } = await params;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        employeeId
      )
    ) {
      return NextResponse.json(
        { error: "Invalid employee ID." },
        { status: 400 }
      );
    }

    const authorized = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const result = await client.query<{ allowed: boolean }>(
          `SELECT public.can_view_profile_photo($1) AS allowed`,
          [employeeId]
        );
        return result.rows[0]?.allowed === true;
      }
    );

    if (!authorized) {
      return NextResponse.json(
        { error: "You are not authorized to view this photo." },
        { status: 403 }
      );
    }

    const signedUrl = await getS3SignedUrl(
      `profile-photos/${employeeId}/profile`,
      300
    );

    return NextResponse.redirect(signedUrl, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[Profile Photo View] Error:", error);

    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Unauthorized:")) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    if (message.includes("profile identity could not be resolved")) {
      return NextResponse.json(
        { error: "Unable to verify permissions." },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { error: "Unable to retrieve profile photo." },
      { status: 500 }
    );
  }
}
