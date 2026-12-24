import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { GoogleGenAI, Type, type FunctionDeclaration } from "@google/genai";
import type { AppDb } from "@/db";
import {
  approvalGates,
  bankTransactions,
  businessProfiles,
  clients,
  communications,
  invoices,
  milestones,
  projects,
} from "@/db/schema";
import { formatIDR, todayISODate } from "../brand";
import {
  buildFollowupTemplate,
  buildTxFingerprint,
  classifyFollowupTier,
  computeInvoiceEffectiveStatus,
  detectFollowupLanguage,
  findRecentDuplicateFollowup,
  formatInvoiceNumber,
  parseBankCsv,
  reconcileTransactionsAgainstInvoices,
  validateClientInput,
  validateFollowupTarget,
  validateInvoiceCreation,
  validateProjectAndBudget,
  type FollowupLanguage,
  type FollowupTier,
  type ProjectBudgetDraft,
  type ValidationIssue,
} from "../validation";
import {
  extractStructuredProjectFromDocument,
  type SourceDocumentFile,
} from "./parser";

export const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "extract_contract_document",
    description:
      "Extracts client, project, line-item budget (RAB), financial totals, and milestone schedules from uploaded document or text.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        useAttachedSource: {
          type: Type.BOOLEAN,
          description: "Set true to parse the attached file or user prompt text.",
        },
      },
      required: ["useAttachedSource"],
    },
  },
  {
    name: "check_client_duplicate",
    description:
      "Checks the database for an existing client matching the extracted company name or billing email.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        companyName: { type: Type.STRING },
        billingEmail: { type: Type.STRING },
      },
      required: ["companyName"],
    },
  },
  {
    name: "validate_project_budget",
    description:
      "Validates extracted client details, RAB line-item math, contract total, milestone percentage sum (must equal 100%), and due dates.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        draftJson: {
          type: Type.STRING,
          description: "JSON string of ProjectBudgetDraft to validate.",
        },
      },
      required: ["draftJson"],
    },
  },
  {
    name: "propose_project_save",
    description:
      "Creates a Human-in-the-Loop approval gate to review, fix any validation anomalies, and save the project, client, items, and milestones.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        draftJson: {
          type: Type.STRING,
          description: "JSON string of ProjectBudgetDraft.",
        },
      },
      required: ["draftJson"],
    },
  },
  {
    name: "find_billable_milestones",
    description:
      "Finds pending project milestones that do not yet have an active invoice.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        projectId: {
          type: Type.STRING,
          description: "Optional project ID filter.",
        },
      },
    },
  },
  {
    name: "prepare_invoice_draft",
    description:
      "Prepares an invoice draft for a pending milestone and creates an approval gate before issuing and sending it.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        milestoneId: { type: Type.STRING },
      },
      required: ["milestoneId"],
    },
  },
  {
    name: "scan_overdue_and_upcoming_invoices",
    description:
      "Scans open invoices to identify those eligible for T-3, T+3, or T+7 follow-up reminders.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "draft_tiered_followup",
    description:
      "Drafts a tailored reminder message for an open/overdue invoice and creates an approval gate before sending.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        invoiceId: { type: Type.STRING },
        tier: {
          type: Type.STRING,
          description: "One of T_MINUS_3, T_PLUS_3, T_PLUS_7",
        },
        language: {
          type: Type.STRING,
          description: "Optional language code: EN (English) or ID (Bahasa Indonesia)",
        },
      },
      required: ["invoiceId"],
    },
  },
  {
    name: "reconcile_bank_transactions",
    description:
      "Matches unmatched bank transactions (or uploaded CSV text) against open invoices and creates a reconciliation approval gate.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        csvText: {
          type: Type.STRING,
          description: "Optional CSV text of bank transactions.",
        },
      },
    },
  },
];

