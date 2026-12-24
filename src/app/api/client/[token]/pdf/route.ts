import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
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
import { NO_STORE_HEADERS } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const trimmedToken = token?.trim() || "";
    if (!trimmedToken) {
      return NextResponse.json(
        { error: "Invoice portal link not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const db = await ensureDbReady();
    // Public portal PDF route: resolve workspace strictly from the invoice token, never cookie.
    const [inv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.clientAccessToken, trimmedToken));

    if (!inv) {
      return NextResponse.json(
        { error: "Invoice portal link not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const [profileRows, clientRows, projectRows, milestoneRows, items] =
      await Promise.all([
        db
          .select()
          .from(businessProfiles)
          .where(eq(businessProfiles.workspaceId, inv.workspaceId)),
        db
          .select()
          .from(clients)
          .where(
            and(
              eq(clients.id, inv.clientId),
              eq(clients.workspaceId, inv.workspaceId)
            )
          ),
        db
          .select()
          .from(projects)
          .where(
            and(
              eq(projects.id, inv.projectId),
              eq(projects.workspaceId, inv.workspaceId)
            )
          ),
        inv.milestoneId
          ? db
              .select()
              .from(milestones)
              .where(
                and(
                  eq(milestones.id, inv.milestoneId),
                  eq(milestones.workspaceId, inv.workspaceId)
                )
              )
          : Promise.resolve([]),
        db
          .select()
          .from(projectItems)
          .where(
            and(
              eq(projectItems.projectId, inv.projectId),
              eq(projectItems.workspaceId, inv.workspaceId)
            )
          ),
      ]);

    const client = clientRows[0];
    const project = projectRows[0];
    if (!client || !project) {
      return NextResponse.json(
        { error: "Linked client or project is missing." },
        { status: 404, headers: NO_STORE_HEADERS }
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
        ...NO_STORE_HEADERS,
      },
    });
  } catch (error) {
    logServerError("api/client/[token]/pdf", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to generate invoice PDF.") },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
