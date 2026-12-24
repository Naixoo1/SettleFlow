import { ImageResponse } from "next/og";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

export const alt = `${APP_NAME} - Quote-to-Cash Billing Copilot`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#0b1f3a",
          color: "#faf7f2",
          padding: "72px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 12,
              background: "#f2741f",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 26,
              fontWeight: 700,
              color: "#0b1f3a",
            }}
          >
            SF
          </div>
          <span style={{ fontSize: 32, fontWeight: 600 }}>{APP_NAME}</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.12 }}>
            Quote-to-cash billing copilot for service SMEs
          </div>
          <div style={{ fontSize: 26, color: "#cbd5e1", maxWidth: 920 }}>
            {APP_TAGLINE}
          </div>
        </div>

        <div style={{ fontSize: 20, color: "#cbd5e1" }}>
          Contract Extraction | PDF Invoices | Bank Reconciliation | Human Approval Gates
        </div>
      </div>
    ),
    { ...size }
  );
}