export interface ToolExecutionContext {
  db: AppDb;
  workspaceId: string;
  runId: string;
  baseUrl: string;
  sourceFileName?: string | null;
  sourceMimeType?: string | null;
  sourceBuffer?: Buffer | null;
  sourceFiles?: SourceDocumentFile[];
  rawText?: string;
  prompt: string;
  lastExtractedDraft?: ProjectBudgetDraft;
  lastValidationIssues?: ValidationIssue[];
  createdGateIds: string[];
}

export async function toolExtractContractDocument(ctx: ToolExecutionContext) {
  const result = await extractStructuredProjectFromDocument({
    textContent: ctx.rawText,
    fileBuffer: ctx.sourceBuffer,
    mimeType: ctx.sourceMimeType,
    fileName: ctx.sourceFileName,
    files: ctx.sourceFiles,
    prompt: ctx.prompt,
  });
  ctx.lastExtractedDraft = result.draft;
  return result;
}

export async function toolCheckClientDuplicate(
  ctx: ToolExecutionContext,
  args: { companyName: string; billingEmail?: string; picName?: string }
) {
  const existing = await ctx.db
    .select()
    .from(clients)
    .where(eq(clients.workspaceId, ctx.workspaceId));
  const check = validateClientInput(
    {
      companyName: args.companyName,
      picName: args.picName || "PIC",
      billingEmail: args.billingEmail || "placeholder@example.test",
    },
    existing
  );
  return {
    duplicateFound: Boolean(check.duplicateMatch),
    duplicateMatch: check.duplicateMatch || null,
    existingClientsCount: existing.length,
  };
}

export async function toolValidateProjectBudget(
  ctx: ToolExecutionContext,
  draftInput?: ProjectBudgetDraft
) {
  const draft = draftInput
    ? {
        ...draftInput,
        sourceDocName: draftInput.sourceDocName ?? ctx.lastExtractedDraft?.sourceDocName ?? null,
        rawExtractedText:
          draftInput.rawExtractedText ?? ctx.lastExtractedDraft?.rawExtractedText ?? null,
        businessProfileCandidate:
          draftInput.businessProfileCandidate !== undefined
            ? draftInput.businessProfileCandidate
            : ctx.lastExtractedDraft?.businessProfileCandidate ?? null,
      }
    : ctx.lastExtractedDraft;
  if (!draft) {
    return {
      valid: false,
      errors: [
        {
          code: "NO_DRAFT",
          field: "draft",
          severity: "error" as const,
          message: "No extracted project draft is available to validate.",
        },
      ],
      warnings: [],
    };
  }
  const existing = await ctx.db
    .select()
    .from(clients)
    .where(eq(clients.workspaceId, ctx.workspaceId));
  const dupCheck = validateClientInput(draft.client, existing);
  draft.duplicateMatch = dupCheck.duplicateMatch || null;
  if (
    dupCheck.duplicateMatch &&
    !draft.existingClientId &&
    draft.createSeparateClient !== true
  ) {
    draft.existingClientId = dupCheck.duplicateMatch.id;
  }
  const result = validateProjectAndBudget(draft, todayISODate(), existing);
  ctx.lastExtractedDraft = draft;
  ctx.lastValidationIssues = [...result.errors, ...result.warnings];
  return result;
}

