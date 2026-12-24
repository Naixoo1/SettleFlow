import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const APP_NAME = "SettleFlow";
export const APP_TAGLINE =
  "Quote-to-cash administration and billing copilot for service SMEs and freelancers";
export const DEFAULT_INVOICE_PREFIX = "INV";
export const DEFAULT_TAX_RATE = 11;

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatIDR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "-";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export function todayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}
