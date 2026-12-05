"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, HelpCircle, Trash2, X } from "lucide-react";

export type AppDialogOptions = {
  kind: "alert" | "confirm";
  title?: string;
  message: string;
  itemName?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "default" | "warning";
};

type QueuedDialog = AppDialogOptions & {
  id: number;
  resolve: (accepted: boolean) => void;
};

let seq = 0;
let listener: ((entry: QueuedDialog) => void) | null = null;
const pendingBeforeMount: QueuedDialog[] = [];

function enqueueDialog(opts: AppDialogOptions): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const entry: QueuedDialog = { ...opts, id: ++seq, resolve };
    if (listener) {
      listener(entry);
    } else {
      pendingBeforeMount.push(entry);
    }
  });
}

/** Shows a styled white in-app notice popup instead of browser alert(). */
export function appAlert(
  message: string,
  opts?: { title?: string; okLabel?: string; tone?: "warning" | "default" },
): Promise<void> {
  return enqueueDialog({
    kind: "alert",
    title: opts?.title ?? "Notice",
    message,
    confirmLabel: opts?.okLabel ?? "Got it",
    tone: opts?.tone ?? "warning",
  }).then(() => undefined);
}

/** Shows a styled white in-app confirmation popup instead of browser confirm(). */
export function appConfirm(
  message: string,
  opts?: {
    title?: string;
    itemName?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: "danger" | "default" | "warning";
  },
): Promise<boolean> {
  return enqueueDialog({
    kind: "confirm",
    title: opts?.title ?? "Please confirm",
    message,
    itemName: opts?.itemName,
    confirmLabel: opts?.confirmLabel ?? "Confirm",
    cancelLabel: opts?.cancelLabel ?? "Cancel",
    tone: opts?.tone ?? "default",
  });
}

/** Global white modal host mounted once in RootLayout. */
export default function AppDialogHost() {
  const [mounted, setMounted] = useState(false);
  const [queue, setQueue] = useState<QueuedDialog[]>([]);

  useEffect(() => {
    setMounted(true);
    listener = (entry) => setQueue((prev) => [...prev, entry]);
    if (pendingBeforeMount.length > 0) {
      const drained = pendingBeforeMount.splice(0, pendingBeforeMount.length);
      setQueue((prev) => [...prev, ...drained]);
    }
    return () => {
      listener = null;
    };
  }, []);

  const current = queue[0] ?? null;

  const finish = (accepted: boolean) => {
    if (!current) return;
    current.resolve(accepted);
    setQueue((prev) => prev.slice(1));
  };

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current?.id]);

  if (!mounted || !current) return null;

  const isDanger = current.tone === "danger";
  const isWarning = current.tone === "warning";

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/40 backdrop-blur-[3px] p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vc-dialog-title"
      onClick={() => finish(false)}
    >
      <div
        className="relative w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-3xl bg-white border border-[#e5e7eb] shadow-2xl p-5 sm:p-6 text-[#0f172a]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => finish(false)}
          aria-label="Close popup"
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#f8fafc] border border-[#e5e7eb] text-[#64748b] hover:text-[#0f172a] hover:bg-[#f1f5f9] flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-start gap-3.5 pr-8">
          <div
            className={`w-11 h-11 rounded-2xl shrink-0 flex items-center justify-center ${
              isDanger
                ? "bg-rose-50 text-rose-600 border border-rose-200"
                : isWarning
                  ? "bg-amber-50 text-amber-600 border border-amber-200"
                  : "bg-[#f1f5f9] text-[#0f172a] border border-[#e2e8f0]"
            }`}
          >
            {isDanger ? (
              <Trash2 className="w-5 h-5" />
            ) : isWarning ? (
              <AlertCircle className="w-5 h-5" />
            ) : (
              <HelpCircle className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <h3 id="vc-dialog-title" className="font-display text-base font-bold text-[#0f172a]">
              {current.title}
            </h3>
            <p className="text-[13.5px] text-[#475569] leading-relaxed break-words">
              {current.message}
            </p>
            {current.itemName ? (
              <div className="mt-2 px-3 py-2 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] text-[12.5px] font-medium text-[#0f172a] line-clamp-2 break-all">
                {current.itemName}
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          {current.kind === "confirm" ? (
            <button
              type="button"
              onClick={() => finish(false)}
              className="px-4 py-2.5 rounded-xl border border-[#e5e7eb] bg-white text-[#334155] text-[13px] font-semibold hover:bg-[#f8fafc] transition-colors"
            >
              {current.cancelLabel || "Cancel"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => finish(true)}
            className={`px-5 py-2.5 rounded-xl text-white text-[13px] font-semibold shadow-sm transition-colors ${
              isDanger
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-[#0f172a] hover:bg-[#1e293b]"
            }`}
          >
            {current.confirmLabel || "OK"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
