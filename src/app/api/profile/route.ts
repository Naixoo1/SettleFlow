import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { businessProfiles } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import { validateBusinessProfile } from "@/lib/validation";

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

export async function GET() {
  try {
    const db = await ensureDbReady();
    const [profile] = await db.select().from(businessProfiles);
    return NextResponse.json({ profile: profile || null });
  } catch (error) {
    logServerError("api/profile:GET", error);
    return NextResponse.json(
      { error: classifyDbError(error) },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const db = await ensureDbReady();
    const json = await req.json();
    const parsed = profileSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile payload.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const validation = validateBusinessProfile(parsed.data);
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.errors[0].message, validation },
        { status: 422 }
      );
    }

    const [existing] = await db.select().from(businessProfiles);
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
        .where(eq(businessProfiles.id, existing.id));
    } else {
      await db.insert(businessProfiles).values({
        id: crypto.randomUUID(),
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

    const [updated] = await db.select().from(businessProfiles);
    return NextResponse.json({ profile: updated });
  } catch (error) {
    logServerError("api/profile:PUT", error);
    return NextResponse.json(
      { error: classifyDbError(error) },
      { status: 500 }
    );
  }
}
