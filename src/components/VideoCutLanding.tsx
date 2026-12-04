import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FeaturesSection } from "@/components/FeaturesSection";
import { HowItWorksSection } from "@/components/HowItWorksSection";
import { FaqSection } from "@/components/FaqSection";
import { UTubeFlowSection } from "@/components/UTubeFlowSection";
import { GuideVideoSection } from "@/components/GuideVideoSection";
import { JsonLd } from "@/components/JsonLd";
import { KlapWorkspace } from "@/components/KlapWorkspace";
import type { FaqItem } from "@/lib/content";

export function VideoCutLanding({
  headlineStart = "Turn long videos into",
  headlineHighlight = "viral Shorts in seconds",
  lead = "Auto-detect Tamil, English, Hindi, Kannada & Telugu speech, choose animated caption styles, pick best highlights or continuous cuts, reframe to 9:16, and export or post directly to YouTube via UTubeFlow.",
  faqs,
  jsonLd,
}: {
  badge?: string;
  headlineStart?: string;
  headlineHighlight?: string;
  lead?: string;
  faqs?: readonly FaqItem[];
  jsonLd: Record<string, unknown>;
}) {
  return (
    <div className="relative bg-white">
      <JsonLd data={jsonLd} />

      {/* Clean pure-white Hero + Direct Klap-style Workspace */}
      <section className="site-chrome relative z-10 max-w-5xl mx-auto pt-10 sm:pt-14 pb-6 space-y-4 text-center">
        <h1 className="font-display text-[36px] leading-[1.08] sm:text-5xl lg:text-[56px] font-bold tracking-[-0.03em] text-[#0f172a]">
          {headlineStart} <span className="text-[#0f172a]">{headlineHighlight}</span>
        </h1>

        <p className="text-sm sm:text-base text-[#64748b] max-w-2xl mx-auto leading-relaxed">
          {lead}
        </p>

        <div className="pt-1 flex items-center justify-center gap-3 text-xs font-medium text-[#64748b]">
          <Link
            href="#utubeflow"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#e5e7eb] bg-[#f8fafc] text-[#0f172a] hover:bg-[#f1f5f9] transition-colors"
          >
            <span>Connect UTubeFlow for YouTube scheduling</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      {/* Pure White Klap Workspace right on the page */}
      <section className="relative z-10 pb-10 border-b border-[#f1f5f9]">
        <KlapWorkspace />
      </section>

      <div className="site-chrome">
        <GuideVideoSection />
        <UTubeFlowSection />
        <FeaturesSection />
        <HowItWorksSection />
        <FaqSection faqs={faqs} />
      </div>
    </div>
  );
}
