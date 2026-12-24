import { formatIDR, todayISODate } from "./brand";

export interface ValidationIssue {
  code: string;
  field: string;
  severity: "error" | "warning";
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  computed?: {
    subtotalAmount: number;
    discountAmount: number;
    taxAmount: number;
    totalAmount: number;
    milestonePercentageSum: number;
  };
}

export interface BusinessProfileInput {
  businessName: string;
  email: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  invoicePrefix: string;
  nextInvoiceSeq: number;
  taxEnabled: boolean;
  taxRatePercent: number;
  address?: string;
}

export interface ClientInput {
  id?: string;
  companyName: string;
  picName: string;
  billingEmail: string;
  phone?: string;
  address?: string;
}

export interface ProjectItemDraft {
  name: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  lineTotal?: number;
}

export interface MilestoneDraft {
  name: string;
  percentage: number;
  amount?: number;
  dueDate: string;
}

export interface ProjectBudgetDraft {
  client: ClientInput;
  existingClientId?: string | null;
  duplicateMatch?: { id: string; companyName: string; reason: string } | null;
  createSeparateClient?: boolean;
  projectTitle: string;
  description?: string;
  sourceDocName?: string | null;
  rawExtractedText?: string | null;
  businessProfileCandidate?: Partial<BusinessProfileInput> | null;
  items: ProjectItemDraft[];
  statedSubtotal?: number | null;
  discountAmount?: number;
  taxRatePercent?: number;
  statedTotal?: number | null;
  milestones: MilestoneDraft[];
}

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain",
  ".csv": "text/csv",
};

export function inferMimeType(
  fileName?: string | null,
  declaredMime?: string | null
): string {
  const rawClean = (declaredMime || "").split(";")[0].trim().toLowerCase();
  const clean =
    rawClean === "image/jpg" || rawClean === "image/pjpeg"
      ? "image/jpeg"
      : rawClean === "application/x-pdf"
        ? "application/pdf"
        : rawClean;
  const lowerName = (fileName || "").toLowerCase();
  const dot = lowerName.lastIndexOf(".");
  const extMime = dot >= 0 ? MIME_BY_EXT[lowerName.slice(dot)] : undefined;
  if (extMime === "text/csv" && clean === "application/vnd.ms-excel") {
    return "text/csv";
  }
  if (clean && clean !== "application/octet-stream") {
    return clean;
  }
  if (extMime) return extMime;
  return clean || "application/octet-stream";
}

export interface InvoiceRecordLike {
  id: string;
  invoiceNumber: string;
  projectId: string;
  milestoneId?: string | null;
  clientId: string;
  clientName?: string;
  picName?: string;
  totalAmount: number;
  paidAmount: number;
  dueDate: string;
  status: string;
}

export interface BankTransactionDraft {
  id?: string;
  externalRef?: string;
  transactionDate: string;
  senderName: string;
  description: string;
  amount: number;
}

export interface ReconciliationMatch {
  transactionIndex: number;
  transactionId?: string;
  externalRef: string;
  transactionDate: string;
  senderName: string;
  description: string;
  amount: number;
  matchedInvoiceId: string | null;
  matchedInvoiceNumber: string | null;
  matchedClientName: string | null;
  invoiceRemainingBefore: number;
  reconciliationStatus: "EXACT_MATCH" | "PARTIAL_MATCH" | "OVERPAYMENT" | "UNMATCHED";
  discrepancyAmount: number;
  notes: string;
}

