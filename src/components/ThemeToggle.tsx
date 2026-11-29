"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return <div className="w-9 h-9 rounded-xl" />;
  }

  const isDark = resolvedTheme === "dark";

  const flip = () => {
    const next = isDark ? "light" : "dark";
    setTheme(next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next === "dark" ? "#000000" : "#ffffff");
  };

  return (
    <button
      type="button"
      onClick={flip}
      className="inline-grid place-items-center w-9 h-9 rounded-xl border border-[color:var(--border)] bg-[color:var(--card-alt)] text-[color:var(--muted)] hover:text-[color:var(--fg)] hover:border-[color:var(--border-strong)] transition-colors"
      aria-label={isDark ? "Switch to light theme" : "Switch to night theme"}
      title={isDark ? "Switch to Light theme" : "Switch to Night theme (Pure black)"}
    >
      {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}