export async function toolProposeProjectSave(
  ctx: ToolExecutionContext,
  draftInput?: ProjectBudgetDraft
) {
  const draft = draftInput
    ? {
        ...draftInput,
        sourceDocName: draftInput.sourceDocName ?? ctx.lastExtractedDraft?.sourceDocName ?? null,
        rawExtractedText:
          draftInput.rawExtractedText ?? ctx.lastExtractedDraft?.rawExtractedText ?? null,
        businessProfileCandidate:
          draftInput.businessProfileCandidate !== undefined
            ? draftInput.businessProfileCandidate
            : ctx.lastExtractedDraft?.businessProfileCandidate ?? null,
      }
    : ctx.lastExtractedDraft;
  if (!draft) {
    throw new Error("Cannot propose project save without a project draft.");
  }
  // Only offer business profile auto-fill when Settings has no profile yet
  const [existingProfile] = await ctx.db
    .select()
    .from(businessProfiles)
    .where(eq(businessProfiles.workspaceId, ctx.workspaceId));
  if (existingProfile) {
    draft.businessProfileCandidate = null;
  }
  const validation = await toolValidateProjectBudget(ctx, draft);
  const issues = [...validation.errors, ...validation.warnings];
  const hasErrors = validation.errors.length > 0;
  const gateId = crypto.randomUUID();
  const now = new Date().toISOString();

  await ctx.db.insert(approvalGates).values({
    id: gateId,
    workspaceId: ctx.workspaceId,
    runId: ctx.runId,
    gateType: "SAVE_VALIDATED_PROJECT",
    title: hasErrors
      ? `Review & Fix Extracted Project (${validation.errors.length} validation error${validation.errors.length > 1 ? "s" : ""})`
      : `Approve Extracted Project: ${draft.projectTitle || "New Project"}`,
    description: hasErrors
      ? "The agent flagged data or arithmetic anomalies. Edit the fields below so validation passes before saving."
      : "Verify extracted client, RAB line items, and milestone schedule before saving to the database.",
    severity: hasErrors ? "CRITICAL" : validation.warnings.length > 0 ? "WARNING" : "INFO",
    payloadJson: draft as unknown as Record<string, unknown>,
    validationIssuesJson: issues as unknown as Array<Record<string, unknown>>,
    status: "PENDING",
    createdAt: now,
  });

  ctx.createdGateIds.push(gateId);
  return {
    gateId,
    gateType: "SAVE_VALIDATED_PROJECT",
    hasErrors,
    errorCount: validation.errors.length,
    warningCount: validation.warnings.length,
  };
}

export async function toolFindBillableMilestones(
  ctx: ToolExecutionContext,
  projectIdFilter?: string
) {
  const allMilestones = await ctx.db
    .select()
    .from(milestones)
    .where(eq(milestones.workspaceId, ctx.workspaceId));
  const allProjects = await ctx.db
    .select()
    .from(projects)
    .where(eq(projects.workspaceId, ctx.workspaceId));
  const allClients = await ctx.db
    .select()
    .from(clients)
    .where(eq(clients.workspaceId, ctx.workspaceId));
  const allInvoices = await ctx.db
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, ctx.workspaceId));

  const projectMap = new Map(allProjects.map((p) => [p.id, p]));
  const clientMap = new Map(allClients.map((c) => [c.id, c]));

  const billable = allMilestones
    .filter((m) => {
      if (projectIdFilter && m.projectId !== projectIdFilter) return false;
      if (m.status !== "PENDING") return false;
      const dupCheck = validateInvoiceCreation(m.id, allInvoices);
      return dupCheck.valid;
    })
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((m) => {
      const proj = projectMap.get(m.projectId);
      const client = proj ? clientMap.get(proj.clientId) : undefined;
      return {
        milestoneId: m.id,
        milestoneName: m.name,
        percentage: m.percentage,
        amount: m.amount,
        dueDate: m.dueDate,
        projectId: m.projectId,
        projectTitle: proj?.title || "",
        clientId: proj?.clientId || "",
        clientName: client?.companyName || "",
      };
    });

  return { billableMilestones: billable };
}

