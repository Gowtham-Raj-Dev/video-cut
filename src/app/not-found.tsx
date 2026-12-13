import type { Metadata } from "next";
import { NotFoundRedirect } from "./not-found-redirect";

export const metadata: Metadata = {
  title: "404 — Page Not Found | Video Cut",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: "70vh",
        display: "grid",
        placeItems: "center",
        padding: "48px 20px",
        textAlign: "center",
      }}
    >
      <div style={{ maxWidth: 460 }}>
        <p style={{ fontSize: 64, fontWeight: 800, lineHeight: 1, margin: "0 0 12px", color: "#8b5cf6" }}>
          404
        </p>
        <h1 style={{ fontSize: 28, fontWeight: 700, margin: "0 0 10px" }}>
          Page not found
        </h1>
        <p style={{ fontSize: 15, opacity: 0.78, margin: 0, lineHeight: 1.6 }}>
          The page you are looking for on Video Cut doesn&apos;t exist or may have moved.
        </p>
        <NotFoundRedirect />
      </div>
    </main>
  );
}
