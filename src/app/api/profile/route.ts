import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { businessProfiles } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import { validateBusinessProfile } from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

const profileSchema = z.object({
  businessName: z.string(),
  email: z.string(),
  bankName: z.string(),
  bankAccountNumber: z.string(),
  bankAccountHolder: z.string(),
  invoicePrefix: z.string(),
  nextInvoiceSeq: z.coerce.number().int(),
  taxEnabled: z.boolean(),
  taxRatePercent: z.coerce.number().int(),
  address: z.string().optional().default(""),
});

export async function GET(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const [profile] = await db
      .select()
      .from(businessProfiles)
      .where(eq(businessProfiles.workspaceId, ws.workspaceId));
    return finalizeWorkspaceResponse(
      NextResponse.json({ profile: profile || null }),
      ws
    );
  } catch (error) {
    logServerError("api/profile:GET", error);
    return finalizeWorkspaceResponse(
      NextResponse.json({ error: classifyDbError(error) }, { status: 500 }),
      ws
    );
  }
}

export async function PUT(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const json = await req.json();
    const parsed = profileSchema.safeParse(json);
    if (!parsed.success) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid profile payload.", issues: parsed.error.issues },
          { status: 400 }
        ),
        ws
      );
    }

    const validation = validateBusinessProfile(parsed.data);
    if (!validation.valid) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: validation.errors[0].message, validation },
          { status: 422 }
        ),
        ws
      );
    }

    const [existing] = await db
      .select()
      .from(businessProfiles)
      .where(eq(businessProfiles.workspaceId, ws.workspaceId));
    const now = new Date().toISOString();

    if (existing) {
      await db
        .update(businessProfiles)
        .set({
          businessName: parsed.data.businessName.trim(),
          email: parsed.data.email.trim(),
          bankName: parsed.data.bankName.trim(),
          bankAccountNumber: parsed.data.bankAccountNumber.trim(),
          bankAccountHolder: parsed.data.bankAccountHolder.trim(),
          invoicePrefix: parsed.data.invoicePrefix.trim(),
          nextInvoiceSeq: parsed.data.nextInvoiceSeq,
          taxEnabled: parsed.data.taxEnabled,
          taxRatePercent: parsed.data.taxRatePercent,
          address: parsed.data.address.trim(),
          updatedAt: now,
        })
        .where(
          and(
            eq(businessProfiles.id, existing.id),
            eq(businessProfiles.workspaceId, ws.workspaceId)
          )
        );
    } else {
      await db.insert(businessProfiles).values({
        id: crypto.randomUUID(),
        workspaceId: ws.workspaceId,
        businessName: parsed.data.businessName.trim(),
        email: parsed.data.email.trim(),
        bankName: parsed.data.bankName.trim(),
        bankAccountNumber: parsed.data.bankAccountNumber.trim(),
        bankAccountHolder: parsed.data.bankAccountHolder.trim(),
        invoicePrefix: parsed.data.invoicePrefix.trim(),
        nextInvoiceSeq: parsed.data.nextInvoiceSeq,
        taxEnabled: parsed.data.taxEnabled,
        taxRatePercent: parsed.data.taxRatePercent,
        address: parsed.data.address.trim(),
        updatedAt: now,
      });
    }

    const [updated] = await db
      .select()
      .from(businessProfiles)
      .where(eq(businessProfiles.workspaceId, ws.workspaceId));
    return finalizeWorkspaceResponse(
      NextResponse.json({ profile: updated }),
      ws
    );
  } catch (error) {
    logServerError("api/profile:PUT", error);
    return finalizeWorkspaceResponse(
      NextResponse.json({ error: classifyDbError(error) }, { status: 500 }),
      ws
    );
  }
}
