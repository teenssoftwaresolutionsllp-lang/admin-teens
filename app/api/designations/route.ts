import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function authorized(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) {
    return { response: NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 }) };
  }

  return { token };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authorized(request);
    if (auth.response) return auth.response;

    const includeInactive = new URL(request.url).searchParams.get("includeInactive") === "true";
    const result = await withCognitoTransaction(auth.token!, async (client, actorId) => {
      const profile = await client.query(
        `SELECT role FROM public.profiles WHERE id = $1 LIMIT 1`,
        [actorId]
      );
      const role = String(profile.rows[0]?.role ?? "").toLowerCase();
      if (!["hr", "ceo"].includes(role)) {
        return { status: 403, body: { success: false, error: "Only HR and CEO can manage designations." } };
      }

      const rows = await client.query(
        `SELECT id, name, sort_order, is_active, created_at, updated_at
         FROM public.designations
         ${includeInactive ? "" : "WHERE is_active = TRUE"}
         ORDER BY sort_order ASC, name ASC`
      );
      return { status: 200, body: { success: true, designations: rows.rows } };
    });

    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Designation GET error:", error);
    return NextResponse.json({ success: false, error: "Failed to load designations." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authorized(request);
    if (auth.response) return auth.response;

    let body: Record<string, unknown>;
    try { body = await request.json(); }
    catch { return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 }); }

    const name = String(body.name ?? "").trim();
    const sortOrder = Number.isInteger(body.sort_order) ? Number(body.sort_order) : 0;
    if (!name) return NextResponse.json({ success: false, error: "Designation name is required." }, { status: 400 });

    const result = await withCognitoTransaction(auth.token!, async (client, actorId) => {
      const profile = await client.query(`SELECT role FROM public.profiles WHERE id = $1`, [actorId]);
      if (!["hr", "ceo"].includes(String(profile.rows[0]?.role ?? "").toLowerCase())) {
        return { status: 403, body: { success: false, error: "Only HR and CEO can manage designations." } };
      }

      try {
        const inserted = await client.query(
          `INSERT INTO public.designations (name, sort_order)
           VALUES ($1, $2)
           RETURNING id, name, sort_order, is_active, created_at, updated_at`,
          [name, sortOrder]
        );
        return { status: 201, body: { success: true, designation: inserted.rows[0] } };
      } catch (error: unknown) {
        if ((error as { code?: string })?.code === "23505") {
          return { status: 409, body: { success: false, error: "This designation already exists." } };
        }
        throw error;
      }
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Designation POST error:", error);
    return NextResponse.json({ success: false, error: "Failed to create designation." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await authorized(request);
    if (auth.response) return auth.response;

    let body: Record<string, unknown>;
    try { body = await request.json(); }
    catch { return NextResponse.json({ success: false, error: "Invalid request body." }, { status: 400 }); }

    const id = String(body.id ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ success: false, error: "Valid designation ID is required." }, { status: 400 });
    }

    const updates: Array<{ column: string; value: string | number | boolean }> = [];
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) return NextResponse.json({ success: false, error: "Designation name cannot be empty." }, { status: 400 });
      updates.push({ column: "name", value: name });
    }
    if (body.is_active !== undefined) {
      if (typeof body.is_active !== "boolean") return NextResponse.json({ success: false, error: "is_active must be a boolean." }, { status: 400 });
      updates.push({ column: "is_active", value: body.is_active });
    }
    if (body.sort_order !== undefined) {
      const sortOrder = Number(body.sort_order);
      if (!Number.isInteger(sortOrder)) return NextResponse.json({ success: false, error: "sort_order must be an integer." }, { status: 400 });
      updates.push({ column: "sort_order", value: sortOrder });
    }
    if (!updates.length) return NextResponse.json({ success: false, error: "No valid changes provided." }, { status: 400 });

    const result = await withCognitoTransaction(auth.token!, async (client, actorId) => {
      const profile = await client.query(`SELECT role FROM public.profiles WHERE id = $1`, [actorId]);
      if (!["hr", "ceo"].includes(String(profile.rows[0]?.role ?? "").toLowerCase())) {
        return { status: 403, body: { success: false, error: "Only HR and CEO can manage designations." } };
      }

      const values: unknown[] = [id];
      const assignments = updates.map((item, index) => {
        values.push(item.value);
        return `${item.column} = $${index + 2}`;
      });
      assignments.push("updated_at = now()");

      try {
        const updated = await client.query(
          `UPDATE public.designations SET ${assignments.join(", ")}
           WHERE id = $1
           RETURNING id, name, sort_order, is_active, created_at, updated_at`,
          values
        );
        if (!updated.rows[0]) return { status: 404, body: { success: false, error: "Designation not found." } };
        return { status: 200, body: { success: true, designation: updated.rows[0] } };
      } catch (error: unknown) {
        if ((error as { code?: string })?.code === "23505") {
          return { status: 409, body: { success: false, error: "This designation already exists." } };
        }
        throw error;
      }
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Designation PATCH error:", error);
    return NextResponse.json({ success: false, error: "Failed to update designation." }, { status: 500 });
  }
}
