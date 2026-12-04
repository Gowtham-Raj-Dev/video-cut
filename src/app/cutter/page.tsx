import type { Metadata } from "next";
import { KlapWorkspace } from "@/components/KlapWorkspace";
import { OG_IMAGE } from "@/lib/site";

const TITLE = "VideoCut Studio — AI Shorts Cutter & Auto Captions";
const DESCRIPTION =
  "Turn long videos into viral 9:16 Shorts with Tamil, English, Hindi, Kannada & Telugu voice detection, animated Klap captions, auto-reframe and UTubeFlow scheduling.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/cutter/" },
  openGraph: {
    type: "website",
    url: "/cutter/",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: OG_IMAGE.url, width: OG_IMAGE.width, height: OG_IMAGE.height, alt: OG_IMAGE.alt }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [{ url: OG_IMAGE.url, alt: OG_IMAGE.alt }] },
};

/** Full-page pure white Klap-style Shorts workspace — no forced editor jump on entry. */
export default function CutterPage() {
  return (
    <div className="klap-full-page">
      <h1 className="sr-only">VideoCut Studio — free online AI video shorts cutter and auto captions</h1>
      <KlapWorkspace fullPage />
    </div>
  );
}