export async function toolPrepareInvoiceDraft(
  ctx: ToolExecutionContext,
  milestoneId: string
) {
  const [ms] = await ctx.db
    .select()
    .from(milestones)
    .where(
      and(
        eq(milestones.id, milestoneId),
        eq(milestones.workspaceId, ctx.workspaceId)
      )
    );
  if (!ms) {
    return { error: "Milestone not found." };
  }

  const allInvoices = await ctx.db
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, ctx.workspaceId));
  const dupCheck = validateInvoiceCreation(ms.id, allInvoices);
  if (!dupCheck.valid) {
    return { error: dupCheck.errors[0].message, issues: dupCheck.errors };
  }

  const [proj] = await ctx.db
    .select()
    .from(projects)
    .where(
      and(
        eq(projects.id, ms.projectId),
        eq(projects.workspaceId, ctx.workspaceId)
      )
    );
  if (!proj) return { error: "Project not found." };

  const [client] = await ctx.db
    .select()
    .from(clients)
    .where(
      and(
        eq(clients.id, proj.clientId),
        eq(clients.workspaceId, ctx.workspaceId)
      )
    );
  if (!client) return { error: "Client not found." };

  const [profile] = await ctx.db
    .select()
    .from(businessProfiles)
    .where(eq(businessProfiles.workspaceId, ctx.workspaceId));
  const prefix = profile?.invoicePrefix || "INV";
  const seq = profile?.nextInvoiceSeq || allInvoices.length + 1;
  const year = new Date().getFullYear();
  const proposedInvoiceNumber = formatInvoiceNumber(prefix, seq, year);

  const ratio = ms.percentage / 100;
  const subtotalAmount = Math.round(
    (proj.subtotalAmount - proj.discountAmount) * ratio
  );
  const taxAmount = Math.round(proj.taxAmount * ratio);
  const totalAmount = subtotalAmount + taxAmount;

  const payload = {
    projectId: proj.id,
    projectTitle: proj.title,
    milestoneId: ms.id,
    milestoneName: ms.name,
    milestonePercentage: ms.percentage,
    clientId: client.id,
    clientName: client.companyName,
    clientEmail: client.billingEmail,
    proposedInvoiceNumber,
    subtotalAmount,
    taxAmount,
    totalAmount,
    dueDate: ms.dueDate,
    notes: `${proj.title} - ${ms.name} (${ms.percentage}%)`,
  };

  const issues: ValidationIssue[] = [];
  if (!profile) {
    issues.push({
      code: "PROFILE_NOT_CONFIGURED",
      field: "businessProfile",
      severity: "warning",
      message:
        "Business profile is not configured yet. Configure your bank account and invoice prefix in Settings for full branding.",
    });
  }

  const gateId = crypto.randomUUID();
  const now = new Date().toISOString();

  await ctx.db.insert(approvalGates).values({
    id: gateId,
    workspaceId: ctx.workspaceId,
    runId: ctx.runId,
    gateType: "ISSUE_AND_SEND_INVOICE",
    title: `Approve & Issue Invoice ${proposedInvoiceNumber} (${formatIDR(totalAmount)})`,
    description: `Creates PDF invoice, generates payment link, and sends billing notice to ${client.companyName} (${client.billingEmail}).`,
    severity: issues.length > 0 ? "WARNING" : "INFO",
    payloadJson: payload,
    validationIssuesJson: issues as unknown as Array<Record<string, unknown>>,
    status: "PENDING",
    createdAt: now,
  });

  ctx.createdGateIds.push(gateId);
  return { gateId, proposedInvoiceNumber, totalAmount };
}

