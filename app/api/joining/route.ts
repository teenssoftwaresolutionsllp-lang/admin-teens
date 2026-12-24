import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

type ExperienceLevel = "fresher" | "experienced";
type StatutoryApplicability = {
  pf_eligible: boolean;
  esi_eligible: boolean;
  pt_eligible: boolean;
  tds_eligible: boolean;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowedGenders = ["male", "female", "non_binary", "prefer_not_to_say"] as const;
const allowedEmploymentTypes = ["full_time", "contract", "intern"] as const;

function isObjectBody(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseExperience(body: Record<string, unknown>) {
  const level = typeof body.experience_level === "string"
    ? body.experience_level.trim().toLowerCase()
    : "";
  const years = Number(body.total_experience_years);
  const months = Number(body.total_experience_months);

  if (level !== "fresher" && level !== "experienced") {
    return { error: "Select a valid experience level: Fresher or Experienced." } as const;
  }
  if (
    !Number.isInteger(years) || years < 0 || years > 50 ||
    !Number.isInteger(months) || months < 0 || months > 11
  ) {
    return { error: "Enter valid experience. Years must be 0–50 and months 0–11." } as const;
  }
  if (level === "fresher" && (years !== 0 || months !== 0)) {
    return { error: "Fresher candidates must have 0 years and 0 months of experience." } as const;
  }
  if (level === "experienced" && years === 0 && months === 0) {
    return { error: "Experienced candidates must have at least 1 month of experience." } as const;
  }
  return {
    experience_level: level as ExperienceLevel,
    total_experience_years: years,
    total_experience_months: months,
  } as const;
}

function parseStatutoryApplicability(body: Record<string, unknown>):
  | { data: StatutoryApplicability }
  | { error: string } {
  const fields = [
    ["pf_eligible", "PF"],
    ["esi_eligible", "ESI"],
    ["pt_eligible", "Professional Tax"],
    ["tds_eligible", "TDS"],
  ] as const;

  for (const [key, label] of fields) {
    if (typeof body[key] !== "boolean") {
      return { error: `Please select whether ${label} is applicable or not applicable.` };
    }
  }
  return {
    data: {
      pf_eligible: body.pf_eligible as boolean,
      esi_eligible: body.esi_eligible as boolean,
      pt_eligible: body.pt_eligible as boolean,
      tds_eligible: body.tds_eligible as boolean,
    },
  };
}

async function getAuthorizedHr() {
  const accessToken = (await cookies()).get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    return { error: "Unauthorized", status: 401 as const };
  }

  return { accessToken };
}

async function callFunction<T>(
  accessToken: string,
  sql: string,
  values: unknown[] = []
): Promise<T> {
  return withCognitoTransaction(accessToken, async (client) => {
    const result = await client.query<{ result: T }>(sql, values);
    return result.rows[0].result;
  });
}

function functionError(result: { ok: boolean; status?: number; error?: string }) {
  return NextResponse.json(
    { error: result.error || "Request failed" },
    { status: result.status || 500 }
  );
}

async function readBody(request: Request) {
  try {
    const parsed: unknown = await request.json();
    if (!isObjectBody(parsed)) {
      return { error: "Invalid request body.", status: 400 as const };
    }
    return { body: parsed };
  } catch {
    return { error: "Invalid JSON request body.", status: 400 as const };
  }
}

export async function GET(request: Request) {
  try {
    const auth = await getAuthorizedHr();
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const excludeMoved =
      new URL(request.url).searchParams.get("excludeMoved") === "1";

    const result = await callFunction<{
      ok: boolean;
      status?: number;
      error?: string;
      candidates?: unknown[];
    }>(
      auth.accessToken,
      "SELECT public.get_joining_candidates($1) AS result",
      [excludeMoved]
    );

    if (!result.ok) return functionError(result);

    return NextResponse.json(
      { candidates: result.candidates ?? [] },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    console.error("GET /api/joining failed:", error);
    return NextResponse.json(
      { error: "Failed to load joining candidates" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthorizedHr();
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const parsed = await readBody(request);
    if ("error" in parsed) {
      return NextResponse.json({ error: parsed.error }, { status: parsed.status });
    }
    const body = parsed.body;

    const first_name = typeof body.first_name === "string" ? body.first_name.trim() : "";
    const last_name = typeof body.last_name === "string" ? body.last_name.trim() : "";
    const personal_email = typeof body.personal_email === "string"
      ? body.personal_email.trim().toLowerCase() : "";
    const mobile_number = typeof body.mobile_number === "string" ? body.mobile_number.trim() : "";
    const designation = typeof body.designation === "string" ? body.designation.trim() : "";
    const annual_ctc = body.annual_ctc;
    const gender = typeof body.gender === "string" ? body.gender.trim() : "";
    const department = typeof body.department === "string" ? body.department.trim() : "";
    const employment_type = typeof body.employment_type === "string"
      ? body.employment_type.trim() : "";
    const work_location = typeof body.work_location === "string"
      ? body.work_location.trim() : "";

    const experience = parseExperience(body);
    if ("error" in experience) {
      return NextResponse.json({ error: experience.error }, { status: 400 });
    }
    const statutory = parseStatutoryApplicability(body);
    if ("error" in statutory) {
      return NextResponse.json({ error: statutory.error }, { status: 400 });
    }

    if (
      !first_name || !last_name || !personal_email || !mobile_number ||
      !designation || annual_ctc === undefined || annual_ctc === null || annual_ctc === ""
    ) {
      return NextResponse.json({ error: "Please complete all required fields." }, { status: 400 });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personal_email)) {
      return NextResponse.json({ error: "Enter a valid personal email address." }, { status: 400 });
    }
    if (mobile_number.length < 7 || mobile_number.length > 20) {
      return NextResponse.json({ error: "Enter a valid mobile number." }, { status: 400 });
    }

    const ctcInLakhs = Number(annual_ctc);
    if (!Number.isFinite(ctcInLakhs) || ctcInLakhs < 0 || ctcInLakhs > 9999999) {
      return NextResponse.json({ error: "Annual CTC must be a valid non-negative amount." }, { status: 400 });
    }
    if (!allowedGenders.includes(gender as (typeof allowedGenders)[number])) {
      return NextResponse.json(
        { error: "Gender is required. Please select a valid gender." },
        { status: 400 }
      );
    }
    if (!department) {
      return NextResponse.json({ error: "Department is required." }, { status: 400 });
    }
    if (!allowedEmploymentTypes.includes(employment_type as (typeof allowedEmploymentTypes)[number])) {
      return NextResponse.json(
        { error: "Employment type is required. Please select a valid type." },
        { status: 400 }
      );
    }
    if (!work_location) {
      return NextResponse.json({ error: "Work location is required." }, { status: 400 });
    }

    const data = {
      first_name,
      last_name,
      personal_email,
      mobile_number,
      designation,
      annual_ctc: Math.round(ctcInLakhs * 100000),
      gender,
      department,
      employment_type,
      work_location,
      ...experience,
      ...statutory.data,
    };

    const result = await callFunction<{
      ok: boolean;
      status?: number;
      error?: string;
      candidate?: unknown;
    }>(
      auth.accessToken,
      "SELECT public.create_joining_candidate($1::jsonb) AS result",
      [JSON.stringify(data)]
    );

    if (!result.ok) return functionError(result);
    return NextResponse.json({ candidate: result.candidate }, { status: 201 });
  } catch (error) {
    console.error("POST /api/joining failed:", error);
    return NextResponse.json(
      { error: "Failed to create joining candidate" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await getAuthorizedHr();
    if ("error" in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const parsed = await readBody(request);
    if ("error" in parsed) {
      return NextResponse.json({ error: parsed.error }, { status: parsed.status });
    }
    const body = parsed.body;

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!uuidPattern.test(id)) {
      return NextResponse.json({ error: "Invalid candidate ID." }, { status: 400 });
    }

    const first_name = typeof body.first_name === "string" ? body.first_name.trim() : "";
    const last_name = typeof body.last_name === "string" ? body.last_name.trim() : "";
    const mobile_number = typeof body.mobile_number === "string" ? body.mobile_number.trim() : "";
    const gender = typeof body.gender === "string" ? body.gender.trim() : "";
    const designation = typeof body.designation === "string" ? body.designation.trim() : "";
    const department = typeof body.department === "string" ? body.department.trim() : "";
    const employment_type = typeof body.employment_type === "string"
      ? body.employment_type.trim() : "";
    const work_location = typeof body.work_location === "string" ? body.work_location.trim() : "";
    const annual_ctc = Number(body.annual_ctc);

    if (
      !first_name || !last_name || !mobile_number || !gender || !designation ||
      !department || !work_location || body.annual_ctc === null ||
      body.annual_ctc === undefined || body.annual_ctc === "" ||
      !Number.isFinite(annual_ctc) || annual_ctc < 0
    ) {
      return NextResponse.json(
        { error: "Please enter all required candidate and offer details." },
        { status: 400 }
      );
    }
    if (mobile_number.length < 7 || mobile_number.length > 20) {
      return NextResponse.json({ error: "Enter a valid mobile number." }, { status: 400 });
    }
    if (!allowedGenders.includes(gender as (typeof allowedGenders)[number])) {
      return NextResponse.json({ error: "Select a valid gender." }, { status: 400 });
    }
    if (!allowedEmploymentTypes.includes(employment_type as (typeof allowedEmploymentTypes)[number])) {
      return NextResponse.json({ error: "Select a valid employment type." }, { status: 400 });
    }

    const experienceInput: Record<string, unknown> = {};
    if (body.experience_level !== undefined) experienceInput.experience_level = body.experience_level;
    if (body.total_experience_years !== undefined) experienceInput.total_experience_years = body.total_experience_years;
    if (body.total_experience_months !== undefined) experienceInput.total_experience_months = body.total_experience_months;

    // Experience is validated in SQL after missing values are filled from the locked row.
    const statutory = parseStatutoryApplicability(body);
    if ("error" in statutory) {
      return NextResponse.json({ error: statutory.error }, { status: 400 });
    }

    const data = {
      first_name,
      last_name,
      mobile_number,
      gender,
      designation,
      department,
      employment_type,
      work_location,
      annual_ctc: Math.round(annual_ctc),
      ...experienceInput,
      ...statutory.data,
    };

    const result = await callFunction<{
      ok: boolean;
      status?: number;
      error?: string;
      message?: string;
      candidate?: unknown;
    }>(
      auth.accessToken,
      "SELECT public.update_joining_candidate_offer_details($1::uuid, $2::jsonb) AS result",
      [id, JSON.stringify(data)]
    );

    if (!result.ok) return functionError(result);
    return NextResponse.json({
      message: result.message || "Candidate offer details updated successfully.",
      candidate: result.candidate,
    });
  } catch (error) {
    console.error("PATCH /api/joining failed:", error);
    return NextResponse.json(
      { error: "Failed to update candidate offer details." },
      { status: 500 }
    );
  }
}
