// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyQuotation,
  refreshQuotationDateIfAuto,
  shouldAutoUpdateDate,
  type Quotation,
} from "../src/state/quotation";
import { displayDate } from "../src/utils/id";

describe("Automatic Date Sync & Rollover", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("updates auto-managed quotation date when calendar day changes", () => {
    const yesterday = new Date(2026, 10, 30, 14, 0, 0);
    const today = new Date(2026, 11, 1, 9, 30, 0);

    const q: Quotation = {
      ...emptyQuotation(),
      id: "q_auto_1",
      createdAt: yesterday.toISOString(),
      updatedAt: yesterday.toISOString(),
      date: displayDate(yesterday),
      dateManual: false,
      client: "شركة النصر",
      items: [{ id: "it_1", name: "سير ناقل", qty: 2, price: 1500 }],
    };

    expect(shouldAutoUpdateDate(q)).toBe(true);
    const refreshed = refreshQuotationDateIfAuto(q, today);
    expect(refreshed.date).toBe(displayDate(today));
    expect(refreshed.dateManual).toBe(false);
  });

  it("auto-updates legacy drafts (dateManual undefined) whose date matches createdAt/updatedAt", () => {
    const oldDay = new Date(2026, 10, 20, 11, 0, 0);
    const laterEditDay = new Date(2026, 10, 22, 16, 0, 0);
    const today = new Date(2026, 11, 1, 10, 0, 0);

    const legacyDraft: Quotation = {
      ...emptyQuotation(),
      id: "q_legacy_1",
      createdAt: oldDay.toISOString(),
      updatedAt: laterEditDay.toISOString(),
      date: displayDate(oldDay),
      dateManual: undefined,
      client: "مصنع الأمل",
      items: [{ id: "it_1", name: "سير PU", qty: 1, price: 5000 }],
    };

    expect(shouldAutoUpdateDate(legacyDraft)).toBe(true);
    const refreshed = refreshQuotationDateIfAuto(legacyDraft, today);
    expect(refreshed.date).toBe(displayDate(today));
    expect(refreshed.dateManual).toBe(false);
  });

  it("auto-updates legacy blank drafts regardless of stored date", () => {
    const today = new Date(2026, 11, 1, 10, 0, 0);
    const blankDraft: Quotation = {
      ...emptyQuotation(),
      id: "q_blank_1",
      createdAt: "2026-10-01T10:00:00.000Z",
      updatedAt: "2026-10-02T10:00:00.000Z",
      date: "15/09/2026",
      dateManual: undefined,
      client: "",
      items: [{ id: "it_1", name: "", qty: 1, price: 0 }],
    };

    expect(shouldAutoUpdateDate(blankDraft)).toBe(true);
    const refreshed = refreshQuotationDateIfAuto(blankDraft, today);
    expect(refreshed.date).toBe(displayDate(today));
    expect(refreshed.dateManual).toBe(false);
  });

  it("preserves explicit manual date overrides (dateManual: true)", () => {
    const today = new Date(2026, 11, 1, 10, 0, 0);
    const manualQuote: Quotation = {
      ...emptyQuotation(),
      id: "q_manual_1",
      createdAt: "2026-11-30T10:00:00.000Z",
      updatedAt: "2026-11-30T10:00:00.000Z",
      date: "15/11/2026",
      dateManual: true,
      client: "شركة الشروق",
      items: [{ id: "it_1", name: "سير مطاط", qty: 1, price: 3000 }],
    };

    expect(shouldAutoUpdateDate(manualQuote)).toBe(false);
    const refreshed = refreshQuotationDateIfAuto(manualQuote, today);
    expect(refreshed).toBe(manualQuote);
    expect(refreshed.date).toBe("15/11/2026");
  });

  it("preserves legacy non-blank quotes whose date differs from both createdAt and updatedAt", () => {
    const today = new Date(2026, 11, 1, 10, 0, 0);
    const historicalQuote: Quotation = {
      ...emptyQuotation(),
      id: "q_hist_1",
      createdAt: "2026-11-28T10:00:00.000Z",
      updatedAt: "2026-11-28T10:00:00.000Z",
      date: "10/11/2026",
      dateManual: undefined,
      client: "شركة النيل",
      items: [{ id: "it_1", name: "سير 3 طبقات", qty: 2, price: 2000 }],
    };

    expect(shouldAutoUpdateDate(historicalQuote)).toBe(false);
    const refreshed = refreshQuotationDateIfAuto(historicalQuote, today);
    expect(refreshed.date).toBe("10/11/2026");
  });

  it("initializes from stale localStorage draft with today's date and updates on midnight rollover", async () => {
    vi.useFakeTimers();
    const day1 = new Date(2026, 10, 29, 12, 0, 0);
    vi.setSystemTime(day1);

    const staleDraft: Quotation = {
      ...emptyQuotation(),
      id: "q_stale_ls",
      number: "SB-2026-0100",
      createdAt: day1.toISOString(),
      updatedAt: day1.toISOString(),
      date: "29/11/2026",
      client: "شركة الدلتا",
      items: [{ id: "it_1", name: "سير تفلون", qty: 1, price: 4500 }],
    };
    localStorage.setItem("sb.draft.v1", JSON.stringify(staleDraft));

    // Advance system clock to two days later before loading store/actions
    const day3 = new Date(2026, 11, 1, 9, 15, 0);
    vi.setSystemTime(day3);

    vi.resetModules();
    const { actions, getQuotation } = await import("../src/state/actions");

    expect(getQuotation().date).toBe("01/12/2026");
    expect(getQuotation().dateManual).toBe(false);

    // Simulate leaving the tab open overnight until next day
    const day4 = new Date(2026, 11, 2, 8, 0, 0);
    vi.setSystemTime(day4);
    expect(actions.syncTodayDate()).toBe(true);
    expect(getQuotation().date).toBe("02/12/2026");

    // Manual edit locks the date against auto-rollover
    actions.setDate("15/11/2026");
    expect(getQuotation().dateManual).toBe(true);
    const day5 = new Date(2026, 11, 3, 8, 0, 0);
    vi.setSystemTime(day5);
    expect(actions.syncTodayDate()).toBe(false);
    expect(getQuotation().date).toBe("15/11/2026");

    // Clearing or setting back to today re-enables auto-sync
    actions.setDate("");
    expect(actions.syncTodayDate(true)).toBe(true);
    expect(getQuotation().date).toBe("03/12/2026");
    expect(getQuotation().dateManual).toBe(false);
  });
});
