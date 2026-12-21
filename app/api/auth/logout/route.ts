import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createAdminClient, createClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const cookieStore = await cookies();
    const sessionRecordId = cookieStore.get(
      "hrms_session_record_id"
    )?.value;

    let trackingWarning: string | undefined;

    if (user && sessionRecordId) {
      const admin = await createAdminClient();
      const { error: sessionUpdateError } = await admin
        .from("employee_sessions")
        .update({ logout_at: new Date().toISOString() })
        .eq("id", sessionRecordId)
        .eq("user_id", user.id)
        .is("logout_at", null);

      if (sessionUpdateError) {
        console.error(
          "Logout session history update failed:",
          sessionUpdateError
        );
        trackingWarning = "Your logout time could not be recorded.";
      }
    }

    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error("Logout error:", error.message);

      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      );
    }

    const response = NextResponse.json({
      success: true,
      message: "Logged out successfully",
      ...(trackingWarning ? { trackingWarning } : {}),
    });

    response.cookies.set("hrms_session_record_id", "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires: new Date(0),
    });

    return response;
  } catch (error) {
    console.error("Logout error:", error);

    return NextResponse.json(
      { error: "Unexpected error during logout" },
      { status: 500 }
    );
  }
}