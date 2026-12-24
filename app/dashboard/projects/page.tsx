import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import ProjectsManager from "@/components/admin/HolidayCalendars";
import type { EmergencyHoliday } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AdminProjectsPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    redirect("/login");
  }

  const data = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
        [actorId]
      );

      if (!profile.rows[0]) return null;

      const role = String(profile.rows[0].role || "").toLowerCase();

      const [projects, calendars, employees, departments, holidays] =
        await Promise.all([
          client.query(
            `SELECT p.*,
                    CASE WHEN hc.id IS NULL THEN NULL
                         ELSE to_jsonb(hc) || jsonb_build_object(
                           'holidays',
                           COALESCE((
                             SELECT jsonb_agg(jsonb_build_object(
                               'id', h.id,
                               'calendar_id', h.calendar_id,
                               'holiday_date', h.holiday_date,
                               'title', h.title,
                               'is_optional', h.is_optional,
                               'is_working_day', h.is_working_day
                             ) ORDER BY h.holiday_date)
                             FROM public.holidays h
                             WHERE h.calendar_id = hc.id
                               AND h.holiday_type = 'regular'
                               AND h.status = 'active'
                           ), '[]'::jsonb)
                         )
                    END AS calendar
             FROM public.projects p
             LEFT JOIN public.holiday_calendars hc ON hc.id = p.calendar_id
             ORDER BY p.name`
          ),
          client.query(
            `SELECT hc.*,
                    COALESCE(jsonb_agg(jsonb_build_object(
                      'id', h.id,
                      'calendar_id', h.calendar_id,
                      'holiday_date', h.holiday_date,
                      'title', h.title,
                      'is_optional', h.is_optional,
                      'is_working_day', h.is_working_day
                    ) ORDER BY h.holiday_date)
                    FILTER (WHERE h.id IS NOT NULL), '[]'::jsonb) AS holidays
             FROM public.holiday_calendars hc
             LEFT JOIN public.holidays h
               ON h.calendar_id = hc.id
              AND h.holiday_type = 'regular'
              AND h.status = 'active'
             GROUP BY hc.id
             ORDER BY hc.calendar_year DESC, hc.name`
          ),
          client.query(
            `SELECT e.* FROM public.employees e
             ORDER BY e.first_name, e.last_name`
          ),
          client.query(
            `SELECT id, name FROM public.departments ORDER BY name`
          ),
          client.query(
            `SELECT * FROM public.holidays
             WHERE holiday_type = 'emergency'
             ORDER BY holiday_date DESC`
          ),
        ]);

      return {
        role,
        projects: projects.rows,
        calendars: calendars.rows,
        employees: employees.rows,
        departments: departments.rows,
        emergencyHolidays: holidays.rows,
      };
    }
  );

  if (!data) redirect("/dashboard");

  return (
    <ProjectsManager
      initialProjects={data.projects}
      calendars={data.calendars}
      departments={data.departments}
      employees={data.employees}
      emergencyHolidays={data.emergencyHolidays as EmergencyHoliday[]}
      canManageEmergencyHolidays={["hr", "ceo"].includes(data.role)}
      role={data.role}
    />
  );
}
