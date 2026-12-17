import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: "Project creation is disabled for this role" },
      { status: 403 }
    );
  } catch (error: unknown) {
    console.error("Project creation error:", error);

    const message =
      error instanceof Error
        ? error.message
        : "Failed to create project";

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
