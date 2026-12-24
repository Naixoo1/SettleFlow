import crypto from "crypto";
import type { AppDb } from "@/db";
import { communications } from "@/db/schema";

export type EmailProviderMode = "RESEND" | "IN_APP_SANDBOX";

export function getEmailIntegrationStatus(): {
  mode: EmailProviderMode;
  label: string;
} {
  if (process.env.RESEND_API_KEY?.trim()) {
    return { mode: "RESEND", label: "Resend API + In-App Inbox" };
  }
  return { mode: "IN_APP_SANDBOX", label: "In-App Client Inbox (Sandbox)" };
}

export async function dispatchCommunication(input: {
  db: AppDb;
  workspaceId: string;
  invoiceId?: string | null;
  clientId?: string | null;
  toEmail: string;
  subject: string;
  body: string;
  tier: "INVOICE_SEND" | "T_MINUS_3" | "T_PLUS_3" | "T_PLUS_7";
  paymentLinkUrl?: string;
  attachments?: Array<{ filename: string; contentBase64: string }>;
}): Promise<{
  id: string;
  deliveryChannel: EmailProviderMode;
  status: string;
  warning?: string;
}> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  let deliveryChannel: EmailProviderMode = "IN_APP_SANDBOX";
  let warning: string | undefined;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || "onboarding@resend.dev";
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [input.toEmail],
          subject: input.subject,
          text: input.body,
          ...(input.attachments && input.attachments.length > 0
            ? {
                attachments: input.attachments.map((att) => ({
                  filename: att.filename,
                  content: att.contentBase64,
                })),
              }
            : {}),
        }),
      });
      if (res.ok) {
        deliveryChannel = "RESEND";
      } else {
        warning = `Resend returned HTTP ${res.status}; stored in In-App Client Inbox.`;
      }
    } catch (error) {
      warning = `Resend delivery failed (${error instanceof Error ? error.message : "network error"}); stored in In-App Client Inbox.`;
    }
  }

  await input.db.insert(communications).values({
    id,
    workspaceId: input.workspaceId,
    invoiceId: input.invoiceId ?? null,
    clientId: input.clientId ?? null,
    toEmail: input.toEmail,
    subject: input.subject,
    body: input.body,
    tier: input.tier,
    deliveryChannel,
    status: "SENT",
    paymentLinkUrl: input.paymentLinkUrl || "",
    sentAt: now,
    createdAt: now,
  });

  return { id, deliveryChannel, status: "SENT", warning };
}
