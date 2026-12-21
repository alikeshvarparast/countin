import { createHash } from "node:crypto";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { AppHeader } from "@/components/header";
import { ResetPasswordForm } from "@/components/auth-forms";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { now } from "@/lib/id";
import { safeNextPath } from "@/lib/utils";

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { token } = await params;
  const next = safeNextPath((await searchParams).next);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const user = db.select().from(users).where(eq(users.passwordResetToken, tokenHash)).get();
  const valid = Boolean(user?.passwordResetExpires && user.passwordResetExpires >= now());
  const restartHref = next !== "/app" ? `/forgot-password?next=${encodeURIComponent(next)}` : "/forgot-password";

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
        <h1 className="font-display text-3xl text-cream sm:text-4xl">New password</h1>
        <p className="mt-2 text-sm text-cream/60">
          This reset link was delivered by the verified CountIn Telegram bot. After you save a new password you will
          return to the page you started from.
        </p>
        <Card className="mt-8">
          {valid ? (
            <ResetPasswordForm token={token} next={next} />
          ) : (
            <div className="space-y-3">
              <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger" role="alert">
                This reset link is invalid or has expired.
              </p>
              <Link href={restartHref} className="inline-block text-sm text-primary">
                Request a new one
              </Link>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
