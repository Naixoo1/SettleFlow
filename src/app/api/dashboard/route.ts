import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { ensureDbReady, getDbDriverInfo } from "@/db";
import {
  agentRuns,
  approvalGates,
  bankTransactions,
  businessProfiles,
  clients,
  communications,
  invoices,
  projects,
} from "@/db/schema";
import { todayISODate } from "@/lib/brand";
import { classifyDbError, logServerError } from "@/lib/http";
import { getEmailIntegrationStatus } from "@/lib/integrations/email";
import { getPaymentIntegrationStatus } from "@/lib/integrations/payment";
import { computeInvoiceEffectiveStatus } from "@/lib/validation";

export async function GET() {
  try {
    const db = await ensureDbReady();
    const today = todayISODate();

    const [
      allProfiles,
      allClients,
      allProjects,
      allInvoices,
      allTransactions,
      allComms,
      allGates,
      recentRuns,
    ] = await Promise.all([
      db.select().from(businessProfiles),
      db.select().from(clients),
      db.select().from(projects),
      db.select().from(invoices).orderBy(desc(invoices.createdAt)),
      db.select().from(bankTransactions),
      db.select().from(communications),
      db.select().from(approvalGates).orderBy(desc(approvalGates.createdAt)),
      db.select().from(agentRuns).orderBy(desc(agentRuns.createdAt)).limit(5),
    ]);

    const clientMap = new Map(allClients.map((c) => [c.id, c]));
    const projectMap = new Map(allProjects.map((p) => [p.id, p]));

    let totalContractValue = 0;
    for (const p of allProjects) {
      totalContractValue += p.totalAmount;
    }

    let collectedAmount = 0;
    let outstandingAmount = 0;
    let overdueAmount = 0;
    let overdueCount = 0;

    const statusCounts: Record<string, number> = {
      PAID: 0,
      PARTIAL: 0,
      SENT: 0,
      OVERDUE: 0,
      CANCELLED: 0,
    };
    const statusAmounts: Record<string, number> = {
      PAID: 0,
      PARTIAL: 0,
      SENT: 0,
      OVERDUE: 0,
    };

    const enrichedInvoices = allInvoices.map((inv) => {
      const effectiveStatus = computeInvoiceEffectiveStatus(inv, today);
      const remaining = Math.max(0, inv.totalAmount - inv.paidAmount);
      if (effectiveStatus !== "CANCELLED") {
        collectedAmount += inv.paidAmount;
        outstandingAmount += remaining;
        if (effectiveStatus === "PAID") {
          statusAmounts.PAID += inv.paidAmount;
        } else if (effectiveStatus === "PARTIAL") {
          statusAmounts.PARTIAL += remaining;
        } else if (effectiveStatus === "OVERDUE") {
          statusAmounts.OVERDUE += remaining;
        } else {
          statusAmounts.SENT += remaining;
        }
      }
      if (effectiveStatus === "OVERDUE") {
        overdueCount += 1;
        overdueAmount += remaining;
      }
      statusCounts[effectiveStatus] = (statusCounts[effectiveStatus] || 0) + 1;

      return {
        ...inv,
        effectiveStatus,
        balanceDue: remaining,
        overpaidBy: Math.max(0, inv.paidAmount - inv.totalAmount),
        clientName: clientMap.get(inv.clientId)?.companyName || "",
        projectTitle: projectMap.get(inv.projectId)?.title || "",
      };
    });

    const invoiceMap = new Map(allInvoices.map((i) => [i.id, i]));
    const recentPayments = allTransactions
      .filter((t) => t.reconciliationStatus === "APPROVED")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6)
      .map((t) => ({
        id: t.id,
        transactionDate: t.transactionDate,
        senderName: t.senderName,
        amount: t.amount,
        discrepancyAmount: t.discrepancyAmount,
        matchedInvoiceNumber: t.matchedInvoiceId
          ? invoiceMap.get(t.matchedInvoiceId)?.invoiceNumber || "-"
          : "-",
        notes: t.notes,
      }));

    const pendingGates = allGates.filter((g) => g.status === "PENDING");
    const unmatchedTransactionsCount = allTransactions.filter(
      (t) => t.reconciliationStatus !== "APPROVED" && t.reconciliationStatus !== "IGNORED"
    ).length;

    const profile = allProfiles[0] || null;
    const { driver, ephemeral } = getDbDriverInfo();
    const paymentStatus = getPaymentIntegrationStatus();
    const emailStatus = getEmailIntegrationStatus();
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const supabaseConfigured = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    );

    return NextResponse.json({
      kpis: {
        totalContractValue,
        collectedAmount,
        outstandingAmount,
        overdueAmount,
        overdueCount,
        pendingApprovalsCount: pendingGates.length,
        clientCount: allClients.length,
        projectCount: allProjects.length,
        invoiceCount: allInvoices.length,
        unmatchedTransactionsCount,
        inboxCount: allComms.length,
      },
      statusCounts,
      statusAmounts,
      recentPayments,
      pendingGates: pendingGates.slice(0, 6),
      recentInvoices: enrichedInvoices.slice(0, 8),
      recentRuns,
      profile,
      integrations: {
        dbDriver: driver,
        dbEphemeral: ephemeral,
        supabaseConfigured,
        aiMode: hasGemini ? "GEMINI_LIVE" : "LOCAL_FALLBACK",
        aiLabel: hasGemini
          ? `Gemini (${process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite"})`
          : "Local Fallback Parser",
        paymentMode: paymentStatus.mode,
        paymentLabel: paymentStatus.label,
        emailMode: emailStatus.mode,
        emailLabel: emailStatus.label,
        profileConfigured: Boolean(profile),
      },
    });
  } catch (error) {
    logServerError("api/dashboard", error);
    return NextResponse.json(
      { error: classifyDbError(error) },
      { status: 500 }
    );
  }
}
