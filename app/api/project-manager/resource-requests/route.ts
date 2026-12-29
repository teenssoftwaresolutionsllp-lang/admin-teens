import { NextResponse } from "next/server";
import { createAdminClient, createClient } from "@/lib/supabase-server";
import jobTitlesData from "@/data/employee_job_titles.json";
import skillsData from "@/data/skills.json";

export const dynamic = "force-dynamic";

const IT_JOB_DEPARTMENTS = new Set([
  "Software Engineering",
  "Quality Assurance and Testing",
  "DevOps, Cloud and Infrastructure",
  "Data and Artificial Intelligence",
  "Cybersecurity",
  "UI, UX and Design",
]);

const IT_JOB_TITLES = new Set(
  jobTitlesData.departments
    .filter((department) => IT_JOB_DEPARTMENTS.has(department.name))
    .flatMap((department) => department.titles)
);

const TECHNOLOGIES = new Set(
  skillsData.categories.flatMap((category) => category.skills)
);

const EXPERIENCE_RANGES = {
  "0-1": { label: "0-1 years", minimumYears: 0 },
  "2-5": { label: "2-5 years", minimumYears: 2 },
  "6-8": { label: "6-8 years", minimumYears: 6 },
  "9-12": { label: "9-12 years", minimumYears: 9 },
  "13+": { label: "13+ years", minimumYears: 13 },
} as const;

const TIMEFRAMES: Record<string, { label: string; days: number }> = {
  immediately: { label: "Immediately", days: 0 },
  "1-day": { label: "Within 1 day", days: 1 },
  "3-days": { label: "Within 3 days", days: 3 },
  "7-days": { label: "Within 7 days", days: 7 },
  "10-days": { label: "Within 10 days", days: 10 },
  "15-days": { label: "Within 15 days", days: 15 },
};

