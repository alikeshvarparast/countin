"use client";

import { useActionState } from "react";
import { confirmInviteJoin } from "@/lib/actions/join";
import { SubmitButton } from "@/components/submit-button";

export function JoinInviteForm({ token }: { token: string }) {
  const [state, action] = useActionState(
    async (_prev: { error?: string } | undefined, formData: FormData) => confirmInviteJoin(formData),
    undefined,
  );
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      {state?.error ? (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger" role="alert">
          {state.error}
        </p>
      ) : null}
      <SubmitButton className="w-full">Join club</SubmitButton>
    </form>
  );
}
