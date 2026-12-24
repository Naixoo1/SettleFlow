import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: "Client Invoice Portal | SettleFlow",
};

export default function ClientPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
