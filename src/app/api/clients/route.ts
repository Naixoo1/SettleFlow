import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { clients, invoices, projects } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import { validateClientInput } from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

export const dynamic = "force-dynamic";

const clientSchema = z.object({
  companyName: z.string(),
  picName: z.string(),
  billingEmail: z.string(),
  phone: z.string().optional().default(""),
  address: z.string().optional().default(""),
  allowDuplicate: z.boolean().optional().default(false),
});

export async function GET(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const [allClients, allProjects, allInvoices] = await Promise.all([
      db
        .select()
        .from(clients)
        .where(eq(clients.workspaceId, ws.workspaceId))
        .orderBy(desc(clients.createdAt)),
      db.select().from(projects).where(eq(projects.workspaceId, ws.workspaceId)),
      db.select().from(invoices).where(eq(invoices.workspaceId, ws.workspaceId)),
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

    return finalizeWorkspaceResponse(
      NextResponse.json({ clients: enriched }),
      ws
    );
  } catch (error) {
    logServerError("api/clients:GET", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to list clients.") },
        { status: 500 }
      ),
      ws
    );
  }
}

export async function POST(req: NextRequest) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const db = await ensureDbReady();
    const json = await req.json();
    const parsed = clientSchema.safeParse(json);
    if (!parsed.success) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid client payload.", issues: parsed.error.issues },
          { status: 400 }
        ),
        ws
      );
    }

    const existing = await db
      .select()
      .from(clients)
      .where(eq(clients.workspaceId, ws.workspaceId));
    const check = validateClientInput(parsed.data, existing);
    if (!check.valid) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: check.errors[0].message, validation: check },
          { status: 422 }
        ),
        ws
      );
    }

    if (check.duplicateMatch && !parsed.data.allowDuplicate) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          {
            error: check.warnings[0]?.message || "Duplicate client detected.",
            duplicateMatch: check.duplicateMatch,
            validation: check,
          },
          { status: 409 }
        ),
        ws
      );
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const companyName = parsed.data.companyName.trim();
    const picName = parsed.data.picName.trim();
    const billingEmail = parsed.data.billingEmail.trim();
    const phone = parsed.data.phone.trim();
    const address = parsed.data.address.trim();

    await db.insert(clients).values({
      id,
      workspaceId: ws.workspaceId,
      companyName,
      picName,
      billingEmail,
      phone,
      address,
      createdAt: now,
    });

    return finalizeWorkspaceResponse(
      NextResponse.json(
        {
          id,
          ok: true,
          client: {
            id,
            companyName,
            picName,
            billingEmail,
            phone,
            address,
            createdAt: now,
            projectCount: 0,
            invoiceCount: 0,
          },
        },
        { status: 201 }
      ),
      ws
    );
  } catch (error) {
    logServerError("api/clients:POST", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to create client.") },
        { status: 500 }
      ),
      ws
    );
  }
}