export type FollowupTier = "T_MINUS_3" | "T_PLUS_3" | "T_PLUS_7";
export type FollowupLanguage = "EN" | "ID";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function validateBusinessProfile(input: BusinessProfileInput): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!input.businessName || input.businessName.trim().length < 2) {
    errors.push({
      code: "PROFILE_NAME_REQUIRED",
      field: "businessName",
      severity: "error",
      message: "Business or freelancer name is required.",
    });
  }
  if (!input.email || !EMAIL_REGEX.test(input.email.trim())) {
    errors.push({
      code: "PROFILE_EMAIL_INVALID",
      field: "email",
      severity: "error",
      message: "A valid business email address is required.",
    });
  }
  if (!input.bankName || input.bankName.trim().length < 2) {
    errors.push({
      code: "PROFILE_BANK_REQUIRED",
      field: "bankName",
      severity: "error",
      message: "Bank name is required for invoice settlement instructions.",
    });
  }
  const digitsOnly = (input.bankAccountNumber || "").replace(/\D/g, "");
  if (digitsOnly.length < 6) {
    errors.push({
      code: "PROFILE_ACCOUNT_INVALID",
      field: "bankAccountNumber",
      severity: "error",
      message: "Bank account number must contain at least 6 digits.",
    });
  }
  if (!input.bankAccountHolder || input.bankAccountHolder.trim().length < 2) {
    errors.push({
      code: "PROFILE_HOLDER_REQUIRED",
      field: "bankAccountHolder",
      severity: "error",
      message: "Bank account holder name is required.",
    });
  }
  if (!input.invoicePrefix || !/^[A-Za-z0-9/_-]{2,20}$/.test(input.invoicePrefix.trim())) {
    errors.push({
      code: "PROFILE_PREFIX_INVALID",
      field: "invoicePrefix",
      severity: "error",
      message: "Invoice prefix must be 2 to 20 characters using letters, numbers, slash, or hyphen.",
    });
  }
  if (!Number.isInteger(input.nextInvoiceSeq) || input.nextInvoiceSeq < 1) {
    errors.push({
      code: "PROFILE_SEQ_INVALID",
      field: "nextInvoiceSeq",
      severity: "error",
      message: "Next invoice sequence number must be at least 1.",
    });
  }
  if (input.taxRatePercent < 0 || input.taxRatePercent > 100) {
    errors.push({
      code: "PROFILE_TAX_INVALID",
      field: "taxRatePercent",
      severity: "error",
      message: "Tax rate percentage must be between 0 and 100.",
    });
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateClientInput(
  input: ClientInput,
  existingClients: Array<{ id: string; companyName: string; billingEmail: string }>
): ValidationResult & { duplicateMatch?: { id: string; companyName: string; reason: string } } {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  let duplicateMatch: { id: string; companyName: string; reason: string } | undefined;

  if (!input.companyName || input.companyName.trim().length < 2) {
    errors.push({
      code: "CLIENT_COMPANY_REQUIRED",
      field: "client.companyName",
      severity: "error",
      message: "Client company or entity name is required.",
    });
  }
  if (!input.picName || input.picName.trim().length < 2) {
    errors.push({
      code: "CLIENT_PIC_REQUIRED",
      field: "client.picName",
      severity: "error",
      message: "Client PIC (contact person) name is required.",
    });
  }
  if (!input.billingEmail || !EMAIL_REGEX.test(input.billingEmail.trim())) {
    errors.push({
      code: "CLIENT_EMAIL_INVALID",
      field: "client.billingEmail",
      severity: "error",
      message: "A valid client billing email is required before dispatch.",
    });
  }

  const normalizedCompany = normalizeName(input.companyName || "");
  const normalizedEmail = (input.billingEmail || "").trim().toLowerCase();

  for (const existing of existingClients) {
    if (input.id && existing.id === input.id) continue;
    const sameEmail =
      normalizedEmail.length > 0 &&
      existing.billingEmail.trim().toLowerCase() === normalizedEmail;
    const sameCompany =
      normalizedCompany.length > 0 &&
      normalizeName(existing.companyName) === normalizedCompany;

    if (sameEmail || sameCompany) {
      const reason = sameEmail
        ? `billing email matches existing client (${existing.companyName})`
        : `company name matches existing client (${existing.companyName})`;
      duplicateMatch = { id: existing.id, companyName: existing.companyName, reason };
      warnings.push({
        code: "DUPLICATE_CLIENT_DETECTED",
        field: "client",
        severity: "warning",
        message: `Possible duplicate client detected: ${reason}. Link to existing record or confirm new entry.`,
      });
      break;
    }
  }

  return { valid: errors.length === 0, errors, warnings, duplicateMatch };
}

export function validateProjectAndBudget(
  draft: ProjectBudgetDraft,
  todayISO: string = todayISODate(),
  existingClients: Array<{ id: string; companyName: string; billingEmail: string }> = []
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const clientCheck = validateClientInput(draft.client, existingClients);
  errors.push(...clientCheck.errors);
  if (!draft.existingClientId) {
    warnings.push(...clientCheck.warnings);
  }

  if (!draft.projectTitle || draft.projectTitle.trim().length < 2) {
    errors.push({
      code: "PROJECT_TITLE_REQUIRED",
      field: "projectTitle",
      severity: "error",
      message: "Project title is required.",
    });
  }

  if (!draft.items || draft.items.length === 0) {
    errors.push({
      code: "RAB_ITEMS_REQUIRED",
      field: "items",
      severity: "error",
      message: "At least one line item (RAB/BoQ) is required.",
    });
  }

  let computedSubtotal = 0;
  (draft.items || []).forEach((item, index) => {
    if (!item.name || item.name.trim().length === 0) {
      errors.push({
        code: "RAB_ITEM_NAME_REQUIRED",
        field: `items[${index}].name`,
        severity: "error",
        message: `Line item #${index + 1} is missing a description.`,
      });
    }
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      errors.push({
        code: "RAB_ITEM_QTY_INVALID",
        field: `items[${index}].quantity`,
        severity: "error",
        message: `Line item "${item.name || index + 1}" quantity must be greater than 0.`,
      });
    }
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      errors.push({
        code: "RAB_ITEM_PRICE_INVALID",
        field: `items[${index}].unitPrice`,
        severity: "error",
        message: `Line item "${item.name || index + 1}" unit price cannot be negative.`,
      });
    }
    const expectedLineTotal = Math.round(item.quantity * item.unitPrice);
    if (
      item.lineTotal !== undefined &&
      item.lineTotal !== null &&
      Math.round(item.lineTotal) !== expectedLineTotal
    ) {
      errors.push({
        code: "RAB_LINE_TOTAL_MISMATCH",
        field: `items[${index}].lineTotal`,
        severity: "error",
        message: `Line item "${item.name || index + 1}" total (${formatIDR(item.lineTotal)}) does not equal ${item.quantity} x ${formatIDR(item.unitPrice)} (${formatIDR(expectedLineTotal)}).`,
      });
    }
    computedSubtotal += expectedLineTotal;
  });

  const discountAmount = Math.max(0, Math.round(draft.discountAmount ?? 0));
  if (discountAmount > computedSubtotal) {
    errors.push({
      code: "DISCOUNT_EXCEEDS_SUBTOTAL",
      field: "discountAmount",
      severity: "error",
      message: "Discount amount cannot exceed item subtotal.",
    });
  }

  if (
    draft.statedSubtotal !== undefined &&
    draft.statedSubtotal !== null &&
    Math.round(draft.statedSubtotal) !== computedSubtotal
  ) {
    const diff = Math.round(draft.statedSubtotal) - computedSubtotal;
    errors.push({
      code: "RAB_SUBTOTAL_MISMATCH",
      field: "statedSubtotal",
      severity: "error",
      message: `Line items sum to ${formatIDR(computedSubtotal)}, which differs from stated contract subtotal ${formatIDR(draft.statedSubtotal)} (difference: ${formatIDR(Math.abs(diff))}).`,
    });
  }

  const taxRatePercent = Math.max(0, Math.min(100, Math.round(draft.taxRatePercent ?? 11)));
  const taxableBase = Math.max(0, computedSubtotal - discountAmount);
  const taxAmount = Math.round((taxableBase * taxRatePercent) / 100);
  const totalAmount = taxableBase + taxAmount;

  if (
    draft.statedTotal !== undefined &&
    draft.statedTotal !== null &&
    Math.round(draft.statedTotal) !== totalAmount
  ) {
    const diff = Math.round(draft.statedTotal) - totalAmount;
    errors.push({
      code: "CONTRACT_TOTAL_MISMATCH",
      field: "statedTotal",
      severity: "error",
      message: `Calculated total (${formatIDR(totalAmount)}) does not match stated contract total (${formatIDR(draft.statedTotal)}, difference: ${formatIDR(Math.abs(diff))}).`,
    });
  }

  let milestonePercentageSum = 0;
  if (!draft.milestones || draft.milestones.length === 0) {
    errors.push({
      code: "MILESTONES_REQUIRED",
      field: "milestones",
      severity: "error",
      message: "At least one payment milestone (termin) is required.",
    });
  } else {
    draft.milestones.forEach((m, index) => {
      if (!m.name || m.name.trim().length === 0) {
        errors.push({
          code: "MILESTONE_NAME_REQUIRED",
          field: `milestones[${index}].name`,
          severity: "error",
          message: `Milestone #${index + 1} is missing a name.`,
        });
      }
      if (!Number.isFinite(m.percentage) || m.percentage <= 0 || m.percentage > 100) {
        errors.push({
          code: "MILESTONE_PERCENTAGE_RANGE",
          field: `milestones[${index}].percentage`,
          severity: "error",
          message: `Milestone "${m.name || index + 1}" percentage must be between 1% and 100%.`,
        });
      }
      milestonePercentageSum += Math.round(m.percentage || 0);

      if (!m.dueDate || !DATE_REGEX.test(m.dueDate)) {
        errors.push({
          code: "MILESTONE_DUE_DATE_INVALID",
          field: `milestones[${index}].dueDate`,
          severity: "error",
          message: `Milestone "${m.name || index + 1}" requires a valid due date (YYYY-MM-DD).`,
        });
      } else if (m.dueDate < todayISO) {
        errors.push({
          code: "PAST_DUE_DATE",
          field: `milestones[${index}].dueDate`,
          severity: "error",
          message: `Milestone "${m.name || index + 1}" due date (${m.dueDate}) is in the past relative to ${todayISO}.`,
        });
      }

      if (m.amount !== undefined && m.amount !== null && totalAmount > 0) {
        const expectedMilestoneAmt = Math.round((totalAmount * m.percentage) / 100);
        if (Math.abs(Math.round(m.amount) - expectedMilestoneAmt) > 100) {
          warnings.push({
            code: "MILESTONE_AMOUNT_ALIGNMENT",
            field: `milestones[${index}].amount`,
            severity: "warning",
            message: `Milestone "${m.name}" stated amount (${formatIDR(m.amount)}) differs from ${m.percentage}% of total (${formatIDR(expectedMilestoneAmt)}). It will be recalculated on save.`,
          });
        }
      }
    });

    if (milestonePercentageSum !== 100) {
      errors.push({
        code: "MILESTONE_PERCENTAGE_SUM",
        field: "milestones",
        severity: "error",
        message: `Installment percentages currently sum to ${milestonePercentageSum}%, but must equal exactly 100%.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    computed: {
      subtotalAmount: computedSubtotal,
      discountAmount,
      taxAmount,
      totalAmount,
      milestonePercentageSum,
    },
  };
}

export function validateInvoiceCreation(
  milestoneId: string | null | undefined,
  existingInvoices: Array<{ id: string; milestoneId: string | null; status: string; invoiceNumber: string }>
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (milestoneId) {
    const duplicate = existingInvoices.find(
      (inv) => inv.milestoneId === milestoneId && inv.status !== "CANCELLED"
    );
    if (duplicate) {
      errors.push({
        code: "DUPLICATE_MILESTONE_INVOICE",
        field: "milestoneId",
        severity: "error",
        message: `An active invoice (${duplicate.invoiceNumber}) already exists for this milestone.`,
      });
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

function parseCsvRow(line: string, delimiter = ","): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

export function buildTxFingerprint(tx: {
  externalRef?: string;
  transactionDate: string;
  amount: number;
}): string {
  return `${(tx.externalRef || "").trim().toLowerCase()}|${tx.transactionDate.trim()}|${Math.round(tx.amount)}`;
}

export function parseRupiahAmount(raw: string): number {
  const cleaned = raw.replace(/rp/gi, "").replace(/\s+/g, "").trim();
  if (!cleaned) return 0;
  // Handle Indonesian thousand dots ("14.985.000" or "14.985.000,00") vs plain digits
  const withoutDecimals = cleaned.includes(",") ? cleaned.split(",")[0] : cleaned;
  const digits = withoutDecimals.replace(/[^0-9-]/g, "");
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseBankCsv(csvText: string): {
  rows: BankTransactionDraft[];
  errors: string[];
} {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      rows: [],
      errors: ["CSV must contain a header row and at least one transaction row."],
    };
  }

  // Detect comma vs semicolon delimiter from the header row
  const headerLine = lines[0];
  const delimiter =
    (headerLine.match(/;/g)?.length || 0) > (headerLine.match(/,/g)?.length || 0)
      ? ";"
      : ",";

  const headers = parseCsvRow(headerLine, delimiter).map((h) => h.toLowerCase().trim());
  const idxDate = headers.findIndex((h) =>
    ["date", "transaction_date", "tanggal", "tgl"].includes(h)
  );
  const idxSender = headers.findIndex((h) =>
    ["sender", "sender_name", "pengirim", "name"].includes(h)
  );
  const idxDesc = headers.findIndex((h) =>
    ["description", "desc", "keterangan", "berita", "memo"].includes(h)
  );
  const idxAmount = headers.findIndex((h) =>
    ["amount", "nominal", "kredit", "credit", "nilai"].includes(h)
  );
  const idxRef = headers.findIndex((h) =>
    ["reference", "ref", "external_ref", "id"].includes(h)
  );
  const idxType = headers.findIndex((h) =>
    ["type", "dc", "d/c", "dk", "mutasi", "direction"].includes(h)
  );

  if (idxDate === -1 || idxAmount === -1) {
    return {
      rows: [],
      errors: [
        "CSV header must include at least 'date' and 'amount' columns (expected: date,sender_name,description,amount,reference).",
      ],
    };
  }

  const rows: BankTransactionDraft[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvRow(lines[i], delimiter);
    const typeVal = idxType >= 0 ? (cols[idxType] || "").trim() : "";
    if (typeVal && /^(db|dr|debit|keluar|out)$/i.test(typeVal)) {
      errors.push(`Row ${i + 1}: skipped outgoing debit row (${typeVal}).`);
      continue;
    }

    const dateVal = cols[idxDate] || todayISODate();
    const senderVal = idxSender >= 0 ? cols[idxSender] || "Unknown Sender" : "Unknown Sender";
    const descVal = idxDesc >= 0 ? cols[idxDesc] || "" : "";
    const rawAmount = cols[idxAmount] || "0";
    const amountVal = parseRupiahAmount(rawAmount);
    const refVal = idxRef >= 0 ? cols[idxRef] || `CSV-${i}` : `CSV-${i}`;

    if (amountVal <= 0) {
      errors.push(`Row ${i + 1}: skipped non-positive amount (${rawAmount}).`);
      continue;
    }

    rows.push({
      externalRef: refVal,
      transactionDate: DATE_REGEX.test(dateVal) ? dateVal : todayISODate(),
      senderName: senderVal,
      description: descVal,
      amount: amountVal,
    });
  }

  return { rows, errors };
}

export function reconcileTransactionsAgainstInvoices(
  transactions: BankTransactionDraft[],
  openInvoices: InvoiceRecordLike[]
): ReconciliationMatch[] {
  const candidates = openInvoices.filter(
    (inv) => !["PAID", "CANCELLED"].includes(inv.status) && inv.totalAmount - inv.paidAmount > 0
  );

  return transactions.map((tx, index) => {
    const haystack = `${tx.description} ${tx.externalRef || ""} ${tx.senderName}`.toLowerCase();

    // Precedence: invoice number, unambiguous client/PIC, then unique exact balance.
    let matched = candidates.find((inv) =>
      haystack.includes(inv.invoiceNumber.toLowerCase())
    );

    if (!matched) {
      const clientMatches = candidates.filter((inv) => {
        const company = normalizeName(inv.clientName || "");
        const pic = normalizeName(inv.picName || "");
        const normHay = normalizeName(haystack);
        return (
          (company.length >= 3 && normHay.includes(company)) ||
          (pic.length >= 3 && normHay.includes(pic))
        );
      });
      if (clientMatches.length === 1) {
        matched = clientMatches[0];
      } else if (clientMatches.length > 1) {
        matched =
          clientMatches.find((inv) => inv.totalAmount - inv.paidAmount === tx.amount) ||
          clientMatches[0];
      }
    }

    if (!matched) {
      const amountMatches = candidates.filter(
        (inv) => inv.totalAmount - inv.paidAmount === tx.amount
      );
      if (amountMatches.length === 1) {
        matched = amountMatches[0];
      }
    }

    if (!matched) {
      return {
        transactionIndex: index,
        transactionId: tx.id,
        externalRef: tx.externalRef || `TX-${index + 1}`,
        transactionDate: tx.transactionDate,
        senderName: tx.senderName,
        description: tx.description,
        amount: tx.amount,
        matchedInvoiceId: null,
        matchedInvoiceNumber: null,
        matchedClientName: null,
        invoiceRemainingBefore: 0,
        reconciliationStatus: "UNMATCHED",
        discrepancyAmount: 0,
        notes: "No matching open invoice found.",
      };
    }

    const remaining = Math.max(0, matched.totalAmount - matched.paidAmount);
    const discrepancy = tx.amount - remaining;

    let reconciliationStatus: ReconciliationMatch["reconciliationStatus"] = "EXACT_MATCH";
    let notes = `Exact settlement for ${matched.invoiceNumber}.`;

    if (discrepancy < 0) {
      reconciliationStatus = "PARTIAL_MATCH";
      notes = `Underpayment of ${formatIDR(Math.abs(discrepancy))} against ${matched.invoiceNumber} remaining balance (${formatIDR(remaining)}).`;
    } else if (discrepancy > 0) {
      reconciliationStatus = "OVERPAYMENT";
      notes = `Overpayment of ${formatIDR(discrepancy)} above ${matched.invoiceNumber} remaining balance (${formatIDR(remaining)}).`;
    }

    return {
      transactionIndex: index,
      transactionId: tx.id,
      externalRef: tx.externalRef || `TX-${index + 1}`,
      transactionDate: tx.transactionDate,
      senderName: tx.senderName,
      description: tx.description,
      amount: tx.amount,
      matchedInvoiceId: matched.id,
      matchedInvoiceNumber: matched.invoiceNumber,
      matchedClientName: matched.clientName || null,
      invoiceRemainingBefore: remaining,
      reconciliationStatus,
      discrepancyAmount: discrepancy,
      notes,
    };
  });
}

export function diffDaysISO(laterISO: string, earlierISO: string): number {
  const a = new Date(`${laterISO}T00:00:00Z`).getTime();
  const b = new Date(`${earlierISO}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((a - b) / (1000 * 60 * 60 * 24));
}

export function classifyFollowupTier(
  invoice: { status: string; dueDate: string; totalAmount: number; paidAmount: number },
  todayISO: string = todayISODate()
): { tier: FollowupTier | null; daysDelta: number } {
  if (["PAID", "CANCELLED", "DRAFT", "PENDING_APPROVAL"].includes(invoice.status)) {
    return { tier: null, daysDelta: 0 };
  }
  if (invoice.totalAmount - invoice.paidAmount <= 0) {
    return { tier: null, daysDelta: 0 };
  }
  const daysPastDue = diffDaysISO(todayISO, invoice.dueDate);
  if (daysPastDue >= 7) {
    return { tier: "T_PLUS_7", daysDelta: daysPastDue };
  }
  if (daysPastDue >= 1) {
    return { tier: "T_PLUS_3", daysDelta: daysPastDue };
  }
  if (daysPastDue >= -3) {
    return { tier: "T_MINUS_3", daysDelta: daysPastDue };
  }
  return { tier: null, daysDelta: daysPastDue };
}

export function computeInvoiceEffectiveStatus(
  invoice: { status: string; dueDate: string; totalAmount: number; paidAmount: number },
  todayISO: string = todayISODate()
): string {
  if (["PAID", "CANCELLED", "DRAFT", "PENDING_APPROVAL"].includes(invoice.status)) {
    return invoice.status;
  }
  if (invoice.paidAmount >= invoice.totalAmount && invoice.totalAmount > 0) {
    return "PAID";
  }
  if (invoice.dueDate < todayISO) {
    return "OVERDUE";
  }
  if (invoice.paidAmount > 0) {
    return "PARTIAL";
  }
  return invoice.status;
}

export function formatInvoiceNumber(prefix: string, seq: number, year: number): string {
  const padded = String(seq).padStart(3, "0");
  return `${prefix.replace(/\/+$/, "")}/${year}/${padded}`;
}

const VALID_FOLLOWUP_TIERS = new Set<FollowupTier>(["T_MINUS_3", "T_PLUS_3", "T_PLUS_7"]);

export function isValidFollowupTier(value: string): value is FollowupTier {
  return VALID_FOLLOWUP_TIERS.has(value as FollowupTier);
}

export function isValidEmail(value: string): boolean {
  return EMAIL_REGEX.test(value.trim());
}

export function detectFollowupLanguage(prompt?: string): FollowupLanguage {
  if (!prompt) return "EN";
  return /(bahasa\s+indonesia|indonesian|\bbahasa\s+id\b|\bdalam\s+id\b|\bperingatan\b|\btagihan\b|\bpengingat\b|\btolong\s+tagih\b)/i.test(
    prompt
  )
    ? "ID"
    : "EN";
}

export function validateFollowupTarget(invoice: {
  invoiceNumber: string;
  status: string;
  totalAmount: number;
  paidAmount: number;
}): ValidationResult {
  const errors: ValidationIssue[] = [];
  if (invoice.status === "PAID" || invoice.status === "CANCELLED") {
    errors.push({
      code: "FOLLOWUP_STATUS_BLOCKED",
      field: "invoiceId",
      severity: "error",
      message: `Cannot send follow-up for ${invoice.status.toLowerCase()} invoice ${invoice.invoiceNumber}.`,
    });
  } else if (invoice.totalAmount - invoice.paidAmount <= 0) {
    errors.push({
      code: "FOLLOWUP_ZERO_BALANCE",
      field: "invoiceId",
      severity: "error",
      message: `Invoice ${invoice.invoiceNumber} has no remaining balance due.`,
    });
  }
  return { valid: errors.length === 0, errors, warnings: [] };
}

export function findRecentDuplicateFollowup(
  comms: Array<{ invoiceId: string | null; tier: string; sentAt: string }>,
  invoiceId: string,
  tier: FollowupTier,
  nowMs: number = Date.now()
): { sentAt: string } | null {
  const windowMs = 24 * 60 * 60 * 1000;
  let latest: { sentAt: string; ms: number } | null = null;
  for (const c of comms) {
    if (c.invoiceId !== invoiceId || c.tier !== tier) continue;
    const ms = Date.parse(c.sentAt);
    if (Number.isNaN(ms)) continue;
    if (nowMs - ms >= 0 && nowMs - ms < windowMs) {
      if (!latest || ms > latest.ms) {
        latest = { sentAt: c.sentAt, ms };
      }
    }
  }
  return latest ? { sentAt: latest.sentAt } : null;
}

export function buildFollowupTemplate(params: {
  tier: FollowupTier;
  language: FollowupLanguage;
  invoiceNumber: string;
  clientName: string;
  picName: string;
  balanceDue: number;
  dueDate: string;
  paymentLinkUrl?: string;
  pdfUrl?: string;
  businessName: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountHolder?: string;
}): { subject: string; body: string } {
  const amountFmt = formatIDR(params.balanceDue);
  const dueFmt = params.dueDate;
  const recipient = params.picName || params.clientName;
  const bankReady = Boolean(
    params.bankName?.trim() && params.bankAccountNumber?.trim()
  );

  if (params.language === "ID") {
    const labelsId: Record<FollowupTier, string> = {
      T_MINUS_3: "Pengingat Pembayaran Mendatang",
      T_PLUS_3: "Tindak Lanjut Tagihan Jatuh Tempo",
      T_PLUS_7: "Eskalasi Tagihan Lewat Jatuh Tempo",
    };
    const bankBlock = bankReady
      ? `\nTransfer Bank:\n${params.bankName!.trim()} - ${params.bankAccountNumber!.trim()}${
          params.bankAccountHolder?.trim() ? ` a.n. ${params.bankAccountHolder.trim()}` : ""
        }\n`
      : "";
    const links = [
      params.pdfUrl ? `PDF Invoice: ${params.pdfUrl}` : "",
      params.paymentLinkUrl ? `Tautan Pembayaran: ${params.paymentLinkUrl}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const linkBlock = links ? `\n${links}\n` : "";

    if (params.tier === "T_MINUS_3") {
      return {
        subject: `${labelsId[params.tier]}: ${params.invoiceNumber} (${amountFmt})`,
        body: `Yth. ${recipient} (${params.clientName}),\n\nIni adalah pengingat bahwa invoice ${params.invoiceNumber} sebesar ${amountFmt} akan jatuh tempo pada ${dueFmt}.${linkBlock}${bankBlock}\nMohon kabari kami apabila Anda membutuhkan dokumen pendukung tambahan.\n\nSalam hangat,\n${params.businessName}`,
      };
    }
    if (params.tier === "T_PLUS_3") {
      return {
        subject: `${labelsId[params.tier]}: ${params.invoiceNumber} (${amountFmt})`,
        body: `Yth. ${recipient} (${params.clientName}),\n\nBerdasarkan catatan kami, invoice ${params.invoiceNumber} sebesar ${amountFmt} telah melewati jatuh tempo pada ${dueFmt}. Mohon bantuannya untuk segera menyelesaikan pembayaran melalui tautan atau rekening berikut.${linkBlock}${bankBlock}\nApabila pembayaran sudah dilakukan, mohon kirimkan bukti transfer agar kami dapat langsung melakukan rekonsiliasi.\n\nHormat kami,\n${params.businessName}`,
      };
    }
    return {
      subject: `${labelsId[params.tier]}: ${params.invoiceNumber} (${amountFmt})`,
      body: `Yth. ${recipient} (${params.clientName}),\n\nInvoice ${params.invoiceNumber} sebesar ${amountFmt} (jatuh tempo ${dueFmt}) telah melewati jatuh tempo lebih dari 7 hari. Untuk menghindari penundaan layanan, mohon segera lakukan pelunasan atau konfirmasi jadwal pembayaran Anda hari ini.${linkBlock}${bankBlock}\nHormat kami,\n${params.businessName}`,
    };
  }

  const labelsEn: Record<FollowupTier, string> = {
    T_MINUS_3: "Upcoming Payment Reminder",
    T_PLUS_3: "Overdue Payment Follow-Up",
    T_PLUS_7: "Urgent Escalation: Overdue Invoice",
  };
  const bankBlock = bankReady
    ? `\nBank Transfer:\n${params.bankName!.trim()} - ${params.bankAccountNumber!.trim()}${
        params.bankAccountHolder?.trim() ? ` (${params.bankAccountHolder.trim()})` : ""
      }\n`
    : "";
  const links = [
    params.pdfUrl ? `Invoice PDF: ${params.pdfUrl}` : "",
    params.paymentLinkUrl ? `Payment Link: ${params.paymentLinkUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const linkBlock = links ? `\n${links}\n` : "";

  if (params.tier === "T_MINUS_3") {
    return {
      subject: `${labelsEn[params.tier]}: ${params.invoiceNumber} (${amountFmt})`,
      body: `Dear ${recipient} (${params.clientName}),\n\nThis is a friendly reminder that invoice ${params.invoiceNumber} for ${amountFmt} is scheduled for payment on ${dueFmt}.${linkBlock}${bankBlock}\nPlease let us know if you need any supporting documents.\n\nBest regards,\n${params.businessName}`,
    };
  }
  if (params.tier === "T_PLUS_3") {
    return {
      subject: `${labelsEn[params.tier]}: ${params.invoiceNumber} (${amountFmt})`,
      body: `Dear ${recipient} (${params.clientName}),\n\nOur records show invoice ${params.invoiceNumber} for ${amountFmt} passed its due date on ${dueFmt}. Kindly process the settlement at your earliest convenience using the details below.${linkBlock}${bankBlock}\nIf payment has already been transferred, please share the transfer receipt so we can reconcile your account.\n\nBest regards,\n${params.businessName}`,
    };
  }
  return { subject: `${labelsEn[params.tier]}: ${params.invoiceNumber} (${amountFmt})`,
    body: `Dear ${recipient} (${params.clientName}),\n\nInvoice ${params.invoiceNumber} for ${amountFmt} (due ${dueFmt}) is now more than 7 days overdue. To avoid project hold or late-settlement review, please complete payment immediately or confirm your exact payment schedule today.${linkBlock}${bankBlock}\nRegards,\n${params.businessName}`,
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidRunUuid(value?: string | null): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

export function extractDraftedGateIds(
  gates: Array<{ gateType: string; payloadJson: Record<string, unknown> }>,
  gateType: string,
  payloadKey: string
): Set<string> {
  return new Set(
    gates
      .filter((g) => g.gateType === gateType)
      .map((g) => String(g.payloadJson[payloadKey] || "").trim())
      .filter(Boolean)
  );
}

export function getFallbackNoticeReason(
  steps: Array<{
    stepType: string;
    title: string;
    outputJson?: Record<string, unknown> | null;
  }>,
  mode: string
): string | null {
  if (mode !== "LOCAL_FALLBACK") return null;
  const fallbackStep = [...steps]
    .reverse()
    .find(
      (s) =>
        s.stepType === "THOUGHT" &&
        s.title.toLowerCase().includes("local orchestrator")
    );
  const rawReason =
    fallbackStep?.outputJson && typeof fallbackStep.outputJson.reason === "string"
      ? fallbackStep.outputJson.reason.trim()
      : "";
  if (rawReason) {
    return rawReason.replace(/\u2014/g, "-");
  }
  return "Gemini API key is not configured. Running deterministic local orchestrator.";
}

export function sanitizeUntrustedDocumentText(raw: string, maxChars = 32000): {
  text: string;
  truncated: boolean;
} {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  const safe = normalized.replace(/<\/?untrusted_document>/gi, "[tag]");
  if (safe.length <= maxChars) {
    return { text: safe, truncated: false };
  }
  return {
    text: `${safe.slice(0, maxChars)}\n...[truncated to stay within model context limit]`,
    truncated: true,
  };
}
