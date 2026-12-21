import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { auth } from "@/auth";
import { getCommunityByInviteToken } from "@/lib/access";
import { AppHeader } from "@/components/header";
import { LoginForm, RegisterForm } from "@/components/auth-forms";
import { Avatar } from "@/components/avatar";
import { JoinInviteForm } from "@/components/join-invite-form";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { memberships, users } from "@/lib/db/schema";
import { logoutTo } from "@/lib/actions/session";

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const community = getCommunityByInviteToken(token);
  if (!community) notFound();
  const session = await auth();
  const next = `/join/${token}`;

  if (session?.user?.id) {
    const membership = db
      .select()
      .from(memberships)
      .where(and(eq(memberships.communityId, community.id), eq(memberships.userId, session.user.id)))
      .get();
    if (membership?.status === "approved") redirect(`/app/c/${community.slug}`);
    const account = db.select().from(users).where(eq(users.id, session.user.id)).get();

    return (
      <div className="min-h-screen">
        <AppHeader />
        <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
          <div className="flex items-center gap-3">
            <Avatar src={community.imageUrl} name={community.name} size="lg" />
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-secondary">You&apos;re invited</p>
              <h1 className="font-display text-3xl">{community.name}</h1>
            </div>
          </div>
          {community.description ? <p className="mt-3 text-sm text-ink/70">{community.description}</p> : null}
          <Card className="mt-8 space-y-4">
            <p className="text-sm text-ink/70">
              Signed in as <span className="font-medium text-ink">{account?.name || session.user.name || "you"}</span>
              {account?.email ? ` · ${account.email}` : ""}. Opening this invite does not join the club.
            </p>
            <JoinInviteForm token={token} />
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <Link href="/app" className="text-primary">
                Decline
              </Link>
              <form action={logoutTo}>
                <input type="hidden" name="next" value={next} />
                <button type="submit" className="text-primary">
                  Switch account
                </button>
              </form>
            </div>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
        <div className="flex items-center gap-3">
          <Avatar src={community.imageUrl} name={community.name} size="lg" />
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-secondary">You&apos;re invited</p>
            <h1 className="font-display text-3xl">{community.name}</h1>
          </div>
        </div>
        <p className="mt-3 text-sm text-ink/60">
          Create an account or log in to review this club, then confirm Join club. Opening the link does not join you.
        </p>
        <Card className="mt-8">
          <h2 className="mb-4 font-display text-xl">Register</h2>
          <RegisterForm next={next} />
        </Card>
        <p className="mt-4 text-sm text-ink/50">
          Already registered?{" "}
          <Link href={`/login?next=${encodeURIComponent(next)}`} className="text-primary">
            Log in
          </Link>
        </p>
        <Card className="mt-6">
          <h2 className="mb-4 font-display text-xl">Log in</h2>
          <LoginForm next={next} />
        </Card>
      </main>
    </div>
  );
}
