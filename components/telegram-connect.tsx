"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { regenerateTelegramLink, telegramLinkStatus, useTelegramProfilePhoto } from "@/lib/actions/community";
import { Button } from "@/components/ui";
import { APP_NAME } from "@/lib/brand";

export function TelegramConnect({
  linked,
  href,
  bot,
}: {
  linked: boolean;
  href: string | null;
  bot: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waitingForStart, setWaitingForStart] = useState(false);
  const [isLinked, setIsLinked] = useState(linked);

  useEffect(() => {
    setIsLinked(linked);
    if (linked) setWaitingForStart(false);
  }, [linked]);

  useEffect(() => {
    async function recheck() {
      try {
        const result = await telegramLinkStatus();
        setIsLinked(result.linked);
        if (result.linked) {
          setWaitingForStart(false);
          setStatus("Telegram bot delivery is verified.");
          router.refresh();
        }
      } catch {
        /* keep the last known pairing state */
      }
    }
    function onVisible() {
      if (document.visibilityState === "visible") void recheck();
    }
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  async function makeNewLink() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const result = await regenerateTelegramLink();
      router.refresh();
      if (result && "error" in result && result.error) {
        setError(result.error);
        return;
      }
      setStatus("New start link ready.");
      if (result && "href" in result && result.href) {
        setWaitingForStart(true);
        window.location.href = result.href;
      }
    } catch {
      setError("Could not create a start link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function pullPhoto() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const result = await useTelegramProfilePhoto();
      if (result?.error) {
        setError(result.error);
        return;
      }
      setStatus("Profile picture updated from Telegram.");
      router.refresh();
    } catch {
      setError("Could not fetch your Telegram photo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-3 text-sm text-ink/70">
      <p>
        Your Telegram username identifies the account. Alert delivery starts only after you open the verified {APP_NAME}{" "}
        bot and tap Start. In-app alerts stay available either way.
      </p>
      {isLinked ? (
        <p>
          Linked. DMs will arrive from the {APP_NAME} bot. You can also use your Telegram photo as your app avatar.
        </p>
      ) : waitingForStart ? (
        <p role="status">Waiting for Start. Return here after you tap Start in Telegram so we can verify delivery.</p>
      ) : (
        <p>Messages are not linked yet. Open the bot and tap Start so Telegram can deliver alerts.</p>
      )}
      {href ? (
        <a
          href={href}
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-4 text-sm font-medium text-on-primary"
          onClick={() => setWaitingForStart(true)}
        >
          Open @{bot || "bot"} and tap Start
        </a>
      ) : (
        <p>
          The bot username is missing on the server, so a start link cannot be built yet. You can still use the in-app
          inbox.
        </p>
      )}
      {status && <p className="text-primary">{status}</p>}
      {error && <p className="text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {isLinked && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void pullPhoto()}>
            {busy ? "Updating…" : "Use Telegram photo"}
          </Button>
        )}
        <Button type="button" variant="ghost" disabled={busy} onClick={() => void makeNewLink()}>
          {busy ? "Working…" : "New start link"}
        </Button>
      </div>
    </div>
  );
}
