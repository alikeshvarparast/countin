import { NextRequest, NextResponse } from "next/server";
import { secretsEqual } from "@/lib/secure-compare";

export function requireCronSecret(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (!secret) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  const header = request.headers.get("authorization") ?? "";
  if (!secretsEqual(header, `Bearer ${secret}`)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  return null;
}

export function requireTelegramWebhookSecret(request: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  const header = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!secretsEqual(header, secret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  return null;
}