export async function toolScanOverdueAndUpcomingInvoices(ctx: ToolExecutionContext) {
  const allInvoices = await ctx.db
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, ctx.workspaceId));
  const allClients = await ctx.db
    .select()
    .from(clients)
    .where(eq(clients.workspaceId, ctx.workspaceId));
  const clientMap = new Map(allClients.map((c) => [c.id, c]));
  const today = todayISODate();

  const actionable = allInvoices
    .map((inv) => {
      const effectiveStatus = computeInvoiceEffectiveStatus(inv, today);
      const balanceDue = Math.max(0, inv.totalAmount - inv.paidAmount);
      const clientConfirmationStatus = inv.clientConfirmationStatus || "UNCONFIRMED";
      const isOpen =
        ["SENT", "PARTIAL", "OVERDUE"].includes(effectiveStatus) && balanceDue > 0;
      const isUnconfirmedOpen = isOpen && clientConfirmationStatus === "UNCONFIRMED";

      const { tier, daysDelta } = classifyFollowupTier(
        { ...inv, status: effectiveStatus },
        today
      );
      const resolvedTier = tier || (isUnconfirmedOpen ? ("T_MINUS_3" as const) : null);
      if (!resolvedTier) return null;

      const reason =
        !tier && isUnconfirmedOpen
          ? "AWAITING_CLIENT_CONFIRMATION"
          : resolvedTier === "T_MINUS_3"
            ? "DUE_SOON"
            : "OVERDUE";

      const client = clientMap.get(inv.clientId);
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        clientName: client?.companyName || "",
        clientEmail: client?.billingEmail || "",
        dueDate: inv.dueDate,
        totalAmount: inv.totalAmount,
        paidAmount: inv.paidAmount,
        balanceDue,
        effectiveStatus,
        tier: resolvedTier,
        daysDelta,
        reason,
        clientConfirmationStatus,
        clientPortalPath: inv.clientAccessToken
          ? `/client/${inv.clientAccessToken}`
          : null,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return { actionableInvoices: actionable, count: actionable.length };
}

async function generateFollowupCopy(params: {
  tier: FollowupTier;
  language: FollowupLanguage;
  invoiceNumber: string;
  clientName: string;
  picName: string;
  balanceDue: number;
  dueDate: string;
  paymentLinkUrl: string;
  pdfUrl: string;
  businessName: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountHolder?: string;
  clientPortalUrl?: string;
  needsClientConfirmation?: boolean;
}): Promise<{ subject: string; body: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    try {
      const langLabel = params.language === "ID" ? "Bahasa Indonesia" : "English";
      const bankInfo =
        params.bankName && params.bankAccountNumber
          ? `${params.bankName} - ${params.bankAccountNumber}${
              params.bankAccountHolder ? ` (${params.bankAccountHolder})` : ""
            }`
          : "(not configured)";
      const confirmationInstruction = params.needsClientConfirmation
        ? `\nThe client has NOT confirmed receipt of this invoice yet. Politely ask them to confirm the invoice on the client portal link: ${params.clientPortalUrl || params.paymentLinkUrl || "(unavailable)"}.`
        : "";
      const ai = new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
        contents: `Draft a concise, professional Indonesian-SME billing email in ${langLabel} (no em dashes) for tier ${params.tier}.
Client: ${params.clientName} (PIC: ${params.picName})
Sender: ${params.businessName}
Invoice: ${params.invoiceNumber}
Balance Due: ${formatIDR(params.balanceDue)}
Due Date: ${params.dueDate}
Invoice PDF: ${params.pdfUrl || "(unavailable)"}
Payment Link: ${params.paymentLinkUrl || "(unavailable)"}
Bank Transfer: ${bankInfo}${confirmationInstruction}
Include the Invoice PDF URL, Payment Link, and Bank Transfer details (if configured) verbatim in the body.
Return JSON: { "subject": "...", "body": "..." }`,
        config: { responseMimeType: "application/json" },
      });
      const parsed = JSON.parse(res.text || "{}") as { subject?: string; body?: string };
      if (parsed.subject && parsed.body) {
        return {
          subject: parsed.subject.replace(/\u2014/g, "-"),
          body: parsed.body.replace(/\u2014/g, "-"),
        };
      }
    } catch {
      // Fall back to deterministic template below
    }
  }

  const template = buildFollowupTemplate(params);
  if (params.needsClientConfirmation) {
    const portalRef = params.clientPortalUrl || params.paymentLinkUrl;
    const note =
      params.language === "ID"
        ? portalRef
          ? `\n\nMohon sekaligus lakukan konfirmasi invoice melalui portal klien berikut: ${portalRef}`
          : "\n\nMohon konfirmasi penerimaan invoice ini kepada tim kami."
        : portalRef
          ? `\n\nPlease also confirm this invoice on the client portal link: ${portalRef}`
          : "\n\nPlease also confirm receipt of this invoice with our team.";
    return {
      subject: template.subject,
      body: `${template.body}${note}`,
    };
  }
  return template;
}

