import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  let projectMatches = false;

  try {
    projectMatches =
      new URL(supabaseUrl ?? "").hostname ===
      "ntwraihgltwrgwnevnri.supabase.co";
  } catch {
    projectMatches = false;
  }

  return NextResponse.json({
    supabaseUrlConfigured: Boolean(supabaseUrl),
    projectMatches,
    serviceRoleKeyConfigured: Boolean(serviceRoleKey),
  });
}
