/**
 * Data model for quotations.
 * Designed so the upcoming features (history, reopen-and-edit, duplicate) fit
 * without reshaping: every quotation has an id, timestamps and a schemaVersion,
 * and options carry the document-level toggles.
 */

import type { CompanyConfig } from "../config/company";
import { displayDate } from "../utils/id";

export type TextAlignment = "right" | "center" | "left";
export type TextFontSize = "sm" | "md" | "lg";

export interface QuoteItem {
  id: string;
  name: string;
  qty: number;
  price: number;
  align?: TextAlignment;
  fontSize?: TextFontSize;
  bold?: boolean;
}

export interface QuoteNote {
  id: string;
  text: string;
}

export type DiscountType = "percent" | "fixed";

export interface QuoteOptions {
  /** Show auto quotation number + date near the title. */
  showNumberAndDate: boolean;
  /** VAT row (14%) under the totals. */
  showVat: boolean;
  vatRate: number; // percent, e.g. 14
  /** Discount row (percent or fixed amount). */
  showDiscount: boolean;
  discountType: DiscountType;
  discountPercent: number;
  discountValue: number;
  /** Tafqeet (amount in Arabic words) line. */
  showWords: boolean;
  /** Validity line, e.g. "هذا العرض ساري لمدة 30 يوم". */
  showValidity: boolean;
  validityDays: number;
  /** Watermark logo behind content. */
  showWatermark: boolean;
}

export interface Quotation {
  id: string;
  number: string;
  createdAt: string; // ISO date-time
  updatedAt: string; // ISO date-time
  date?: string; // formatted date string (DD/MM/YYYY)
  /** True when the user explicitly entered a custom date; false/unset auto-syncs to today. */
  dateManual?: boolean;
  client: string;
  attention?: string;
  items: QuoteItem[];
  notes: QuoteNote[];
  approver: string;
  thankYou: string;
  options: QuoteOptions;
  schemaVersion: number;
}

export const SCHEMA_VERSION = 1;

export const defaultOptions: QuoteOptions = {
  showNumberAndDate: false,
  showVat: false,
  vatRate: 14,
  showDiscount: false,
  discountType: "percent",
  discountPercent: 10,
  discountValue: 0,
  showWords: false,
  showValidity: false,
  validityDays: 30,
  showWatermark: true,
};

export interface AppState {
  quotation: Quotation;
  company: CompanyConfig;
  /** Documents stored on disk (not part of the sheet). */
  saveStatus: "idle" | "dirty" | "saved";
}

export const emptyQuotation = (): Quotation => ({
  id: "",
  number: "",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  date: displayDate(new Date()),
  dateManual: false,
  client: "",
  items: [],
  notes: [],
  approver: "",
  thankYou: "",
  options: { ...defaultOptions },
  schemaVersion: SCHEMA_VERSION,
});

/**
 * Migrate a stored quotation object (any shape) to the current schema.
 * Returns null when the payload is unusable.
 */
export function migrateQuotation(raw: unknown): Quotation | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<Quotation>;
  if (typeof r.id !== "string") return null;

  const base = emptyQuotation();
  const options: QuoteOptions = { ...defaultOptions };
  if (r.options && typeof r.options === "object") {
    Object.assign(options, r.options);
    if (options.discountType !== "fixed" && options.discountType !== "percent") {
      options.discountType = "percent";
    }
    if (typeof options.discountPercent !== "number") {
      options.discountPercent = 10;
    }
    if (typeof options.discountValue !== "number") {
      options.discountValue = 0;
    }
  }

  return {
    ...base,
    id: r.id,
    number: typeof r.number === "string" ? r.number : "",
    createdAt: typeof r.createdAt === "string" ? r.createdAt : base.createdAt,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : base.updatedAt,
    date:
      typeof r.date === "string" && r.date.trim()
        ? r.date
        : r.createdAt
          ? safeDisplayDate(r.createdAt) ?? base.date
          : base.date,
    dateManual: typeof r.dateManual === "boolean" ? r.dateManual : undefined,
    client: typeof r.client === "string" ? r.client : "",
    attention: typeof r.attention === "string" ? r.attention : undefined,
    items: Array.isArray(r.items) ? r.items.filter(isQuoteItem) : [],
    notes: Array.isArray(r.notes) ? r.notes.filter(isQuoteNote) : [],
    approver: typeof r.approver === "string" ? r.approver : "",
    thankYou: typeof r.thankYou === "string" ? r.thankYou : "",
    options,
    schemaVersion: SCHEMA_VERSION,
  };
}

/** Returns true when a quotation has no client, attention, or item content. */
export function isBlankQuotation(q: Quotation): boolean {
  if (q.client.trim() || (q.attention && q.attention.trim())) return false;
  return q.items.every((it) => !it.name.trim());
}

/** Safely formats an ISO timestamp as DD/MM/YYYY in local time, or null if invalid. */
function safeDisplayDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return displayDate(d);
}

/**
 * Determines whether a quotation's date should automatically track today's date.
 * - Explicit manual overrides (`dateManual === true`) are preserved.
 * - Quotes with `dateManual === false` always track today's date.
 * - Legacy drafts (`dateManual === undefined`) auto-update when blank, missing a date,
 *   or when their stored `date` matches their `createdAt`/`updatedAt` date.
 */
export function shouldAutoUpdateDate(q: Quotation): boolean {
  if (q.dateManual === true) return false;
  if (q.dateManual === false) return true;
  const current = (q.date || "").trim();
  if (!current) return true;
  if (isBlankQuotation(q)) return true;
  const createdDisplay = safeDisplayDate(q.createdAt);
  const updatedDisplay = safeDisplayDate(q.updatedAt);
  return current === createdDisplay || current === updatedDisplay;
}

/**
 * Returns a copy of `q` with `date` updated to `now` if `shouldAutoUpdateDate(q)` is true
 * and the date is stale. Otherwise returns `q` unchanged.
 */
export function refreshQuotationDateIfAuto(q: Quotation, now: Date = new Date()): Quotation {
  if (!shouldAutoUpdateDate(q)) return q;
  const today = displayDate(now);
  if (q.date === today && q.dateManual === false) return q;
  return {
    ...q,
    date: today,
    dateManual: false,
  };
}

function isQuoteItem(v: unknown): v is QuoteItem {
  if (!v || typeof v !== "object") return false;
  const o = v as Partial<QuoteItem>;
  return typeof o.id === "string" && typeof o.name === "string";
}

function isQuoteNote(v: unknown): v is QuoteNote {
  if (!v || typeof v !== "object") return false;
  const o = v as Partial<QuoteNote>;
  return typeof o.id === "string" && typeof o.text === "string";
}
