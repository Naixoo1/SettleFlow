import type { Metadata } from "next";
import "./globals.css";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

const baseUrl = (
  process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000"
).replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: `${APP_NAME} | Quote-to-Cash Billing Copilot`,
  description: APP_TAGLINE,
  openGraph: {
    title: `${APP_NAME} | Quote-to-Cash Billing Copilot`,
    description: APP_TAGLINE,
    type: "website",
    siteName: APP_NAME,
  },
  twitter: {
    card: "summary_large_image",
    title: `${APP_NAME} | Quote-to-Cash Billing Copilot`,
    description: APP_TAGLINE,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: APP_NAME,
    description: APP_TAGLINE,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: baseUrl,
  };

  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--sf-bg)] text-[var(--sf-ink)]">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
