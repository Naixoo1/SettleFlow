import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { extractStructuredProjectFromDocument } from "../agent/parser";
import { generateInvoicePdf } from "../pdf/invoice";
import {
  buildFollowupTemplate,
  buildTxFingerprint,
  classifyFollowupTier,
  computeInvoiceEffectiveStatus,
  detectFollowupLanguage,
  extractDraftedGateIds,
  findRecentDuplicateFollowup,
  formatInvoiceNumber,
  getFallbackNoticeReason,
  inferMimeType,
  isValidEmail,
  isValidFollowupTier,
  isValidRunUuid,
  parseBankCsv,
  reconcileTransactionsAgainstInvoices,
  validateBusinessProfile,
  validateClientInput,
  validateFollowupTarget,
  validateInvoiceCreation,
  validateProjectAndBudget,
} from "../validation";

describe("validateBusinessProfile", () => {
  it("accepts a complete valid profile and rejects invalid email or short account", () => {
    const valid = validateBusinessProfile({
      businessName: "Test Studio",
      email: "owner@example.test",
      bankName: "Bank A",
      bankAccountNumber: "12345678",
      bankAccountHolder: "Owner Name",
      invoicePrefix: "INV/TS",
      nextInvoiceSeq: 1,
      taxEnabled: true,
      taxRatePercent: 11,
    });
    expect(valid.valid).toBe(true);

    const invalid = validateBusinessProfile({
      businessName: "",
      email: "bad-email",
      bankName: "Bank A",
      bankAccountNumber: "123",
      bankAccountHolder: "",
      invoicePrefix: "!",
      nextInvoiceSeq: 0,
      taxEnabled: true,
      taxRatePercent: 150,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThanOrEqual(5);
  });
});

describe("validateClientInput", () => {
  it("detects duplicate client by normalized company name or email", () => {
    const existing = [
      {
        id: "c1",
        companyName: "Client Alpha Corp",
        billingEmail: "ap@clientalpha.test",
      },
    ];

    const byName = validateClientInput(
      {
        companyName: "  client alpha, corp ",
        picName: "PIC One",
        billingEmail: "other@clientalpha.test",
      },
      existing
    );
    expect(byName.valid).toBe(true);
    expect(byName.duplicateMatch?.id).toBe("c1");
    expect(byName.warnings.some((w) => w.code === "DUPLICATE_CLIENT_DETECTED")).toBe(
      true
    );
  });
});

describe("validateProjectAndBudget", () => {
  it("catches RAB subtotal mismatch, non-100% milestone sum, missing email, and past due date", () => {
    const result = validateProjectAndBudget(
      {
        client: {
          companyName: "Client A",
          picName: "PIC A",
          billingEmail: "",
        },
        projectTitle: "Project One",
        items: [
          { name: "Item 1", quantity: 2, unit: "unit", unitPrice: 1000000, lineTotal: 2000000 },
          { name: "Item 2", quantity: 1, unit: "unit", unitPrice: 3000000, lineTotal: 3000000 },
        ],
        statedSubtotal: 4500000, // mismatch: items sum to 5,000,000
        discountAmount: 0,
        taxRatePercent: 11,
        statedTotal: 5550000,
        milestones: [
          { name: "DP", percentage: 40, dueDate: "2026-01-01" }, // past relative to 2026-12-18
          { name: "Final", percentage: 55, dueDate: "2027-02-01" }, // sums to 95%
        ],
      },
      "2026-12-18"
    );

    expect(result.valid).toBe(false);
    const codes = result.errors.map((e) => e.code);
    expect(codes).toContain("CLIENT_EMAIL_INVALID");
    expect(codes).toContain("RAB_SUBTOTAL_MISMATCH");
    expect(codes).toContain("MILESTONE_PERCENTAGE_SUM");
    expect(codes).toContain("PAST_DUE_DATE");
  });

  it("passes when math, 100% milestones, and future due dates are valid", () => {
    const result = validateProjectAndBudget(
      {
        client: {
          companyName: "Client B",
          picName: "PIC B",
          billingEmail: "billing@clientb.test",
        },
        projectTitle: "Project Two",
        items: [
          { name: "Item 1", quantity: 2, unit: "unit", unitPrice: 1000000, lineTotal: 2000000 },
          { name: "Item 2", quantity: 1, unit: "unit", unitPrice: 3000000, lineTotal: 3000000 },
        ],
        statedSubtotal: 5000000,
        discountAmount: 0,
        taxRatePercent: 11,
        statedTotal: 5550000,
        milestones: [
          { name: "DP", percentage: 40, dueDate: "2026-12-25" },
          { name: "Final", percentage: 60, dueDate: "2027-01-25" },
        ],
      },
      "2026-12-18"
    );

    expect(result.valid).toBe(true);
    expect(result.computed?.totalAmount).toBe(5550000);
    expect(result.computed?.milestonePercentageSum).toBe(100);
  });
});

describe("validateInvoiceCreation", () => {
  it("prevents duplicate active invoices for the same milestone", () => {
    const res = validateInvoiceCreation("ms-1", [
      { id: "inv-1", milestoneId: "ms-1", status: "SENT", invoiceNumber: "INV/2026/001" },
    ]);
    expect(res.valid).toBe(false);
    expect(res.errors[0].code).toBe("DUPLICATE_MILESTONE_INVOICE");
  });
});

describe("parseBankCsv and reconcileTransactionsAgainstInvoices", () => {
  it("parses Rupiah CSV and classifies exact, partial, overpayment, and unmatched rows", () => {
    const csv = [
      "date,sender_name,description,amount,reference",
      '2026-12-18,Client A,"Payment INV/2026/001","Rp 5.000.000",REF1',
      '2026-12-18,Client B,"Partial INV/2026/002",2000000,REF2',
      '2026-12-18,Client C,"Overpay INV/2026/003",3500000,REF3',
      '2026-12-18,Bank,"Monthly admin fee",25000,REF4',
    ].join("\n");

    const parsed = parseBankCsv(csv);
    expect(parsed.rows).toHaveLength(4);

    const openInvoices = [
      {
        id: "i1",
        invoiceNumber: "INV/2026/001",
        projectId: "p1",
        clientId: "c1",
        clientName: "Client A",
        totalAmount: 5000000,
        paidAmount: 0,
        dueDate: "2026-12-20",
        status: "SENT",
      },
      {
        id: "i2",
        invoiceNumber: "INV/2026/002",
        projectId: "p2",
        clientId: "c2",
        clientName: "Client B",
        totalAmount: 4000000,
        paidAmount: 0,
        dueDate: "2026-12-20",
        status: "SENT",
      },
      {
        id: "i3",
        invoiceNumber: "INV/2026/003",
        projectId: "p3",
        clientId: "c3",
        clientName: "Client C",
        totalAmount: 3000000,
        paidAmount: 0,
        dueDate: "2026-12-20",
        status: "SENT",
      },
    ];

    const matches = reconcileTransactionsAgainstInvoices(parsed.rows, openInvoices);
    expect(matches[0].reconciliationStatus).toBe("EXACT_MATCH");
    expect(matches[1].reconciliationStatus).toBe("PARTIAL_MATCH");
    expect(matches[1].discrepancyAmount).toBe(-2000000);
    expect(matches[2].reconciliationStatus).toBe("OVERPAYMENT");
    expect(matches[2].discrepancyAmount).toBe(500000);
    expect(matches[3].reconciliationStatus).toBe("UNMATCHED");
  });
});

describe("classifyFollowupTier and status", () => {
  it("classifies T-3, T+3, T+7 tiers and effective overdue status", () => {
    expect(
      classifyFollowupTier(
        { status: "SENT", dueDate: "2026-12-20", totalAmount: 1000, paidAmount: 0 },
        "2026-12-18"
      ).tier
    ).toBe("T_MINUS_3");

    expect(
      classifyFollowupTier(
        { status: "SENT", dueDate: "2026-12-15", totalAmount: 1000, paidAmount: 0 },
        "2026-12-18"
      ).tier
    ).toBe("T_PLUS_3");

    expect(
      classifyFollowupTier(
        { status: "SENT", dueDate: "2026-12-10", totalAmount: 1000, paidAmount: 0 },
        "2026-12-18"
      ).tier
    ).toBe("T_PLUS_7");

    expect(
      computeInvoiceEffectiveStatus(
        { status: "SENT", dueDate: "2026-12-10", totalAmount: 1000, paidAmount: 0 },
        "2026-12-18"
      )
    ).toBe("OVERDUE");

    expect(formatInvoiceNumber("INV/TS", 7, 2026)).toBe("INV/TS/2026/007");
  });
});

describe("generateInvoicePdf", () => {
  it("produces valid PDF bytes starting with %PDF-", async () => {
    const bytes = await generateInvoicePdf({
      profile: {
        businessName: "Test Studio",
        email: "owner@example.test",
        bankName: "Bank A",
        bankAccountNumber: "12345678",
        bankAccountHolder: "Owner Name",
      },
      client: {
        companyName: "Client A",
        picName: "PIC A",
        billingEmail: "billing@example.test",
      },
      project: { title: "Project One" },
      milestone: { name: "DP", percentage: 50 },
      items: [
        {
          name: "Item 1",
          quantity: 1,
          unit: "package",
          unitPrice: 2000000,
          lineTotal: 2000000,
        },
      ],
      invoice: {
        invoiceNumber: "INV/2026/001",
        subtotalAmount: 1000000,
        taxAmount: 110000,
        totalAmount: 1110000,
        paidAmount: 0,
        dueDate: "2026-12-30",
        status: "SENT",
        paymentLinkUrl: "http://localhost:3000/pay/123",
        createdAt: "2026-12-18T00:00:00.000Z",
      },
    });

    const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
    expect(header).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
  });
});

describe("inferMimeType and multi-file parser fallback", () => {
  it("infers MIME types from file extension when declared type is empty or octet-stream", () => {
    expect(inferMimeType("doc.pdf", "")).toBe("application/pdf");
    expect(inferMimeType("shot.PNG", "application/octet-stream")).toBe("image/png");
    expect(inferMimeType("photo.jpg", "")).toBe("image/jpeg");
    expect(inferMimeType("pic.jpeg", "image/jpg")).toBe("image/jpeg");
    expect(inferMimeType("rab.webp", "application/octet-stream")).toBe("image/webp");
    expect(inferMimeType("notes.txt", "")).toBe("text/plain");
    expect(inferMimeType("bank.csv", "")).toBe("text/csv");
  });

  it("merges multiple TXT files in local fallback while preserving raw mismatches and vendor candidate", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const partA = Buffer.from(
        [
          "Vendor: Studio A",
          "Vendor Email: owner@studioa.test",
          "Bank: Bank A",
          "Account Number: 12345678",
          "Account Holder: Studio A",
          "Client: Client A",
          "PIC: Person A",
          "Project: Combined Build",
        ].join("\n"),
        "utf8"
      );
      const partB = Buffer.from(
        [
          "- Item 1: 1 x Rp 5.000.000 = Rp 5.000.000",
          "- Item 2: 1 x Rp 5.000.000 = Rp 5.000.000",
          "Subtotal: Rp 9.000.000",
          "DP: 40% due 2027-02-01",
          "Final: 55% due 2027-03-01",
        ].join("\n"),
        "utf8"
      );

      const res = await extractStructuredProjectFromDocument({
        files: [
          { fileName: "contract.txt", mimeType: "text/plain", buffer: partA },
          { fileName: "rab.txt", mimeType: "text/plain", buffer: partB },
        ],
      });

      expect(res.extractionMode).toBe("LOCAL_FALLBACK");
      expect(res.draft.sourceDocName).toBe("contract.txt, rab.txt");
      expect(res.draft.client.companyName).toBe("Client A");
      expect(res.draft.statedSubtotal).toBe(9000000);
      expect(res.draft.items).toHaveLength(2);
      expect(res.draft.milestones).toHaveLength(2);
      expect(res.draft.businessProfileCandidate?.businessName).toBe("Studio A");
      expect(res.draft.rawExtractedText).toContain("contract.txt");
      expect(res.draft.rawExtractedText).toContain("rab.txt");

      const check = validateProjectAndBudget(res.draft, "2026-12-22");
      expect(check.valid).toBe(false);
      expect(check.errors.map((e) => e.code)).toContain("RAB_SUBTOTAL_MISMATCH");
      expect(check.errors.map((e) => e.code)).toContain("MILESTONE_PERCENTAGE_SUM");
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });
});

describe("Feature 2 PDF pagination and cancelled re-billing", () => {
  it("paginates invoices with 25 line items, zero tax, discount, and long payment URL", async () => {
    const items = Array.from({ length: 25 }, (_, i) => ({
      name: `Deliverable line item number ${i + 1} with extended description text`,
      quantity: 2,
      unit: "hours",
      unitPrice: 500000,
      lineTotal: 1000000,
    }));
    const bytes = await generateInvoicePdf({
      profile: {
        businessName: "Test Studio",
        email: "owner@example.test",
        bankName: "Bank A",
        bankAccountNumber: "12345678",
        bankAccountHolder: "Owner Name",
        address: "123 Long Office Street, Suite 4B, City Center",
      },
      client: {
        companyName: "Client A",
        picName: "PIC A",
        billingEmail: "billing@example.test",
        phone: "081234567890",
        address: "456 Client Avenue, Building C",
      },
      project: { title: "Long Scope Project", discountAmount: 1000000, taxRatePercent: 0 },
      milestone: { name: "DP", percentage: 50 },
      items,
      invoice: {
        invoiceNumber: "INV/2026/009",
        subtotalAmount: 12000000,
        taxAmount: 0,
        totalAmount: 12000000,
        paidAmount: 0,
        dueDate: "2027-02-15",
        status: "SENT",
        paymentLinkUrl:
          "https://example.test/pay/very-long-identifier-segment-1234567890-abcdef-1234567890-abcdef-extra",
        createdAt: "2026-12-22T00:00:00.000Z",
      },
    });
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("allows re-billing a milestone when the prior invoice is CANCELLED", () => {
    const res = validateInvoiceCreation("ms-1", [
      { id: "inv-1", milestoneId: "ms-1", status: "CANCELLED", invoiceNumber: "INV/2026/001" },
    ]);
    expect(res.valid).toBe(true);
  });

  it("parses semicolon CSV, skips debit rows, and builds stable dedupe fingerprints", () => {
    const csv = [
      "date;sender_name;description;amount;type;reference",
      "2026-12-22;Client A;Transfer INV/2026/001;5.000.000;CR;REF-100",
      "2026-12-22;Vendor X;Hosting expense;250.000;DB;REF-101",
      "2026-12-22;Bank;Fee adjustment;-15000;CR;REF-102",
    ].join("\n");

    const parsed = parseBankCsv(csv);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].amount).toBe(5000000);
    expect(parsed.errors.length).toBe(2);
    expect(buildTxFingerprint(parsed.rows[0])).toBe(
      buildTxFingerprint({ externalRef: " ref-100 ", transactionDate: "2026-12-22", amount: 5000000 })
    );
  });
});

describe("Feature 4 tiered follow-up helpers", () => {
  it("builds EN and ID templates with bank details, PDF link, and payment link without em dashes", () => {
    const base = {
      tier: "T_PLUS_7" as const,
      invoiceNumber: "INV/2026/010",
      clientName: "Client A",
      picName: "PIC A",
      balanceDue: 2500000,
      dueDate: "2026-12-10",
      paymentLinkUrl: "https://example.test/pay/inv-10",
      pdfUrl: "https://example.test/api/invoices/inv-10/pdf",
      businessName: "Studio A",
      bankName: "Bank A",
      bankAccountNumber: "1234567890",
      bankAccountHolder: "Studio A",
    };

    const en = buildFollowupTemplate({ ...base, language: "EN" });
    const id = buildFollowupTemplate({ ...base, language: "ID" });

    expect(en.subject).toContain("Urgent Escalation");
    expect(en.body).toContain("Bank A - 1234567890");
    expect(en.body).toContain(base.pdfUrl);
    expect(en.body).toContain(base.paymentLinkUrl);
    expect(en.body).not.toContain("\u2014");

    expect(id.subject).toContain("Eskalasi Tagihan");
    expect(id.body).toContain("Yth. PIC A");
    expect(id.body).toContain("a.n. Studio A");
    expect(id.body).toContain(base.pdfUrl);
    expect(id.body).toContain(base.paymentLinkUrl);
    expect(id.body).not.toContain("\u2014");

    expect(detectFollowupLanguage("Tolong kirim pengingat tagihan")).toBe("ID");
    expect(detectFollowupLanguage("Draft reminders in Bahasa Indonesia")).toBe("ID");
    expect(detectFollowupLanguage("Scan overdue invoices")).toBe("EN");
  });

  it("detects 24h duplicates and blocks PAID/CANCELLED/zero-balance targets", () => {
    const nowMs = Date.parse("2026-12-22T12:00:00.000Z");
    const comms = [
      { invoiceId: "inv-1", tier: "T_PLUS_3", sentAt: "2026-12-22T06:00:00.000Z" },
      { invoiceId: "inv-1", tier: "T_PLUS_7", sentAt: "2026-12-20T06:00:00.000Z" },
    ];
    expect(findRecentDuplicateFollowup(comms, "inv-1", "T_PLUS_3", nowMs)?.sentAt).toBe(
      "2026-12-22T06:00:00.000Z"
    );
    expect(findRecentDuplicateFollowup(comms, "inv-1", "T_PLUS_7", nowMs)).toBeNull();
    expect(findRecentDuplicateFollowup(comms, "inv-2", "T_PLUS_3", nowMs)).toBeNull();

    expect(
      validateFollowupTarget({
        invoiceNumber: "INV/2026/001",
        status: "PAID",
        totalAmount: 1000,
        paidAmount: 1000,
      }).valid
    ).toBe(false);
    expect(
      validateFollowupTarget({
        invoiceNumber: "INV/2026/002",
        status: "CANCELLED",
        totalAmount: 1000,
        paidAmount: 0,
      }).valid
    ).toBe(false);
    expect(
      validateFollowupTarget({
        invoiceNumber: "INV/2026/003",
        status: "PARTIAL",
        totalAmount: 1000,
        paidAmount: 1000,
      }).valid
    ).toBe(false);
    expect(
      validateFollowupTarget({
        invoiceNumber: "INV/2026/004",
        status: "OVERDUE",
        totalAmount: 1000,
        paidAmount: 250,
      }).valid
    ).toBe(true);

    expect(isValidFollowupTier("T_PLUS_7")).toBe(true);
    expect(isValidFollowupTier("INVALID")).toBe(false);
    expect(isValidEmail("ap@example.test")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);
  });
});

describe("Feature 5 trace and run helpers", () => {
  it("validates UUID clientRunIds and extracts fallback reasons cleanly", () => {
    expect(isValidRunUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(isValidRunUuid("bad-run-id")).toBe(false);
    expect(isValidRunUuid("")).toBe(false);

    expect(getFallbackNoticeReason([], "GEMINI_LIVE")).toBeNull();
    expect(getFallbackNoticeReason([], "LOCAL_FALLBACK")).toContain("not configured");
    expect(
      getFallbackNoticeReason(
        [
          {
            stepType: "THOUGHT",
            title: "Switched to deterministic local orchestrator",
            outputJson: { reason: "429 quota exceeded \u2014 retry later" },
          },
        ],
        "LOCAL_FALLBACK"
      )
    ).toBe("429 quota exceeded - retry later");
  });

  it("extracts already-drafted gate IDs strictly by gateType", () => {
    const ids = extractDraftedGateIds(
      [
        { gateType: "ISSUE_AND_SEND_INVOICE", payloadJson: { milestoneId: "ms-1" } },
        { gateType: "SEND_FOLLOWUP", payloadJson: { invoiceId: "inv-1", milestoneId: "ms-2" } },
        { gateType: "ISSUE_AND_SEND_INVOICE", payloadJson: { milestoneId: "" } },
      ],
      "ISSUE_AND_SEND_INVOICE",
      "milestoneId"
    );
    expect([...ids]).toEqual(["ms-1"]);
  });
});
