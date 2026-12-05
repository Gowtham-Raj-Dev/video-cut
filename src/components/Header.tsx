"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Scissors, Sparkles } from "lucide-react";
import { SITE, NAV_LINKS, KLAP_AFFILIATE_URL } from "@/lib/site";

export function Header() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`site-chrome sticky top-0 z-50 w-full transition-all duration-300 ${
        scrolled
          ? "border-b border-[color:var(--border)] bg-[color:var(--bg)]/80 backdrop-blur-xl shadow-[var(--shadow-sm)]"
          : "border-b border-transparent bg-transparent"
      }`}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Logo */}
        <a href="/" className="flex items-center gap-2 sm:gap-2.5 group shrink-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl btn-primary flex items-center justify-center transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-105">
            <Scissors className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
          </div>
          <div className="flex flex-col leading-none">
            <span className="font-display font-bold text-[16px] sm:text-[17px] tracking-tight text-[color:var(--fg)]">
              Video<span className="text-gradient">Cut</span>
            </span>
            <span className="text-[9.5px] sm:text-[10px] font-medium text-[color:var(--subtle)] mt-0.5">by {SITE.brand}</span>
          </div>
        </a>

        {/* Nav */}
        <nav className="hidden md:flex items-center gap-1 p-1 rounded-full">
          {NAV_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="px-3.5 py-1.5 rounded-full text-[13px] font-medium text-[color:var(--muted)] hover:text-[color:var(--fg)] hover:bg-[color:var(--card-alt)] transition-colors"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <a
            href={KLAP_AFFILIATE_URL}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="inline-flex items-center gap-1 h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#0f172a] text-[11.5px] sm:text-[12.5px] font-semibold transition-colors whitespace-nowrap"
          >
            Klap AI <ExternalLink className="w-3 h-3" />
          </a>
          <a href="/cutter/" className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 sm:px-4 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[12px] sm:text-[13px] font-semibold transition-colors whitespace-nowrap">
            <Sparkles className="w-3.5 h-3.5" />
            Generate
          </a>
        </div>
      </div>
    </header>
  );
}
