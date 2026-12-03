/**
 * Application store singleton + action layer.
 * All mutations flow through `store.commit` (undoable document edits) or
 * `store.patch` (settings / status). Components never mutate state directly.
 */

import { Store } from "./store";
import {
  SCHEMA_VERSION,
  emptyQuotation,
  migrateQuotation,
  refreshQuotationDateIfAuto,
  type AppState,
  type Quotation,
  type TextAlignment,
  type TextFontSize,
} from "./quotation";
import { mergeCompany } from "../config/companyMerge";
import { LocalStorageQuotationRepository } from "../storage/localStorageRepository";
import { uid, localISODate, displayDate } from "../utils/id";

export const repo = new LocalStorageQuotationRepository();

function cloneQuotation(q: Quotation): Quotation {
  return JSON.parse(JSON.stringify(q)) as Quotation;
}

function initialCompany() {
  if (typeof window !== "undefined") {
    const injectedCompany = (window as unknown as { __FATHY_PRINT_COMPANY__?: Record<string, unknown> })
      .__FATHY_PRINT_COMPANY__;
    if (injectedCompany && typeof injectedCompany === "object") {
      return mergeCompany(injectedCompany);
    }
  }
  return mergeCompany(repo.getCompanyOverrides());
}

function initialQuotation(): Quotation {
  if (typeof window !== "undefined") {
    const injected = (window as unknown as { __FATHY_PRINT_QUOTATION__?: unknown })
      .__FATHY_PRINT_QUOTATION__;
    if (injected) {
      const migrated = migrateQuotation(injected);
      if (migrated) return migrated;
    }
  }
  const draft = repo.getDraft();
  if (draft) return refreshQuotationDateIfAuto(draft);
  return makeFreshQuotation();
}

function makeFreshQuotation(): Quotation {
  const company = initialCompany();
  const now = new Date();
  const q: Quotation = {
    ...emptyQuotation(),
    id: uid("q"),
    number: repo.nextQuotationNumber(now.getFullYear()),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    date: displayDate(now),
    dateManual: false,
    items: [{ id: uid("it"), name: "", qty: 1, price: 0 }],
    notes: company.defaultNotes.map((text) => ({ id: uid("n"), text })),
    approver: company.defaultApprover,
    thankYou: company.thankYou,
  };
  return q;
}

const initialState: AppState = {
  quotation: initialQuotation(),
  company: initialCompany(),
  saveStatus: "idle",
};

export const store = new Store<AppState, Quotation>(initialState, "quotation", cloneQuotation);

/** Number for the current calendar year. */
export function currentYear(): number {
  return new Date().getFullYear();
}

/** File name for the exported PDF. */
export function quotationFileName(q: Quotation): string {
  const client = q.client.trim();
  const date = localISODate();
  return client ? `عرض سعر - ${client} - ${date}.pdf` : `عرض سعر - ${date}.pdf`;
}

export interface SheetActions {
  setClient(value: string): void;
  setDate(value: string): void;
  syncTodayDate(force?: boolean): boolean;
  setAttention(value: string): void;
  addAttention(): void;
  removeAttention(): void;
  setApprover(value: string): void;
  setThankYou(value: string): void;
  setItemName(id: string, value: string): void;
  setItemAlign(id: string, align: TextAlignment): void;
  setItemFontSize(id: string, fontSize: TextFontSize): void;
  setItemBold(id: string, bold: boolean): void;
  toggleItemBold(id: string): void;
  setItemQty(id: string, value: number): void;
  setItemPrice(id: string, value: number): void;
  addItem(): void;
  deleteItem(id: string): void;
  moveItem(fromIndex: number, toIndex: number): void;
  setNoteText(id: string, value: string): void;
  addNote(): void;
  deleteNote(id: string): void;
  setOption<K extends keyof Quotation["options"]>(key: K, value: Quotation["options"][K]): void;
  undo(): void;
  redo(): void;
  newQuotation(): void;
  duplicateQuotation(): void;
  clearQuotation(): void;
  loadQuotation(q: Quotation): void;
  rememberItemName(name: string): void;
}