function getIndiaDateAfter(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const date = new Date(`${today}T00:00:00.000Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, message: "Please sign in to submit a resource request." },
        { status: 401 }
      );
    }

    const admin = await createAdminClient();
    const { data: manager, error: managerError } = await admin
      .from("employees")
      .select("id, user_id, first_name, is_manager, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (managerError) throw managerError;

    if (
      !manager ||
      manager.is_manager !== true ||
      manager.status?.trim().toLowerCase() !== "active"
    ) {
      return NextResponse.json(
        { success: false, message: "Project Manager access required." },
        { status: 403 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: "Invalid resource request form data." },
        { status: 400 }
      );
    }

    if (!isRecord(body)) {
      return NextResponse.json(
        { success: false, message: "Invalid resource request form data." },
        { status: 400 }
      );
    }

    const projectType = body.projectType;
    const projectId =
      typeof body.projectId === "string" ? body.projectId.trim() : "";
    const requestedProjectName =
      typeof body.projectName === "string" ? body.projectName.trim() : "";
    const requiredRole =
      typeof body.requiredRole === "string" ? body.requiredRole.trim() : "";
    const technology =
      typeof body.technology === "string" ? body.technology.trim() : "";
    const experienceRange =
      typeof body.experienceRange === "string"
        ? body.experienceRange
        : "";
    const timeframe =
      typeof body.timeframe === "string" ? body.timeframe : "";
    const resourceCount = Number(body.resourceCount);
    const additionalRequirements =
      typeof body.additionalRequirements === "string"
        ? body.additionalRequirements.trim()
        : "";

    if (projectType !== "new" && projectType !== "existing") {
      return NextResponse.json(
        { success: false, message: "Select a new or existing project." },
        { status: 400 }
      );
    }

    if (projectType === "new" && requestedProjectName.length > 150) {
      return NextResponse.json(
        {
          success: false,
          message: "Project name cannot exceed 150 characters.",
        },
        { status: 400 }
      );
    }

    if (
      projectType === "existing" &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        projectId
      )
    ) {
      return NextResponse.json(
        { success: false, message: "Select a valid existing project." },
        { status: 400 }
      );
    }

    if (
      body.additionalRequirements !== undefined &&
      typeof body.additionalRequirements !== "string"
    ) {
      return NextResponse.json(
        { success: false, message: "Additional requirements must be text." },
        { status: 400 }
      );
    }

    if (
      (projectType === "new" && !requestedProjectName) ||
      (projectType === "existing" && !projectId)
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            projectType === "new"
              ? "Enter the new project name."
              : "Select an existing project.",
        },
        { status: 400 }
      );
    }

    if (!IT_JOB_TITLES.has(requiredRole)) {
      return NextResponse.json(
        { success: false, message: "Select a valid IT role." },
        { status: 400 }
      );
    }

    if (!TECHNOLOGIES.has(technology)) {
      return NextResponse.json(
        { success: false, message: "Select a valid technology." },
        { status: 400 }
      );
    }

    const selectedExperience =
      EXPERIENCE_RANGES[
        experienceRange as keyof typeof EXPERIENCE_RANGES
      ];
    const selectedTimeframe = TIMEFRAMES[timeframe];

    if (!selectedExperience) {
      return NextResponse.json(
        { success: false, message: "Select an experience range." },
        { status: 400 }
      );
    }

    if (!selectedTimeframe) {
      return NextResponse.json(
        { success: false, message: "Select a required timeframe." },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(resourceCount) ||
      resourceCount < 1 ||
      resourceCount > 50
    ) {
      return NextResponse.json(
        { success: false, message: "Resource count must be between 1 and 50." },
        { status: 400 }
      );
    }

    if (additionalRequirements.length > 2000) {
      return NextResponse.json(
        {
          success: false,
          message: "Additional requirements cannot exceed 2000 characters.",
        },
        { status: 400 }
      );
    }

    let resolvedProjectId: string | null = null;
    let projectName = requestedProjectName;

    if (projectType === "existing") {
      const { data: project, error: projectError } = await admin
        .from("projects")
        .select("id, name")
        .eq("id", projectId)
        .maybeSingle();

      if (projectError) throw projectError;

      if (!project) {
        return NextResponse.json(
          { success: false, message: "Selected project was not found." },
          { status: 404 }
        );
      }

      resolvedProjectId = project.id;
      projectName = project.name;
    }

    const requestNotes = [
      `Project type: ${projectType === "new" ? "New project" : "Existing project"}.`,
      `Requested experience range: ${selectedExperience.label}.`,
      `Requested timeframe: ${selectedTimeframe.label}.`,
      additionalRequirements,
    ]
      .filter(Boolean)
      .join("\n");

    const { data: resourceRequest, error: insertError } = await admin
      .from("resource_requests")
      .insert({
        project_id: resolvedProjectId,
        project_name: projectName,
        pm_id: manager.id,
        pm_user_id: user.id,
        required_role: requiredRole,
        required_skills: [technology],
        required_experience_years: selectedExperience.minimumYears,
        resource_count: resourceCount,
        expected_start_date: getIndiaDateAfter(selectedTimeframe.days),
        additional_requirements: requestNotes,
        status: "Submitted",
      })
      .select("id, project_name, required_role")
      .single();

    if (insertError) throw insertError;

    let notificationSent = false;
    let notificationWarning: string | undefined;

    try {
      const { data: benchManagers, error: benchManagersError } = await admin
        .from("employees")
        .select("user_id")
        .eq("is_bench_manager", true)
        .not("user_id", "is", null);

      if (benchManagersError) throw benchManagersError;

      const recipients = [
        ...new Set(
          (benchManagers ?? [])
            .map((benchManager) => benchManager.user_id)
            .filter((userId): userId is string => Boolean(userId))
        ),
      ];

      if (recipients.length === 0) {
        throw new Error("No linked Bench Manager accounts were found.");
      }

      const { error: notificationError } = await admin
        .from("notifications")
        .insert(
          recipients.map((recipientUserId) => ({
            recipient_user_id: recipientUserId,
            employee_id: manager.id,
            title: "New Resource Request",
            message: `${manager.first_name ?? "A Project Manager"} requested ${resourceCount} ${requiredRole} resource(s) for ${projectName}.`,
            type: "resource_request",
            is_read: false,
          }))
        );

      if (notificationError) throw notificationError;

      notificationSent = true;
    } catch (notificationError) {
      console.error(
        "Project Manager resource request notification failed:",
        notificationError
      );
      notificationWarning =
        "The request was saved, but Bench Managers could not be notified.";
    }

    return NextResponse.json(
      {
        success: true,
        message: "Resource request submitted successfully.",
        request: resourceRequest,
        notificationSent,
        ...(notificationWarning ? { notificationWarning } : {}),
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error("POST /api/project-manager/resource-requests error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to submit resource request.",
      },
      { status: 500 }
    );
  }
}
