import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

const todayIndia = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const activeEmployee = (e: any) => {
  const status = String(e.status || "").toLowerCase().trim();
  if (["terminated", "inactive", "laid_off", "resigned"].includes(status)) return false;
  if (status === "on_notice") {
    const last = e.planned_last_working_date || e.exit_date;
    if (last && last < todayIndia()) return false;
  }
  return true;
};

const fullName = (e: any) =>
  `${e.first_name || ""} ${e.last_name || ""}`.trim() || "Unknown";

const initials = (e: any) =>
  `${e.first_name?.trim()?.[0] || ""}${e.last_name?.trim()?.[0] || ""}`.toUpperCase() || "NA";

const dateLabel = (value: any) => {
  if (!value) return "Not Set";
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? "Not Set"
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

const projectStatus = (value: any) => {
  switch (String(value || "").toLowerCase().trim()) {
    case "active":
    case "in_progress":
    case "in progress": return "In Progress";
    case "completed": return "Completed";
    case "on_hold":
    case "on hold": return "On Hold";
    case "cancelled":
    case "canceled": return "Cancelled";
    default: return "Planning";
  }
};

async function authorized(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token) return null;
  return verifyCognitoAccessToken(token);
}

export async function GET(request: NextRequest) {
  try {
    const identity = await authorized(request);
    if (!identity) return NextResponse.json({ success: false, message: "Unauthorized access." }, { status: 401 });

    const result = await withCognitoTransaction(
      request.cookies.get("hrms_access_token")!.value,
      async (client, actorId) => {
        const manager = await client.query(
          `SELECT id, is_manager FROM employees WHERE user_id = $1 LIMIT 1`,
          [actorId]
        );
        if (!manager.rows[0] || manager.rows[0].is_manager !== true) {
          return { status: 403, body: { success: false, message: "Project Manager access required." } };
        }

        const [managerResult, projectResult] = await Promise.all([
          client.query(
            `SELECT id, first_name, last_name, status, exit_date,
                    planned_last_working_date
             FROM employees WHERE is_reporting_manager = true`
          ),
          client.query(
            `SELECT id, name, description, start_date, end_date,
                    priority, status, created_at
             FROM projects ORDER BY created_at DESC`
          ),
        ]);

        const allEmployeeResult = await client.query(
          `SELECT e.id, e.employee_id, e.first_name, e.last_name, e.email,
                  e.designation, e.status, e.project_id,
                  p.name AS project_name,
                  concat_ws(' ', rm.first_name, rm.last_name) AS reporting_manager
           FROM employees e
           LEFT JOIN projects p ON p.id = e.project_id
           LEFT JOIN employees rm ON rm.id = e.reporting_manager_id
           WHERE e.project_id = ANY (SELECT id FROM projects)
             AND e.is_reporting_manager IS NOT TRUE
           ORDER BY e.first_name, e.last_name`
        );
        const employeeCards = allEmployeeResult.rows
          .filter(activeEmployee)
          .map((e: any) => ({
            id: e.id, employee_id: e.employee_id || '',
            first_name: e.first_name || '', last_name: e.last_name || '',
            email: e.email || '', designation: e.designation || '',
            status: e.status || '', project_name: e.project_name || '',
            reporting_manager: e.reporting_manager || '',
          }));

        const reportingManagers = managerResult.rows.filter(activeEmployee);
        const projects = projectResult.rows;

        if (!projects.length) {
          const managerCards = reportingManagers.map((m: any) => ({
            id: m.id, name: fullName(m), initials: initials(m),
            projects: 0, employees: 0, workload: null, color: "blue",
          }));
          return {
            status: 200,
            body: {
              success: true,
              statistics: {
                totalProjects: 0, activeProjects: 0,
                totalReportingManagers: reportingManagers.length,
                totalProjectEmployees: 0, unassignedProjects: 0,
              },
              projects: [], reportingManagers: managerCards, assignments: [], employees: employeeCards,
            },
          };
        }

        const ids = projects.map((p: any) => p.id);
        const [assignmentResult, employeeResult] = await Promise.all([
          client.query(
            `SELECT id, project_id, reporting_manager_employee_id, is_active
             FROM project_reporting_managers
             WHERE project_id = ANY($1::uuid[]) AND is_active = true`,
            [ids]
          ),
          client.query(
            `SELECT id, project_id, reporting_manager_id, first_name, last_name,
                    status, is_reporting_manager, exit_date, planned_last_working_date
             FROM employees WHERE project_id = ANY($1::uuid[])`,
            [ids]
          ),
        ]);

        const assignments = assignmentResult.rows;
        const employees = employeeResult.rows.filter(activeEmployee);
        const managerById = new Map(reportingManagers.map((m: any) => [m.id, m]));

        const projectCards = projects.map((p: any, index: number) => {
          const projectAssignments = assignments.filter((a: any) => a.project_id === p.id);
          const projectEmployees = employees.filter(
            (e: any) => e.project_id === p.id && e.is_reporting_manager !== true
          );
          const selectedManagers = projectAssignments
            .map((a: any) => managerById.get(a.reporting_manager_employee_id))
            .filter(Boolean) as any[];

          return {
            id: p.id,
            code: `PRJ-${String(projects.length - index).padStart(3, "0")}`,
            name: p.name || "Untitled Project",
            description: p.description || "",
            startDate: dateLabel(p.start_date),
            manager: selectedManagers.length ? selectedManagers.map(fullName).join(", ") : "Not Assigned",
            managerIds: selectedManagers.map((m: any) => m.id),
            employees: projectEmployees.length,
            progress: 0,
            priority: p.priority || "medium",
            status: projectStatus(p.status),
            dueDate: dateLabel(p.end_date),
          };
        });

        const managerCards = reportingManagers.map((m: any) => {
          const ownAssignments = assignments.filter(
            (a: any) => a.reporting_manager_employee_id === m.id
          );
          const projectIds = [...new Set(ownAssignments.map((a: any) => a.project_id))];
          const ownEmployees = employees.filter(
            (e: any) =>
              e.reporting_manager_id === m.id &&
              e.is_reporting_manager !== true &&
              typeof e.project_id === "string" &&
              projectIds.includes(e.project_id)
          );
          return {
            id: m.id, name: fullName(m), initials: initials(m),
            projects: projectIds.length, employees: ownEmployees.length,
            workload: null, color: "blue",
          };
        });

        const assignmentRows: any[] = [];
        for (const a of assignments) {
          const p = projects.find((item: any) => item.id === a.project_id);
          const m: any = managerById.get(a.reporting_manager_employee_id);
          if (p && m) assignmentRows.push({
            id: a.id, title: p.name || "Untitled Project",
            manager: fullName(m), date: dateLabel(p.start_date), type: "project",
          });
        }

        for (const p of projects) {
          const pa = assignments.filter((a: any) => a.project_id === p.id);
          const pe = employees.filter(
            (e: any) => e.project_id === p.id && e.is_reporting_manager !== true
          );
          if (!pa.length) assignmentRows.push({
            id: `${p.id}-manager`, title: p.name || "Untitled Project",
            manager: "Reporting Manager required", date: dateLabel(p.end_date), type: "manager",
          });
          if (!pe.length) assignmentRows.push({
            id: `${p.id}-employee`, title: p.name || "Untitled Project",
            manager: "Employee allocation pending", date: dateLabel(p.end_date), type: "employee",
          });
        }

        return {
          status: 200,
          body: {
            success: true,
            statistics: {
              totalProjects: projects.length,
              activeProjects: projectCards.filter(
                (p: any) => p.managerIds.length > 0 && p.status === "In Progress"
              ).length,
              totalReportingManagers: reportingManagers.length,
              totalProjectEmployees: employees.filter(
                (e: any) => e.is_reporting_manager !== true
              ).length,
              unassignedProjects: projects.filter(
                (p: any) => !assignments.some((a: any) => a.project_id === p.id)
              ).length,
            },
            projects: projectCards,
            reportingManagers: managerCards,
            assignments: assignmentRows,
            employees: employeeCards,
          },
        };
      }
    );
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Project Manager Dashboard GET:", error);
    return NextResponse.json({ success: false, message: "Unable to load project manager dashboard." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get("hrms_access_token")?.value;
    if (!token || !(await verifyCognitoAccessToken(token))) {
      return NextResponse.json({ success: false, message: "Unauthorized access." }, { status: 401 });
    }

    let body: any;
    try { body = await request.json(); }
    catch { return NextResponse.json({ success: false, message: "Invalid request body." }, { status: 400 }); }

    const projectId = typeof body?.project_id === "string" ? body.project_id.trim() : "";
    const rawManagerIds: unknown[] = Array.isArray(body?.reporting_manager_ids)
      ? body.reporting_manager_ids
      : [];
    const managerIds: string[] = [...new Set(
      rawManagerIds
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => value.trim())
    )];

    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(projectId)) return NextResponse.json({ success: false, message: "Please select a valid project." }, { status: 400 });
    if (!managerIds.length || managerIds.some((id: string) => !uuid.test(id))) {
      return NextResponse.json({ success: false, message: "Select at least one valid Reporting Manager." }, { status: 400 });
    }

    const result = await withCognitoTransaction(token, async (client, actorId) => {
      const actor = await client.query(
        `SELECT id FROM employees WHERE user_id = $1 AND is_manager = true LIMIT 1`,
        [actorId]
      );
      if (!actor.rows[0]) return { status: 403, body: { success: false, message: "Project Manager access required." } };

      const project = await client.query(`SELECT id FROM projects WHERE id = $1 FOR UPDATE`, [projectId]);
      if (!project.rows[0]) return { status: 404, body: { success: false, message: "Project not found." } };

      const managers = await client.query(
        `SELECT id FROM employees
         WHERE id = ANY($1::uuid[]) AND is_reporting_manager = true
           AND lower(coalesce(status, '')) NOT IN ('terminated','inactive','laid_off','resigned')
           AND NOT (
             lower(coalesce(status, '')) = 'on_notice'
             AND coalesce(planned_last_working_date, exit_date) < (now() AT TIME ZONE 'Asia/Kolkata')::date
           )`,
        [managerIds]
      );
      if (managers.rows.length !== managerIds.length) {
        return { status: 400, body: { success: false, message: "One or more selected Reporting Managers are invalid or inactive." } };
      }

      await client.query(
        `UPDATE project_reporting_managers SET is_active = false
         WHERE project_id = $1 AND is_active = true
           AND NOT (reporting_manager_employee_id = ANY($2::uuid[]))`,
        [projectId, managerIds]
      );

      for (const managerId of managerIds) {
        await client.query(
          `INSERT INTO project_reporting_managers
             (project_id, reporting_manager_employee_id, is_active)
           VALUES ($1, $2, true)
           ON CONFLICT (project_id, reporting_manager_employee_id)
           DO UPDATE SET is_active = true`,
          [projectId, managerId]
        );
      }

      return { status: 200, body: { success: true, message: "Reporting Manager assignments saved successfully." } };
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Project Manager Assignment POST:", error);
    return NextResponse.json({ success: false, message: "Unable to save project assignments." }, { status: 500 });
  }
}
