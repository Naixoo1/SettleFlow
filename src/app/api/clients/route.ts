import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { clients, invoices, projects } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import { validateClientInput } from "@/lib/validation";

const clientSchema = z.object({
  companyName: z.string(),
  picName: z.string(),
  billingEmail: z.string(),
  phone: z.string().optional().default(""),
  address: z.string().optional().default(""),
  allowDuplicate: z.boolean().optional().default(false),
});

export async function GET() {
  try {
    const db = await ensureDbReady();
    const [allClients, allProjects, allInvoices] = await Promise.all([
      db.select().from(clients).orderBy(desc(clients.createdAt)),
      db.select().from(projects),
      db.select().from(invoices),
    ]);

    const enriched = allClients.map((c) => {
      const clientProjects = allProjects.filter((p) => p.clientId === c.id);
      const clientInvoices = allInvoices.filter((i) => i.clientId === c.id);
      return {
        ...c,
        projectCount: clientProjects.length,
        invoiceCount: clientInvoices.length,
      };
    });

    return NextResponse.json({ clients: enriched });
  } catch (error) {
    logServerError("api/clients:GET", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to list clients.") },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = await ensureDbReady();
    const json = await req.json();
    const parsed = clientSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid client payload.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const existing = await db.select().from(clients);
    const check = validateClientInput(parsed.data, existing);
    if (!check.valid) {
      return NextResponse.json(
        { error: check.errors[0].message, validation: check },
        { status: 422 }
      );
    }

    if (check.duplicateMatch && !parsed.data.allowDuplicate) {
      return NextResponse.json(
        {
          error: check.warnings[0]?.message || "Duplicate client detected.",
          duplicateMatch: check.duplicateMatch,
          validation: check,
        },
        { status: 409 }
      );
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await db.insert(clients).values({
      id,
      companyName: parsed.data.companyName.trim(),
      picName: parsed.data.picName.trim(),
      billingEmail: parsed.data.billingEmail.trim(),
      phone: parsed.data.phone.trim(),
      address: parsed.data.address.trim(),
      createdAt: now,
    });

    return NextResponse.json({ id, ok: true }, { status: 201 });
  } catch (error) {
    logServerError("api/clients:POST", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to create client.") },
      { status: 500 }
    );
  }
}
