import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = { title: "Invoices | SettleFlow" };

export default function InvoicesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
