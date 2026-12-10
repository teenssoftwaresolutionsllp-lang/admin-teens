"use server";

import { createClient } from "@/lib/supabase-server";
import { redirect } from "next/navigation";

export async function managerLogout() {
  const supabase = await createClient();

  const { error } = await supabase.auth.signOut();

  if (error) {
    console.error("Manager logout error:", error.message);
    throw new Error("Unable to logout. Please try again.");
  }

  redirect("/login");
}