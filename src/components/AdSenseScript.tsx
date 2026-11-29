"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Loads the AdSense tag after hydration so extra injected script tags in <head>
 * do not trigger React hydration mismatches. Skipped inside the /cutter/ studio.
 */
export default function AdSenseScript({ client }: { client: string }) {
  const path = usePathname() || "/";
  useEffect(() => {
    if (path.startsWith("/cutter")) return;
    const src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`;
    if (document.querySelector(`script[src="${src}"]`)) return;
    const script = document.createElement("script");
    script.async = true;
    script.src = src;
    script.crossOrigin = "anonymous";
    document.head.appendChild(script);
  }, [client, path]);
  return null;
}
