import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { actions, repo, store, quotationFileName } from "./state/actions";
import type { AppState, Quotation } from "./state/quotation";
import { migrateQuotation } from "./state/quotation";
import { S } from "./i18n/strings";
import { Toolbar } from "./components/Toolbar";
import { Sheet } from "./components/Sheet";
import { SettingsDialog } from "./components/SettingsDialog";
import { WhatsappDialog } from "./components/WhatsappDialog";
import { UpdatesDialog } from "./components/UpdatesDialog";
import { QuotationsHistoryDialog } from "./components/QuotationsHistoryDialog";
import { AiDraftDialog } from "./components/AiDraftDialog";
import { CURRENT_VERSION, markVersionAsSeen, shouldShowUpdatesPrompt } from "./config/version";
import { exportPdf } from "./pdf/exporter";
import { requestFocus } from "./state/focusBus";
import { mergeCompany } from "./config/companyMerge";
import { fetchQuotationById, saveQuotationToSupabase } from "./services/supabase";

type Toast = { id: number; msg: string; error?: boolean };

export function App() {
  const isHeadlessPrint = Boolean(
    typeof window !== "undefined" &&
      (window as unknown as { __FATHY_PRINT_QUOTATION__?: unknown }).__FATHY_PRINT_QUOTATION__,
  );
  const [state, setState] = useState<AppState>(() => store.get());
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState(!isHeadlessPrint);
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showAiDraft, setShowAiDraft] = useState(false);
  const [showWhatsapp, setShowWhatsapp] = useState(false);
  const [showUpdates, setShowUpdates] = useState(() => !isHeadlessPrint && shouldShowUpdatesPrompt());
  const [hasUnseenUpdate, setHasUnseenUpdate] = useState(() => !isHeadlessPrint && shouldShowUpdatesPrompt());
  const [confirmClear, setConfirmClear] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [showHint, setShowHint] = useState(() => !isHeadlessPrint && !localStorage.getItem("sb.hintSeen"));
  const workspaceRef = useRef<HTMLDivElement>(null);
  const toastId = useRef(0);

  // Subscribe to the store.
  useEffect(() => store.subscribe(setState), []);

  // ---- Auto-sync date across midnight / PC sleep-wake / tab focus ---------
  useEffect(() => {
    if (isHeadlessPrint) return;
    const syncDate = () => {
      actions.syncTodayDate();
    };
    syncDate();

    const onVisibility = () => {
      if (document.visibilityState === "visible") syncDate();
    };

    window.addEventListener("focus", syncDate);
    window.addEventListener("pageshow", syncDate);
    document.addEventListener("visibilitychange", onVisibility);
    const intervalId = window.setInterval(syncDate, 60_000);

    return () => {
      window.removeEventListener("focus", syncDate);
      window.removeEventListener("pageshow", syncDate);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(intervalId);
    };
  }, [isHeadlessPrint]);

  // ---- Autosave & Cloud Sync ----------------------------------------------
  const saveTimer = useRef<number | null>(null);
  const cloudSyncTimer = useRef<number | null>(null);
  useEffect(() => {
    if (isHeadlessPrint) return;
    store.patch({ saveStatus: "dirty" });
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const q = store.get().quotation;
      repo.saveDraft({ ...q, updatedAt: new Date().toISOString() });
      store.patch({ saveStatus: "saved" });
    }, 500);

    // Debounced cloud sync to Supabase (after typing pauses for 1.5s)
    if (cloudSyncTimer.current) window.clearTimeout(cloudSyncTimer.current);
    cloudSyncTimer.current = window.setTimeout(() => {
      const q = store.get().quotation;
      if (q.client?.trim()) {
        repo.saveQuotation(q);
        void saveQuotationToSupabase(q);
      }
    }, 1500);

    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      if (cloudSyncTimer.current) window.clearTimeout(cloudSyncTimer.current);
    };
  }, [state.quotation]);

  const pushToast = useCallback((msg: string, error = false) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, error }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  // ---- SmartCycle Deep-Link Loader (`/?quote=<id>` from Fathy AI WhatsApp links) ----
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const quoteId = params.get("quote")?.trim();
    if (!quoteId) return;

    let cancelled = false;
    (async () => {
      let found = await fetchQuotationById(quoteId);
      if (!found) {
        found = repo.listQuotations().find((x) => x.id === quoteId) || null;
      }
      if (cancelled) return;

      if (found) {
        actions.loadQuotation(found);
        repo.saveQuotation(found);
        pushToast(`تم فتح عرض السعر (${found.number || found.client}) من فتحي AI ✨`);
      } else {
        pushToast("تعذر العثور على عرض السعر المطلوب في السحابة", true);
      }

      // Clean `?quote=` from URL without reloading the page
      params.delete("quote");
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", cleanUrl);
    })();

    return () => {
      cancelled = true;
    };
  }, [pushToast]);

  // ---- Fit-to-width -------------------------------------------------------
  const computeFit = useCallback(() => {
    const el = workspaceRef.current;
    if (!el) return 1;
    const available = el.clientWidth - 48; // padding
    const pagePx = 210 * (96 / 25.4);
    return Math.min(1, Math.max(0.3, available / pagePx));
  }, []);

  useEffect(() => {
    const onResize = () => {
      if (fitMode) setZoom(computeFit());
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fitMode, computeFit]);

  // ---- PDF / print --------------------------------------------------------
  const runExport = useCallback(
    async (raster: boolean) => {
      if (!isHeadlessPrint && actions.syncTodayDate()) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      const { quotation: current, company } = store.get();
      if (current.client?.trim()) {
        repo.saveQuotation(current);
        void saveQuotationToSupabase(current);
      }
      setPdfBusy(true);
      try {
        const usedServerPdf = await exportPdf(
          current,
          {
            onStart: () => setPdfBusy(true),
            onDone: () => setPdfBusy(false),
            onError: (m) => {
              setPdfBusy(false);
              pushToast(`تعذر إنشاء PDF (${m})`, true);
            },
          },
          raster,
          company,
        );
        if (!raster) {
          pushToast(
            usedServerPdf
              ? "تم تحميل عرض السعر كملف PDF فائق الجودة 📄"
              : S.toasts.printInstructions,
          );
        }
      } catch {
        setPdfBusy(false);
      }
    },
    [pushToast],
  );

  const handleDownloadPdf = useCallback(() => void runExport(false), [runExport]);
  const handleDirectPdf = useCallback(() => void runExport(true), [runExport]);

  // ---- Keyboard shortcuts -------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "p") {
        e.preventDefault();
        void runExport(false);
      } else if (key === "s") {
        e.preventDefault();
        void runExport(false);
      } else if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        actions.undo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        actions.redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [runExport]);

  // ---- Actions ------------------------------------------------------------
  const handleAddItem = useCallback(() => {
    actions.addItem();
    const row = store.get().quotation.items.length - 1;
    requestFocus({ row, cell: "item" });
  }, []);

  const handleNew = useCallback(() => {
    const current = store.get().quotation;
    if (current.client?.trim()) {
      repo.saveQuotation(current);
      void saveQuotationToSupabase(current);
    }
    if (confirm(S.confirm.newQuotationMessage)) {
      actions.newQuotation();
      pushToast(S.confirm.newQuotationTitle);
    }
  }, [pushToast]);

  const handleClear = useCallback(() => setConfirmClear(true), []);

  const doClear = useCallback(() => {
    actions.clearQuotation();
    setConfirmClear(false);
  }, []);

  const handleSaveCompany = useCallback((company: AppState["company"]) => {
    store.patch({ company });
  }, []);

  const handleResetCompany = useCallback(() => {
    store.patch({ company: mergeCompany({}) });
  }, []);

  const handleImportQuotation = useCallback((q: Quotation) => {
    const migrated = migrateQuotation(q);
    if (migrated) actions.loadQuotation(migrated);
  }, []);

  const dismissHint = useCallback(() => {
    setShowHint(false);
    localStorage.setItem("sb.hintSeen", "1");
  }, []);

  const handleCloseUpdates = useCallback(() => {
    markVersionAsSeen(CURRENT_VERSION);
    setShowUpdates(false);
    setHasUnseenUpdate(false);
  }, []);

  const handleOpenUpdates = useCallback(() => {
    setShowUpdates(true);
  }, []);

  const fileName = useMemo(() => quotationFileName(state.quotation), [state.quotation]);

  return (
    <>
      <div id="app-chrome">
        <Toolbar
          state={state}
          canUndo={store.canUndo}
          canRedo={store.canRedo}
          zoom={zoom}
          hasUnseenUpdate={hasUnseenUpdate}
          onShowUpdates={handleOpenUpdates}
          onShowHistory={() => setShowHistory(true)}
          onShowAiDraft={() => setShowAiDraft(true)}
          onNew={handleNew}
          onAddItem={handleAddItem}
          onDownloadPdf={handleDownloadPdf}
          onSendWhatsapp={() => {
            if (!isHeadlessPrint) actions.syncTodayDate();
            setShowWhatsapp(true);
          }}
          onPrint={handleDownloadPdf}
          onSettings={() => setShowSettings(true)}
          onClear={handleClear}
          onUndo={() => actions.undo()}
          onRedo={() => actions.redo()}
          onZoomIn={() => {
            setFitMode(false);
            setZoom((z) => Math.min(2, Math.round((z + 0.1) * 100) / 100));
          }}
          onZoomOut={() => {
            setFitMode(false);
            setZoom((z) => Math.max(0.3, Math.round((z - 0.1) * 100) / 100));
          }}
          onFit={() => {
            setFitMode(true);
            setZoom(computeFit());
          }}
        />
      </div>

      <main class="workspace" ref={workspaceRef} aria-label={S.a11y.mainContent}>
        <Sheet state={state} zoom={zoom} />
      </main>

      {showHint && (
        <div class="empty-hint" role="status">
          <span class="empty-hint__icon">؟</span>
          <span>
            اكتب مباشرة على الورقة. اضغط <b>Enter</b> في آخر خانة لإضافة سطر جديد، و<b>Ctrl+S</b>{" "}
            لتحميل PDF.
          </span>
          <button class="empty-hint__close" onClick={dismissHint} aria-label="إغلاق">
            ×
          </button>
        </div>
      )}

      <div class="toasts" aria-live="polite">
        {toasts.map((tst) => (
          <div key={tst.id} class={`toast${tst.error ? " toast--error" : ""}`}>
            {tst.msg}
          </div>
        ))}
      </div>

      {pdfBusy && (
        <div class="pdf-overlay" role="alert" aria-busy="true">
          <div class="pdf-overlay__box">
            <div class="pdf-overlay__spinner" />
            <div style={{ fontWeight: 700 }}>{S.toasts.pdfReady}</div>
            <div style={{ marginTop: 8, fontSize: 13, opacity: 0.85 }}>{fileName}</div>
          </div>
        </div>
      )}

      {showSettings && (
        <SettingsDialog
          state={state}
          onClose={() => setShowSettings(false)}
          onSaveCompany={handleSaveCompany}
          onResetCompany={handleResetCompany}
          onImportQuotation={handleImportQuotation}
          onToast={pushToast}
          onShowUpdates={handleOpenUpdates}
        />
      )}

      {showHistory && (
        <QuotationsHistoryDialog
          onClose={() => setShowHistory(false)}
          onSelectQuotation={(q) => {
            actions.loadQuotation(q);
          }}
          onToast={pushToast}
        />
      )}

      {showAiDraft && (
        <AiDraftDialog
          onClose={() => setShowAiDraft(false)}
          onApplyQuotation={(q) => {
            actions.loadQuotation(q);
            repo.saveQuotation(q);
          }}
          onToast={pushToast}
        />
      )}

      {showWhatsapp && (
        <WhatsappDialog
          quotation={state.quotation}
          company={state.company}
          onClose={() => setShowWhatsapp(false)}
          onToast={pushToast}
        />
      )}

      {showUpdates && (
        <UpdatesDialog
          onClose={handleCloseUpdates}
          isFirstVisitAfterUpdate={hasUnseenUpdate}
        />
      )}

      {confirmClear && (
        <div class="overlay" role="dialog" aria-modal="true" onClick={() => setConfirmClear(false)}>
          <div class="dialog dialog--sm" onClick={(e) => e.stopPropagation()}>
            <div class="dialog__head">
              <h2 class="dialog__title">{S.confirm.clearTitle}</h2>
            </div>
            <div class="dialog__body">
              <p style={{ margin: 0 }}>{S.confirm.clearMessage}</p>
            </div>
            <div class="dialog__foot">
              <span class="spacer" />
              <button class="btn" onClick={() => setConfirmClear(false)}>
                {S.confirm.cancel}
              </button>
              <button class="btn btn--danger" onClick={doClear}>
                {S.confirm.confirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden direct-download entry point used by the toolbar fallback. */}
      <button
        type="button"
        class="visually-hidden"
        id="direct-pdf"
        onClick={handleDirectPdf}
        aria-hidden="true"
        tabIndex={-1}
      />
    </>
  );
}
