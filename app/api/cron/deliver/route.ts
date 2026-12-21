import { NextRequest, NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/cron-auth";
import { retryPendingDeliveries } from "@/lib/notify";
import { sendDeadlineReminders } from "@/lib/reminders";
import { ensureTelegramWebhook } from "@/lib/telegram";

export async function GET(request: NextRequest) {
  const denied = requireCronSecret(request);
  if (denied) return denied;
  const webhook = await ensureTelegramWebhook();
  const retried = await retryPendingDeliveries();
  await sendDeadlineReminders();
  return NextResponse.json({ ok: true, retried, telegram: webhook.ok });
}

export async function POST(request: NextRequest) {
  return GET(request);
}
