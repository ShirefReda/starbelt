import type { CompanyConfig } from "../config/company";
import type { Quotation } from "../state/quotation";

/**
 * Detect mobile browsers (iPhone/iPad/Android) or standalone PWA windows where
 * hidden-iframe `window.print()` either fails silently, drops SVG/Arabic fonts,
 * or falls back to lower-quality html2canvas rasterization.
 */
export function isMobileOrStandaloneDevice(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isIpadDesktopUA = ua.includes("MacIntel") && (navigator.maxTouchPoints ?? 0) > 1;
  const isStandalone =
    Boolean(window.matchMedia?.("(display-mode: standalone)").matches) ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);
  return isMobileUA || isIpadDesktopUA || isStandalone;
}

/**
 * Request a genuine vector A4 PDF (embedded Tajawal & Amiri Arabic fonts, shaped by
 * headless Chromium) from our backend `/api/fathy/render-pdf`.
 */
export async function renderServerVectorPdf(
  quotation: Quotation,
  company?: CompanyConfig,
): Promise<Blob> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 22_000);
  try {
    const res = await fetch("/api/fathy/render-pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/pdf" },
      body: JSON.stringify({ quotation, ...(company ? { company } : {}) }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Server PDF returned HTTP ${res.status}`);
    }
    const blob = await res.blob();
    if (blob.size < 1000) {
      throw new Error(`Server PDF too small (${blob.size} bytes)`);
    }
    const header = await blob.slice(0, 5).text();
    if (header !== "%PDF-") {
      throw new Error("Server response is not a valid PDF document");
    }
    return blob;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Trigger a clean browser download for a generated PDF Blob (works across iOS Safari,
 * Android Chrome, and Desktop). Keeps object URL alive long enough for iOS download sheet.
 */
export function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
}
