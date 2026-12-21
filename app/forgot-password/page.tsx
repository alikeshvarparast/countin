import Link from "next/link";
import { AppHeader } from "@/components/header";
import { ForgotPasswordForm } from "@/components/auth-forms";
import { Card } from "@/components/ui";
import { safeNextPath } from "@/lib/utils";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const next = safeNextPath((await searchParams).next);
  const loginHref = next !== "/app" ? `/login?next=${encodeURIComponent(next)}` : "/login";

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
        <h1 className="font-display text-3xl text-cream sm:text-4xl">Forgot password</h1>
        <p className="mt-2 text-cream/60">
          Enter the email on your account. If the verified CountIn Telegram bot is linked, we will send a reset link
          there. A Telegram username on the account is not enough until you have tapped Start in that bot.
        </p>
        <Card className="mt-8">
          <ForgotPasswordForm next={next} />
        </Card>
        <p className="mt-4 text-sm text-cream/50">
          Remembered it?{" "}
          <Link href={loginHref} className="text-lime">
            Log in
          </Link>
        </p>
      </main>
    </div>
  );
}
