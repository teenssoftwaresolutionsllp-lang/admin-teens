import { NextResponse } from "next/server";
import { requireJoiningCandidatePermission } from "@/lib/joining-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function authorizeHrOrCeo(candidateId: string) {
  const guard = await requireJoiningCandidatePermission(
    candidateId,
    "onboarding.candidates",
    "edit"
  );
  if (!guard.ok) {
    return {
      ok: false as const,
      error: guard.error,
      status: guard.status,
    };
  }
  return {
    ok: true as const,
    admin: guard.admin,
  };
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const auth = await authorizeHrOrCeo(id);

    if (!auth.ok) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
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
