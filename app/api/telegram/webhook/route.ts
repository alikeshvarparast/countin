import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { APP_NAME } from "@/lib/brand";
import { requireCronSecret, requireTelegramWebhookSecret } from "@/lib/cron-auth";
import { ensureTelegramWebhook, sendTelegramMessage } from "@/lib/telegram";
import { applyTelegramProfilePhoto } from "@/lib/telegram-avatar";

type TelegramUpdate = {
  message?: {
    text?: string;
    chat?: { id?: number };
    from?: { id?: number; username?: string };
  };
};

function parseStart(text: string) {
  const match = text.trim().match(/^\/start(?:@\S+)?(?:\s+(\S+))?$/i);
  if (!match) return null;
  return match[1] ?? "";
}

function findUserForStart(token: string) {
  const trimmed = token.trim();
  if (!trimmed) return undefined;
  return db.select().from(users).where(eq(users.telegramLinkToken, trimmed)).get();
}

export async function GET(request: NextRequest) {
  const denied = requireCronSecret(request);
  if (denied) return denied;
  const result = await ensureTelegramWebhook();
  return NextResponse.json({ ok: result.ok, error: result.error ?? null });
}

export async function POST(request: NextRequest) {
  const denied = requireTelegramWebhookSecret(request);
  if (denied) return denied;

  await ensureTelegramWebhook();

  const update = (await request.json()) as TelegramUpdate;
  const text = update.message?.text?.trim() ?? "";
  const chatId = update.message?.chat?.id;
  const username = update.message?.from?.username;
  const startToken = parseStart(text);
  if (!chatId || startToken == null) {
    return NextResponse.json({ ok: true });
  }

  const user = findUserForStart(startToken);
  if (!user) {
    await sendTelegramMessage(
      String(chatId),
      `We could not match this Telegram to a ${APP_NAME} account. Open Profile in the app, tap the bot start link, then Start here.`,
    );
    return NextResponse.json({ ok: true });
  }

  db.update(users)
    .set({
      telegramChatId: String(chatId),
      ...(username ? { telegramUsername: username.replace(/^@/, "") } : {}),
    })
    .where(eq(users.id, user.id))
    .run();

  // Default avatar from Telegram when the member has not uploaded one yet.
  try {
    await applyTelegramProfilePhoto(user.id, false);
  } catch {
    /* linking should still succeed if photo fetch fails */
  }

  await sendTelegramMessage(
    String(chatId),
    `Linked to ${APP_NAME} as ${user.name}. You'll get polls, invites, and session alerts here.`,
  );

  return NextResponse.json({ ok: true });
}
