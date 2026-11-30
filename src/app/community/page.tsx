import type { Metadata } from "next";
import CommunityBoard from "@/components/CommunityBoard";

export const metadata: Metadata = {
  title: "Community Messages — Shorts Cutter Feedback & Suggestions",
  description:
    "Share feedback, Shorts splitting ideas, export presets, or bug reports for Video Cut. Replies from Gowtham appear right here.",
  alternates: { canonical: "/community/" },
};

export default function CommunityPage() {
  return (
    <main className="px-4 sm:px-6 lg:px-8 py-6">
      <CommunityBoard
        site="videocut.codelove.in"
        siteName="Video Cut"
        subtitle="Suggest new splitting presets, 9:16 crop modes, UTubeFlow export improvements, or report format bugs. Replies from Gowtham appear directly here."
        topics={["Shorts Cutter", "Video Splitter", "9:16 Crop", "UTubeFlow Sync", "Export Speed"]}
        placeholder="What feature or preset would make cutting videos faster for you?"
        theme="auto"
        accent="#5b5cf0"
        accentInk="#ffffff"
      />
    </main>
  );
}
