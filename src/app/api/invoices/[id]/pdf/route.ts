import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import {
  businessProfiles,
  clients,
  invoices,
  milestones,
  projectItems,
  projects,
} from "@/db/schema";
import { todayISODate } from "@/lib/brand";
import { classifyDbError, logServerError } from "@/lib/http";
import { generateInvoicePdf } from "@/lib/pdf/invoice";
import { computeInvoiceEffectiveStatus } from "@/lib/validation";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
    if (!inv) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    const [profileRows, clientRows, projectRows, milestoneRows, items] =
      await Promise.all([
        db.select().from(businessProfiles),
        db.select().from(clients).where(eq(clients.id, inv.clientId)),
        db.select().from(projects).where(eq(projects.id, inv.projectId)),
        inv.milestoneId
          ? db.select().from(milestones).where(eq(milestones.id, inv.milestoneId))
          : Promise.resolve([]),
        db.select().from(projectItems).where(eq(projectItems.projectId, inv.projectId)),
      ]);

    const client = clientRows[0];
    const project = projectRows[0];
    if (!client || !project) {
      return NextResponse.json(
        { error: "Linked client or project is missing." },
        { status: 404 }
      );
    }

    const pdfBytes = await generateInvoicePdf({
      profile: profileRows[0] || null,
      client,
      project,
      milestone: milestoneRows[0] || null,
      items,
      invoice: {
        ...inv,
        status: computeInvoiceEffectiveStatus(inv, todayISODate()),
      },
    });

    const safeFileName = `${inv.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeFileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logServerError("api/invoices/[id]/pdf", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to generate invoice PDF.") },
      { status: 500 }
    );
  }
}
