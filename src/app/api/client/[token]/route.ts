import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { ensureDbReady } from "@/db";
import {
  bankTransactions,
  businessProfiles,
  clients,
  invoices,
  milestones,
  projectItems,
  projects,
} from "@/db/schema";
import { todayISODate } from "@/lib/brand";
import { classifyDbError, logServerError } from "@/lib/http";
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
    // Public portal route: resolve workspace strictly from the invoice token, never cookie.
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

    const [profileRows, clientRows, projectRows, milestoneRows, items, txRows] =
      await Promise.all([
        db
          .select({
            businessName: businessProfiles.businessName,
            email: businessProfiles.email,
            bankName: businessProfiles.bankName,
            bankAccountNumber: businessProfiles.bankAccountNumber,
            bankAccountHolder: businessProfiles.bankAccountHolder,
            address: businessProfiles.address,
          })
          .from(businessProfiles)
          .where(eq(businessProfiles.workspaceId, inv.workspaceId)),
        db
          .select({
            companyName: clients.companyName,
            picName: clients.picName,
            billingEmail: clients.billingEmail,
          })
          .from(clients)
          .where(
            and(
              eq(clients.id, inv.clientId),
              eq(clients.workspaceId, inv.workspaceId)
            )
          ),
        db
          .select({
            title: projects.title,
            description: projects.description,
            discountAmount: projects.discountAmount,
            taxRatePercent: projects.taxRatePercent,
          })
          .from(projects)
          .where(
            and(
              eq(projects.id, inv.projectId),
              eq(projects.workspaceId, inv.workspaceId)
            )
          ),
        inv.milestoneId
          ? db
              .select({
                name: milestones.name,
                percentage: milestones.percentage,
                dueDate: milestones.dueDate,
              })
              .from(milestones)
              .where(
                and(
                  eq(milestones.id, inv.milestoneId),
                  eq(milestones.workspaceId, inv.workspaceId)
                )
              )
          : Promise.resolve([]),
        db
          .select({
            id: projectItems.id,
            name: projectItems.name,
            quantity: projectItems.quantity,
            unit: projectItems.unit,
            unitPrice: projectItems.unitPrice,
            lineTotal: projectItems.lineTotal,
          })
          .from(projectItems)
          .where(
            and(
              eq(projectItems.projectId, inv.projectId),
              eq(projectItems.workspaceId, inv.workspaceId)
            )
          ),
        db
          .select({
            id: bankTransactions.id,
            externalRef: bankTransactions.externalRef,
            transactionDate: bankTransactions.transactionDate,
            senderName: bankTransactions.senderName,
            amount: bankTransactions.amount,
            source: bankTransactions.source,
            reconciliationStatus: bankTransactions.reconciliationStatus,
            discrepancyAmount: bankTransactions.discrepancyAmount,
            createdAt: bankTransactions.createdAt,
          })
          .from(bankTransactions)
          .where(
            and(
              eq(bankTransactions.matchedInvoiceId, inv.id),
              eq(bankTransactions.workspaceId, inv.workspaceId)
            )
          )
          .orderBy(desc(bankTransactions.createdAt)),
      ]);

    const effectiveStatus = computeInvoiceEffectiveStatus(inv, todayISODate());
    const balanceDue = Math.max(0, inv.totalAmount - inv.paidAmount);
    const externalPaymentUrl =
      (inv.paymentProvider === "MIDTRANS" || inv.paymentProvider === "XENDIT") &&
      inv.paymentLinkUrl
        ? inv.paymentLinkUrl
        : null;
    const allowSimulator = process.env.ALLOW_PAYMENT_SIMULATOR !== "false";

    return NextResponse.json(
      {
        invoice: {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          subtotalAmount: inv.subtotalAmount,
          taxAmount: inv.taxAmount,
          totalAmount: inv.totalAmount,
          paidAmount: inv.paidAmount,
          balanceDue,
          dueDate: inv.dueDate,
          effectiveStatus,
          clientConfirmationStatus: inv.clientConfirmationStatus,
          clientConfirmedAt: inv.clientConfirmedAt,
          clientNote: inv.clientNote,
          paymentProvider: inv.paymentProvider,
          externalPaymentUrl,
          allowSimulator,
          profile: profileRows[0] || null,
          client: clientRows[0] || null,
          project: projectRows[0] || null,
          milestone: milestoneRows[0] || null,
          items,
          recentSubmissions: txRows,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logServerError("api/client/[token]", error);
    return NextResponse.json(
      { error: classifyDbError(error, "Failed to load invoice portal.") },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
