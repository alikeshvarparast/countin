"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/auth";
import { acceptInviteMembership } from "@/lib/join";

export async function confirmInviteJoin(formData: FormData) {
  const user = await requireUser();
  const token = String(formData.get("token") ?? "");
  const result = acceptInviteMembership(token, user.id);
  if ("error" in result) return { error: result.error };
  redirect(`/app/c/${result.slug}`);
}
