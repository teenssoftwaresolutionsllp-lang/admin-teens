import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function authorizeHrOrCeo() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false as const,
      error: "Unauthorized.",
      status: 401,
    };
  }

  const admin = await createAdminClient();

  const { data: profile, error } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    return {
      ok: false as const,
      error: "Unable to verify access.",
      status: 500,
    };
  }

  const role = String(profile?.role || "").toLowerCase();

  if (!["hr", "ceo"].includes(role)) {
    return {
      ok: false as const,
      error: "HR or CEO access required.",
      status: 403,
    };
  }

  return {
    ok: true as const,
    admin,
  };
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authorizeHrOrCeo();

    if (!auth.ok) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const { id } = await context.params;

    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json(
        { success: false, error: "Invalid candidate ID." },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: "Invalid request body." },
        { status: 400 }
      );
    }

    const years = Number(body.total_experience_years);
    const months = Number(body.total_experience_months);

    if (
      body.total_experience_years === null ||
      body.total_experience_years === undefined ||
      body.total_experience_years === "" ||
      !Number.isInteger(years) ||
      years < 0 ||
      years > 50
    ) {
      return NextResponse.json(
        { success: false, error: "Enter valid experience years (0–50)." },
        { status: 400 }
      );
    }

    if (
      body.total_experience_months === null ||
      body.total_experience_months === undefined ||
      body.total_experience_months === "" ||
      !Number.isInteger(months) ||
      months < 0 ||
      months > 11
    ) {
      return NextResponse.json(
        { success: false, error: "Enter valid experience months (0–11)." },
        { status: 400 }
      );
    }

    const { data: candidate, error: fetchError } = await auth.admin
      .from("joining_candidates")
      .select("id, experience_level")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) throw fetchError;

    if (!candidate) {
      return NextResponse.json(
        { success: false, error: "Joining candidate not found." },
        { status: 404 }
      );
    }

    if (
      candidate.experience_level === "fresher" &&
      (years !== 0 || months !== 0)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "A fresher must have zero years and zero months of experience.",
        },
        { status: 400 }
      );
    }

    if (
      candidate.experience_level === "experienced" &&
      years === 0 &&
      months === 0
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "An experienced candidate must have experience greater than zero.",
        },
        { status: 400 }
      );
    }

    // Update ONLY HR-declared experience.
    const { data: updatedCandidate, error: updateError } =
      await auth.admin
        .from("joining_candidates")
        .update({
          total_experience_years: years,
          total_experience_months: months,
        })
        .eq("id", id)
        .select(
          "id, total_experience_years, total_experience_months"
        )
        .single();

    if (updateError) throw updateError;

    return NextResponse.json(
      {
        success: true,
        message: "HR-declared experience updated successfully.",
        candidate: updatedCandidate,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("[HR Experience Update] Failed:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to update HR-declared experience.",
      },
      { status: 500 }
    );
  }
}
