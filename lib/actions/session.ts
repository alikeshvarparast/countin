"use server";

import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { safeNextPath } from "@/lib/utils";

export async function logout() {
  await signOut({ redirect: false });
  redirect("/");
}

export async function logoutTo(formData: FormData) {
  const next = safeNextPath(formData.get("next"));
  await signOut({ redirect: false });
  redirect(next.startsWith("/join/") || next.startsWith("/communities/") ? next : "/");
}