export const actions: SheetActions = {
  setClient(value) {
    store.commit((d) => void (d.client = value), { field: "client" });
  },
  setDate(value) {
    const today = displayDate(new Date());
    const trimmed = value.trim();
    store.commit(
      (d) => {
        d.date = value;
        d.dateManual = trimmed !== "" && trimmed !== today;
      },
      { field: "date" },
    );
  },
  syncTodayDate(force = false) {
    const current = store.get().quotation;
    const today = displayDate(new Date());
    if (force) {
      if (current.date === today && current.dateManual === false) return false;
      store.commit(
        (d) => {
          d.date = today;
          d.dateManual = false;
        },
        { silent: true },
      );
      return true;
    }
    const updated = refreshQuotationDateIfAuto(current);
    if (updated === current) return false;
    store.commit(
      (d) => {
        d.date = updated.date;
        d.dateManual = updated.dateManual;
      },
      { silent: true },
    );
    return true;
  },
  setAttention(value) {
    store.commit((d) => void (d.attention = value), { field: "attention" });
  },
  addAttention() {
    store.commit((d) => void (d.attention = ""), { clearsRedo: true });
  },
  removeAttention() {
    store.commit((d) => void (delete d.attention), { clearsRedo: true });
  },
  setApprover(value) {
    store.commit((d) => void (d.approver = value), { field: "approver" });
  },
  setThankYou(value) {
    store.commit((d) => void (d.thankYou = value), { field: "thankYou" });
  },
  setItemName(id, value) {
    store.commit(
      (d) => {
        const item = d.items.find((i) => i.id === id);
        if (item) item.name = value;
      },
      { field: `item-${id}-name` },
    );
  },
  setItemAlign(id, align) {
    store.commit(
      (d) => {
        const item = d.items.find((i) => i.id === id);
        if (item) item.align = align;
      },
      { field: `item-${id}-align` },
    );
  },
  setItemFontSize(id, fontSize) {
    store.commit(
      (d) => {
        const item = d.items.find((i) => i.id === id);
        if (item) item.fontSize = fontSize;
      },
      { field: `item-${id}-fontSize` },
    );
  },
  setItemBold(id, bold) {
    store.commit(
      (d) => {
        const item = d.items.find((i) => i.id === id);
        if (item) item.bold = bold;
      },
      { field: `item-${id}-bold` },
    );
  },
  toggleItemBold(id) {
    store.commit(
      (d) => {
        const item = d.items.find((i) => i.id === id);
        if (item) item.bold = !item.bold;
      },
      { field: `item-${id}-bold` },
    );
  },
  setItemQty(id, value) {
    store.commit(
      (d) => {
        const item = d.items.find((i) => i.id === id);
        if (item) item.qty = value;
      },
      { field: `item-${id}-qty` },
    );
  },
  setItemPrice(id, value) {
    store.commit(
      (d) => {
        const item = d.items.find((i) => i.id === id);
        if (item) item.price = value;
      },
      { field: `item-${id}-price` },
    );
  },
  addItem() {
    store.commit(
      (d) => {
        d.items.push({ id: uid("it"), name: "", qty: 1, price: 0 });
      },
      { clearsRedo: true },
    );
  },
  deleteItem(id) {
    store.commit(
      (d) => {
        d.items = d.items.filter((i) => i.id !== id);
        // The sheet always keeps at least one editable row.
        if (d.items.length === 0) d.items.push({ id: uid("it"), name: "", qty: 1, price: 0 });
      },
      { clearsRedo: true },
    );
  },
  moveItem(fromIndex, toIndex) {
    if (fromIndex === toIndex) return;
    store.commit(
      (d) => {
        const item = d.items[fromIndex];
        if (!item) return;
        d.items.splice(fromIndex, 1);
        d.items.splice(toIndex, 0, item);
      },
      { clearsRedo: true },
    );
  },
  setNoteText(id, value) {
    store.commit(
      (d) => {
        const note = d.notes.find((n) => n.id === id);
        if (note) note.text = value;
      },
      { field: `note-${id}` },
    );
  },
  addNote() {
    store.commit(
      (d) => {
        d.notes.push({ id: uid("no"), text: "" });
      },
      { clearsRedo: true },
    );
  },
  deleteNote(id) {
    store.commit(
      (d) => {
        d.notes = d.notes.filter((n) => n.id !== id);
      },
      { clearsRedo: true },
    );
  },
  setOption(key, value) {
    store.commit(
      (d) => {
        d.options[key] = value;
      },
      { field: `option-${key}` },
    );
  },
  undo() {
    store.undo();
  },
  redo() {
    store.redo();
  },
  newQuotation() {
    const q = makeFreshQuotation();
    store.replace({ ...store.get(), quotation: q });
  },
  duplicateQuotation() {
    const current = store.get().quotation;
    const now = new Date();
    const copy: Quotation = {
      ...cloneQuotation(current),
      id: uid("q"),
      number: repo.nextQuotationNumber(now.getFullYear()),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      date: displayDate(now),
      dateManual: false,
    };
    store.replace({ ...store.get(), quotation: copy });
  },
  clearQuotation() {
    const now = new Date();
    store.replace({
      ...store.get(),
      quotation: {
        ...makeFreshQuotation(),
        id: uid("q"),
        number: repo.nextQuotationNumber(now.getFullYear()),
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        date: displayDate(now),
        dateManual: false,
        client: "",
      },
    });
  },
  loadQuotation(q) {
    const today = displayDate(new Date());
    const trimmedDate = (q.date || "").trim();
    const isHistorical = Boolean(trimmedDate && trimmedDate !== today);
    const normalized: Quotation = {
      ...q,
      dateManual: typeof q.dateManual === "boolean" ? q.dateManual : isHistorical,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
    };
    store.replace({ ...store.get(), quotation: normalized });
  },
  rememberItemName(name) {
    repo.rememberItemName(name);
  },
};

/** Accessors for tests / tools. */
export function getQuotation(): Quotation {
  return store.get().quotation;
}
export function setQuotation(q: Quotation): void {
  store.replace({ ...store.get(), quotation: q });
}
export function duplicateQuotation(): Quotation {
  actions.duplicateQuotation();
  return store.get().quotation;
}
export function newQuotation(): Quotation {
  actions.newQuotation();
  return store.get().quotation;
}
