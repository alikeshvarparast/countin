export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { ensureTelegramWebhook } = await import("./lib/telegram");
  await ensureTelegramWebhook().catch(() => undefined);

  // Demo directory is local-only. Production never seeds documented demo logins.
  if (process.env.SEED_DEMO === "1" && process.env.NODE_ENV !== "production") {
    void import("./lib/seed-demo-directory")
      .then(({ seedDemoDirectory }) => seedDemoDirectory())
      .then((result) => {
        if (!result.skipped) console.log("[seed] demo directory ready");
      })
      .catch((err) => console.error("[seed] demo directory failed", err));
  }
}
