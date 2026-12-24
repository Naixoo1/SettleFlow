export type PaymentProviderMode = "MIDTRANS" | "XENDIT" | "SIMULATOR";

export function getPaymentIntegrationStatus(): {
  mode: PaymentProviderMode;
  label: string;
} {
  if (process.env.MIDTRANS_SERVER_KEY?.trim()) {
    return { mode: "MIDTRANS", label: "Midtrans Sandbox API" };
  }
  if (process.env.XENDIT_SECRET_KEY?.trim()) {
    return { mode: "XENDIT", label: "Xendit Sandbox API" };
  }
  return { mode: "SIMULATOR", label: "Built-in Checkout Simulator" };
}

export async function createPaymentLink(input: {
  invoiceId: string;
  invoiceNumber: string;
  amount: number;
  clientName: string;
  clientEmail: string;
  description: string;
  baseUrl: string;
}): Promise<{
  provider: PaymentProviderMode;
  externalId: string;
  paymentLinkUrl: string;
  warning?: string;
}> {
  const cleanBase = input.baseUrl.replace(/\/+$/, "");
  const fallbackUrl = `${cleanBase}/pay/${input.invoiceId}`;

  const midtransKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (midtransKey) {
    try {
      const auth = Buffer.from(`${midtransKey}:`).toString("base64");
      const orderId = `${input.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "-")}-${input.invoiceId.slice(0, 8)}-${Date.now()}`;
      const res = await fetch("https://api.sandbox.midtrans.com/v1/payment-links", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: orderId,
            gross_amount: Math.max(1000, Math.round(input.amount)),
          },
          customer_details: {
            first_name: input.clientName,
            email: input.clientEmail,
          },
          usage_limit: 1,
          title: input.description.slice(0, 50),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { payment_url?: string; order_id?: string };
        if (data.payment_url) {
          return {
            provider: "MIDTRANS",
            externalId: data.order_id || orderId,
            paymentLinkUrl: data.payment_url,
          };
        }
      }
      return {
        provider: "SIMULATOR",
        externalId: `sim_${input.invoiceId}`,
        paymentLinkUrl: fallbackUrl,
        warning: `Midtrans Sandbox returned HTTP ${res.status}; fell back to Checkout Simulator.`,
      };
    } catch (error) {
      return {
        provider: "SIMULATOR",
        externalId: `sim_${input.invoiceId}`,
        paymentLinkUrl: fallbackUrl,
        warning: `Midtrans request failed (${error instanceof Error ? error.message : "network error"}); fell back to Checkout Simulator.`,
      };
    }
  }

  const xenditKey = process.env.XENDIT_SECRET_KEY?.trim();
  if (xenditKey) {
    try {
      const auth = Buffer.from(`${xenditKey}:`).toString("base64");
      const externalId = `${input.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "-")}-${input.invoiceId.slice(0, 8)}-${Date.now()}`;
      const res = await fetch("https://api.xendit.co/v2/invoices", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          external_id: externalId,
          amount: Math.max(1000, Math.round(input.amount)),
          payer_email: input.clientEmail,
          description: input.description,
          currency: "IDR",
          success_redirect_url: fallbackUrl,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { invoice_url?: string; id?: string };
        if (data.invoice_url) {
          return {
            provider: "XENDIT",
            externalId: data.id || externalId,
            paymentLinkUrl: data.invoice_url,
          };
        }
      }
      return {
        provider: "SIMULATOR",
        externalId: `sim_${input.invoiceId}`,
        paymentLinkUrl: fallbackUrl,
        warning: `Xendit Sandbox returned HTTP ${res.status}; fell back to Checkout Simulator.`,
      };
    } catch (error) {
      return {
        provider: "SIMULATOR",
        externalId: `sim_${input.invoiceId}`,
        paymentLinkUrl: fallbackUrl,
        warning: `Xendit request failed (${error instanceof Error ? error.message : "network error"}); fell back to Checkout Simulator.`,
      };
    }
  }

  return {
    provider: "SIMULATOR",
    externalId: `sim_${input.invoiceId}`,
    paymentLinkUrl: fallbackUrl,
  };
}
