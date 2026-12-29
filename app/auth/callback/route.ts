import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);

  return NextResponse.redirect(
    new URL("/login?error=legacy_recovery_link_expired", url.origin)
  );
}
