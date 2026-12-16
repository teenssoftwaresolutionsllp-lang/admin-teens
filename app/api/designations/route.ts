import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase-server";

async function verifyHRAccess() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Unauthorized", status: 401 };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  const role = String(profile?.role ?? "").toLowerCase();

  if (error || !["hr", "ceo"].includes(role)) {
    return { error: "Only HR and CEO can manage designations.", status: 403 };
  }

  return { user, role };
}

export async function GET(request: Request) {
  try {
    const auth = await verifyHRAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const includeInactive = searchParams.get("includeInactive") === "true";

    const admin = await createAdminClient();

    let query = admin
      .from("designations")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });

    if (!includeInactive) {
      query = query.eq("is_active", true);
    }

    const { data, error } = await query;

    if (error) throw error;

    return NextResponse.json({ success: true, designations: data ?? [] });
  } catch (error) {
    console.error("Designation GET error:", error);

    return NextResponse.json(
      { error: "Failed to load designations." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await verifyHRAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const body = await request.json();
    const name = String(body.name ?? "").trim();

    if (!name) {
      return NextResponse.json(
        { error: "Designation name is required." },
        { status: 400 }
      );
    }

    const admin = await createAdminClient();

    const { data, error } = await admin
      .from("designations")
      .insert({
        name,
        sort_order: Number.isInteger(body.sort_order)
          ? body.sort_order
          : 0,
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "This designation already exists." },
          { status: 409 }
        );
      }

      throw error;
    }

    return NextResponse.json(
      { success: true, designation: data },
      { status: 201 }
    );
  } catch (error) {
    console.error("Designation POST error:", error);

    return NextResponse.json(
      { error: "Failed to create designation." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await verifyHRAccess();

    if ("error" in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const body = await request.json();
    const id = String(body.id ?? "").trim();

    if (!id) {
      return NextResponse.json(
        { error: "Designation ID is required." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};

    if (body.name !== undefined) {
      const name = String(body.name).trim();

      if (!name) {
        return NextResponse.json(
          { error: "Designation name cannot be empty." },
          { status: 400 }
        );
      }

      updates.name = name;
    }

    if (body.is_active !== undefined) {
      if (typeof body.is_active !== "boolean") {
        return NextResponse.json(
          { error: "is_active must be a boolean." },
          { status: 400 }
        );
      }

      updates.is_active = body.is_active;
    }

    if (body.sort_order !== undefined) {
      const sortOrder = Number(body.sort_order);

      if (!Number.isInteger(sortOrder)) {
        return NextResponse.json(
          { error: "sort_order must be an integer." },
          { status: 400 }
        );
      }

      updates.sort_order = sortOrder;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: "No valid changes provided." },
        { status: 400 }
      );
    }

    const admin = await createAdminClient();

    const { data, error } = await admin
      .from("designations")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "This designation already exists." },
          { status: 409 }
        );
      }

      throw error;
    }

    return NextResponse.json({ success: true, designation: data });
  } catch (error) {
    console.error("Designation PATCH error:", error);

    return NextResponse.json(
      { error: "Failed to update designation." },
      { status: 500 }
    );
  }
}
