"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Captions, CircleCheck, ExternalLink, Flame, ScanFace, Sparkles, X } from "lucide-react";
import { KLAP_AFFILIATE_URL } from "@/lib/site";

/**
 * Pure-white 5-second popup shown after each page load/refresh introducing Klap.app
 * for creators seeking cloud studio accuracy for viral Shorts and captions.
 */
export function KlapHomePopup({ suppressed = false }: { suppressed?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const suppressedRef = useRef(suppressed);
  suppressedRef.current = suppressed;

  useEffect(() => {
    setMounted(true);
    const timer = window.setTimeout(() => {
      if (!suppressedRef.current) setOpen(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!mounted || !open || suppressed) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[3px] p-3 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Try Klap AI for studio Shorts and captions"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white border border-[#e5e7eb] shadow-[0_32px_80px_-16px_rgba(15,23,42,0.28)] p-5 sm:p-7 space-y-4 text-[#0f172a] animate-scale-in">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#0f172a] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Sparkles className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2.5 py-0.5">
                Cloud AI Pro Studio
              </span>
              <h2 className="font-display text-[16.5px] sm:text-lg font-bold text-[#0f172a] mt-1 leading-snug">
                Need Ultra-Accurate AI Shorts &amp; Captions?
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close popup"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] hover:bg-[#f3f4f6] hover:text-[#0f172a] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[13px] sm:text-[13.5px] leading-relaxed text-[#475569]">
          VideoCut gives you 100% free browser cutting. If you want even higher studio cloud accuracy for Tamil audio, songs, multi-speaker podcasts &amp; viral captions, try{" "}
          <strong className="text-[#0f172a]">Klap.app</strong>.
        </p>

        <div className="rounded-2xl bg-[#f8fafc] border border-[#e5e7eb] p-3 sm:p-3.5 space-y-2 text-[12px] sm:text-[12.5px] text-[#334155]">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#0f172a] shrink-0" />
            <span>AI picks top viral hooks from YouTube links or uploads</span>
          </div>
          <div className="flex items-center gap-2">
            <Captions className="w-4 h-4 text-[#0f172a] shrink-0" />
            <span>Studio-grade animated captions &amp; auto-reframing</span>
          </div>
          <div className="flex items-center gap-2">
            <ScanFace className="w-4 h-4 text-[#0f172a] shrink-0" />
            <span>Dynamic face tracking keeps active speakers centered</span>
          </div>
          <div className="flex items-center gap-2">
            <CircleCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Cloud-fast rendering with zero browser memory limits</span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
          <a
            href={KLAP_AFFILIATE_URL}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="w-full sm:w-auto sm:flex-1 min-h-[44px] h-11 px-5 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            <span>Try Klap.app Now</span>
            <ExternalLink className="w-4 h-4 shrink-0" />
          </a>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-full sm:w-auto min-h-[44px] h-11 px-4 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#475569] text-[13px] font-semibold inline-flex items-center justify-center shrink-0 transition-colors"
          >
            Continue Free
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
