"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; minWidth: number; maxHeight: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  const updatePosition = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = menuRef.current?.offsetWidth || Math.max(rect.width, 200);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 185 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(150, Math.min(270, openUp ? spaceAbove : spaceBelow));
    const estMenuHeight = Math.min(maxHeight, menuRef.current?.scrollHeight || Math.min(260, options.length * 42 + 16));

    let left = align === "right" ? rect.right - menuWidth : rect.left;
    left = Math.max(10, Math.min(window.innerWidth - menuWidth - 10, left));
    const top = openUp
      ? Math.max(10, rect.top - estMenuHeight - 6)
      : Math.min(window.innerHeight - estMenuHeight - 10, rect.bottom + 6);

    setCoords({ top, left, minWidth: Math.max(168, rect.width), maxHeight });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => updatePosition();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [open, align, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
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
      ? "inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f8fafc] border border-[#e5e7eb] hover:border-[#cbd5e1] text-[12px] sm:text-[12.5px] font-semibold text-[#0f172a] transition-colors max-w-full min-w-0"
      : variant === "full"
        ? "w-full flex items-center justify-between gap-2 rounded-xl border border-[#e5e7eb] bg-white hover:border-[#cbd5e1] px-3 py-2 text-[12.5px] font-medium text-[#0f172a] transition-colors max-w-full min-w-0"
        : "inline-flex items-center justify-between gap-1.5 rounded-xl border border-[#e5e7eb] bg-white hover:border-[#cbd5e1] px-3 py-1.5 text-[12.5px] font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors min-w-[84px] max-w-full";

  return (
    <div className={`relative min-w-0 max-w-full ${variant === "full" ? "w-full" : "inline-block"}`}>
      <button
        ref={btnRef}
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

      {open &&
        mounted &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: coords?.top ?? -9999,
              left: coords?.left ?? -9999,
              minWidth: coords?.minWidth ?? 180,
              maxHeight: coords?.maxHeight ?? 260,
            }}
            className={`z-[150] ${menuWidthClass} max-w-[calc(100vw-20px)] overflow-y-auto rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_22px_55px_-12px_rgba(15,23,42,0.28)] p-1.5 text-left`}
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
          </div>,
          document.body,
        )}
    </div>
  );
}
