"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function NotFoundRedirect({ accent = "#8b5cf6" }: { accent?: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(3);

  useEffect(() => {
    const tick = window.setInterval(() => setLeft((p) => (p <= 1 ? 0 : p - 1)), 1000);
    const timer = window.setTimeout(() => router.replace("/"), 3000);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(timer);
    };
  }, [router]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, marginTop: 18 }}>
      <p style={{ fontSize: 13, opacity: 0.72, margin: 0 }} aria-live="polite">
        Redirecting to homepage in {left}s…
      </p>
      <Link
        href="/"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "10px 22px",
          borderRadius: 9999,
          backgroundColor: accent,
          color: "#ffffff",
          fontSize: 14,
          fontWeight: 600,
          textDecoration: "none",
        }}
      >
        Go to Video Cut Home
      </Link>
    </div>
  );
}