export async function toolDraftTieredFollowup(
  ctx: ToolExecutionContext,
  invoiceId: string,
  tierOverride?: FollowupTier,
  languageOverride?: FollowupLanguage
) {
  const [inv] = await ctx.db
    .select()
    .from(invoices)
    .where(
      and(eq(invoices.id, invoiceId), eq(invoices.workspaceId, ctx.workspaceId))
    );
  if (!inv) return { error: "Invoice not found." };

  const targetCheck = validateFollowupTarget(inv);
  if (!targetCheck.valid) {
    return { error: targetCheck.errors[0].message };
  }

  const [client] = await ctx.db
    .select()
    .from(clients)
    .where(
      and(
        eq(clients.id, inv.clientId),
        eq(clients.workspaceId, ctx.workspaceId)
      )
    );
  if (!client) return { error: "Client not found." };

  const [profile] = await ctx.db
    .select()
    .from(businessProfiles)
    .where(eq(businessProfiles.workspaceId, ctx.workspaceId));
  const existingComms = await ctx.db
    .select()
    .from(communications)
    .where(
      and(
        eq(communications.invoiceId, inv.id),
        eq(communications.workspaceId, ctx.workspaceId)
      )
    );

  const effectiveStatus = computeInvoiceEffectiveStatus(inv, todayISODate());
  const detected = classifyFollowupTier({ ...inv, status: effectiveStatus }, todayISODate());
  const tier: FollowupTier = tierOverride || detected.tier || "T_PLUS_3";
  const language: FollowupLanguage =
    languageOverride === "ID" || languageOverride === "EN"
      ? languageOverride
      : detectFollowupLanguage(ctx.prompt);
  const balanceDue = Math.max(0, inv.totalAmount - inv.paidAmount);
  const cleanBase = ctx.baseUrl.replace(/\/+$/, "");
  const pdfUrl = `${cleanBase}/api/invoices/${inv.id}/pdf`;
  const clientPortalUrl = inv.clientAccessToken
    ? `${cleanBase}/client/${inv.clientAccessToken}`
    : "";
  const effectivePaymentLinkUrl =
    inv.clientAccessToken && inv.paymentProvider === "SIMULATOR"
      ? clientPortalUrl
      : inv.paymentLinkUrl;
  const clientConfirmationStatus = inv.clientConfirmationStatus || "UNCONFIRMED";
  const needsClientConfirmation = clientConfirmationStatus === "UNCONFIRMED";
  const businessName = profile?.businessName || "Billing Team";
  const bankName = profile?.bankName || "";
  const bankAccountNumber = profile?.bankAccountNumber || "";
  const bankAccountHolder = profile?.bankAccountHolder || "";

  const recentSentByTier: Partial<Record<FollowupTier, string>> = {};
  for (const t of ["T_MINUS_3", "T_PLUS_3", "T_PLUS_7"] as FollowupTier[]) {
    const match = findRecentDuplicateFollowup(existingComms, inv.id, t);
    if (match) recentSentByTier[t] = match.sentAt;
  }

  const validationIssues: ValidationIssue[] = [];
  if (recentSentByTier[tier]) {
    validationIssues.push({
      code: "DUPLICATE_FOLLOWUP_24H",
      field: "tier",
      severity: "warning",
      message: `A ${tier.replace(/_/g, " ")} reminder for ${inv.invoiceNumber} was already sent within 24 hours (${recentSentByTier[tier]!.slice(0, 16).replace("T", " ")} UTC).`,
    });
  }

  const copy = await generateFollowupCopy({
    tier,
    language,
    invoiceNumber: inv.invoiceNumber,
    clientName: client.companyName,
    picName: client.picName,
    balanceDue,
    dueDate: inv.dueDate,
    paymentLinkUrl: effectivePaymentLinkUrl,
    pdfUrl,
    businessName,
    bankName,
    bankAccountNumber,
    bankAccountHolder,
    clientPortalUrl,
    needsClientConfirmation,
  });

  const gateId = crypto.randomUUID();
  const now = new Date().toISOString();

  await ctx.db.insert(approvalGates).values({
    id: gateId,
    workspaceId: ctx.workspaceId,
    runId: ctx.runId,
    gateType: "SEND_FOLLOWUP",
    title: `Approve ${tier.replace(/_/g, " ")} Follow-Up: ${inv.invoiceNumber}`,
    description: `Review and approve reminder email to ${client.companyName} (${client.billingEmail}) for balance ${formatIDR(balanceDue)}.${needsClientConfirmation ? " Also requests invoice confirmation on the client portal link." : ""}`,
    severity:
      tier === "T_PLUS_7"
        ? "CRITICAL"
        : tier === "T_PLUS_3" || recentSentByTier[tier]
          ? "WARNING"
          : "INFO",
    payloadJson: {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      clientId: client.id,
      clientName: client.companyName,
      picName: client.picName,
      toEmail: client.billingEmail,
      tier,
      language,
      balanceDue,
      dueDate: inv.dueDate,
      paymentLinkUrl: effectivePaymentLinkUrl,
      clientPortalUrl,
      clientConfirmationStatus,
      pdfUrl,
      businessName,
      bankName,
      bankAccountNumber,
      bankAccountHolder,
      recentSentByTier,
      subject: copy.subject,
      body: copy.body,
    },
    validationIssuesJson: validationIssues as unknown as Array<Record<string, unknown>>,
    status: "PENDING",
    createdAt: now,
  });

  ctx.createdGateIds.push(gateId);
  return {
    gateId,
    invoiceNumber: inv.invoiceNumber,
    tier,
    language,
    balanceDue,
    duplicateWarning: Boolean(recentSentByTier[tier]),
  };
}

