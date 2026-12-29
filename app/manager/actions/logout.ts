"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export async function managerLogout() {
  const store = await cookies();

  for (const name of [
    "hrms_access_token",
    "hrms_refresh_token",
    "hrms_cognito_username",
  ]) {
    store.set(name, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }

  redirect("/login");
}
