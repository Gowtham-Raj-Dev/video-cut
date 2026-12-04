"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface CustomSelectOption {
  value: string;
  label: string;
  hint?: string;
  fontFamily?: string;
}

export interface CustomSelectProps {
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  align?: "left" | "right";
  variant?: "pill" | "inline" | "full";
  menuWidthClass?: string;
  placeholder?: string;
}

export function CustomSelect({
  value,
  options,
  onChange,
  ariaLabel,
  align = "right",
  variant = "pill",
  menuWidthClass = "w-52",
  placeholder = "Select…",
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  const btnCls =
    variant === "inline"
      ? "inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f8fafc] border border-[#e5e7eb] hover:border-[#cbd5e1] text-[12.5px] font-semibold text-[#0f172a] transition-colors"
      : variant === "full"
        ? "w-full flex items-center justify-between gap-2 rounded-xl border border-[#e5e7eb] bg-white hover:border-[#cbd5e1] px-3 py-2 text-[12.5px] font-medium text-[#0f172a] transition-colors"
        : "inline-flex items-center justify-between gap-1.5 rounded-xl border border-[#e5e7eb] bg-white hover:border-[#cbd5e1] px-3 py-1.5 text-[12.5px] font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors min-w-[96px]";

  return (
    <div ref={wrapRef} className={`relative ${variant === "full" ? "w-full" : "inline-block"}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={btnCls}
      >
        <span className="truncate" style={current?.fontFamily ? { fontFamily: current.fontFamily } : undefined}>
          {current?.label ?? placeholder}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className={`absolute top-full mt-1.5 z-50 ${
            align === "right" ? "right-0" : "left-0"
          } ${menuWidthClass} max-h-60 overflow-y-auto rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_16px_40px_-10px_rgba(15,23,42,0.2)] p-1.5 text-left`}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                  active ? "bg-[#f1f5f9] text-[#0f172a]" : "text-[#374151] hover:bg-[#f8fafc]"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span
                    className="block text-[12.5px] font-medium truncate"
                    style={opt.fontFamily ? { fontFamily: opt.fontFamily } : undefined}
                  >
                    {opt.label}
                  </span>
                  {opt.hint && <span className="block text-[10.5px] text-[#64748b] truncate">{opt.hint}</span>}
                </span>
                {active && <Check className="w-3.5 h-3.5 text-[#0f172a] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