export async function toolReconcileBankTransactions(
  ctx: ToolExecutionContext,
  csvText?: string
) {
  let txDrafts: Array<{
    id?: string;
    externalRef?: string;
    transactionDate: string;
    senderName: string;
    description: string;
    amount: number;
  }> = [];

  let skippedDuplicates = 0;
  let csvWarnings: string[] = [];

  if (csvText && csvText.trim().length > 0) {
    const parsed = parseBankCsv(csvText);
    csvWarnings = parsed.errors;
    if (parsed.rows.length === 0) {
      return { error: parsed.errors[0] || "No valid transaction rows found in CSV." };
    }
    const existingRows = await ctx.db
      .select()
      .from(bankTransactions)
      .where(eq(bankTransactions.workspaceId, ctx.workspaceId));
    const seen = new Set(existingRows.map((r) => buildTxFingerprint(r)));
    const now = new Date().toISOString();

    for (const row of parsed.rows) {
      const fp = buildTxFingerprint(row);
      if (seen.has(fp)) {
        skippedDuplicates += 1;
        continue;
      }
      seen.add(fp);
      const id = crypto.randomUUID();
      await ctx.db.insert(bankTransactions).values({
        id,
        workspaceId: ctx.workspaceId,
        externalRef: row.externalRef || "",
        transactionDate: row.transactionDate,
        senderName: row.senderName,
        description: row.description,
        amount: row.amount,
        source: "CSV_UPLOAD",
        reconciliationStatus: "UNMATCHED",
        discrepancyAmount: 0,
        notes: "",
        createdAt: now,
      });
      txDrafts.push({ ...row, id });
    }
    if (txDrafts.length === 0 && skippedDuplicates > 0) {
      return {
        matches: [],
        skippedDuplicates,
        warnings: csvWarnings,
        message: `All ${skippedDuplicates} row(s) were skipped as duplicates already in the ledger.`,
      };
    }
  } else {
    const existing = await ctx.db
      .select()
      .from(bankTransactions)
      .where(eq(bankTransactions.workspaceId, ctx.workspaceId));
    txDrafts = existing
      .filter((t) => !["APPROVED", "IGNORED"].includes(t.reconciliationStatus))
      .map((t) => ({
        id: t.id,
        externalRef: t.externalRef,
        transactionDate: t.transactionDate,
        senderName: t.senderName,
        description: t.description,
        amount: t.amount,
      }));
  }

  if (txDrafts.length === 0) {
    return {
      matches: [],
      skippedDuplicates,
      warnings: csvWarnings,
      message: "No pending bank transactions to reconcile.",
    };
  }

  const allInvoices = await ctx.db
    .select()
    .from(invoices)
    .where(eq(invoices.workspaceId, ctx.workspaceId));
  const allClients = await ctx.db
    .select()
    .from(clients)
    .where(eq(clients.workspaceId, ctx.workspaceId));
  const clientMap = new Map(allClients.map((c) => [c.id, c]));

  const openInvoices = allInvoices.map((inv) => {
    const client = clientMap.get(inv.clientId);
    return {
      ...inv,
      status: computeInvoiceEffectiveStatus(inv, todayISODate()),
      clientName: client?.companyName || "",
      picName: client?.picName || "",
    };
  });

  const selectableOpenInvoices = openInvoices
    .filter((inv) => !["PAID", "CANCELLED"].includes(inv.status) && inv.totalAmount - inv.paidAmount > 0)
    .map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      clientName: inv.clientName,
      remaining: Math.max(0, inv.totalAmount - inv.paidAmount),
    }));

  const matches = reconcileTransactionsAgainstInvoices(txDrafts, openInvoices);

  for (const m of matches) {
    if (m.transactionId) {
      await ctx.db
        .update(bankTransactions)
        .set({
          matchedInvoiceId: m.matchedInvoiceId,
          reconciliationStatus: m.reconciliationStatus,
          discrepancyAmount: m.discrepancyAmount,
          notes: m.notes,
        })
        .where(
          and(
            eq(bankTransactions.id, m.transactionId),
            eq(bankTransactions.workspaceId, ctx.workspaceId)
          )
        );
    }
  }

  const actionableMatches = matches.filter((m) => m.matchedInvoiceId !== null);
  if (actionableMatches.length === 0 && selectableOpenInvoices.length === 0) {
    return {
      matches,
      skippedDuplicates,
      warnings: csvWarnings,
      message: "Transactions checked, but no open invoices exist to match against.",
    };
  }

  const hasDiscrepancy =
    actionableMatches.length === 0 ||
    actionableMatches.some(
      (m) => m.reconciliationStatus === "PARTIAL_MATCH" || m.reconciliationStatus === "OVERPAYMENT"
    );

  const gateId = crypto.randomUUID();
  const now = new Date().toISOString();

  await ctx.db.insert(approvalGates).values({
    id: gateId,
    workspaceId: ctx.workspaceId,
    runId: ctx.runId,
    gateType: "APPLY_RECONCILIATION",
    title:
      actionableMatches.length > 0
        ? `Approve Ledger Reconciliation (${actionableMatches.length} matched payment${actionableMatches.length > 1 ? "s" : ""})`
        : `Review ${matches.length} Unmatched Transaction${matches.length > 1 ? "s" : ""}`,
    description: hasDiscrepancy
      ? "Review selected rows, override open-invoice assignments if needed, and confirm discrepancies before updating balances."
      : "Confirm matched bank transactions to update invoice payment statuses.",
    severity: hasDiscrepancy ? "WARNING" : "INFO",
    payloadJson: {
      matches,
      openInvoices: selectableOpenInvoices,
      skippedDuplicates,
      warnings: csvWarnings,
    },
    validationIssuesJson: [],
    status: "PENDING",
    createdAt: now,
  });

  ctx.createdGateIds.push(gateId);
  return { gateId, matches, skippedDuplicates, warnings: csvWarnings };
}
