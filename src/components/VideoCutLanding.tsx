import Link from "next/link";
import { ArrowRight, Captions, Flame, FolderArchive, Languages, ScanFace, ShieldCheck, Sparkles, Type } from "lucide-react";
import { FeaturesSection } from "@/components/FeaturesSection";
import { HowItWorksSection } from "@/components/HowItWorksSection";
import { FaqSection } from "@/components/FaqSection";
import { UTubeFlowSection } from "@/components/UTubeFlowSection";
import { KlapProSection } from "@/components/KlapProSection";
import { KlapHomePopup } from "@/components/KlapHomePopup";
import { GuideVideoSection } from "@/components/GuideVideoSection";
import { JsonLd } from "@/components/JsonLd";
import type { FaqItem } from "@/lib/content";

export function VideoCutLanding({
  badge = "Free AI Shorts Generator · Pure White Studio",
  headlineStart = "Turn long videos into",
  headlineHighlight = "viral Shorts in seconds",
  lead = "Auto-detect Tamil, English, Hindi, Kannada & Telugu speech, pick animated viral caption fonts, choose best highlights or continuous cuts, smart-reframe to 9:16, and post straight to YouTube via UTubeFlow.",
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

      {/* Clean Pure-White Hero */}
      <section className="site-chrome relative z-10 text-center max-w-4xl mx-auto pt-14 sm:pt-20 pb-12 sm:pb-16 space-y-6">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-semibold bg-[#f8fafc] text-[#475569] border border-[#e5e7eb]">
          <Sparkles className="w-3.5 h-3.5 text-[#0f172a]" />
          {badge}
        </div>

        <h1 className="font-display text-[38px] leading-[1.06] sm:text-6xl lg:text-[64px] font-bold tracking-[-0.03em] text-[#0f172a]">
          {headlineStart}
          <br className="hidden sm:block" /> {headlineHighlight}
        </h1>

        <p className="text-base sm:text-lg text-[#64748b] max-w-2xl mx-auto leading-relaxed">
          {lead}
        </p>

        {/* Primary Generate CTA -> Opens dedicated upload & Shorts generator page (/cutter/) */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/cutter/"
            className="h-12 px-7 rounded-2xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[15px] font-semibold inline-flex items-center gap-2 shadow-sm transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            Generate Shorts
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="#utubeflow"
            className="h-12 px-5 rounded-2xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#0f172a] text-[14px] font-semibold inline-flex items-center gap-2 transition-colors"
          >
            Connect UTubeFlow
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          {[
            { icon: Languages, text: "Tamil · English · Hindi · Kannada · Telugu" },
            { icon: Captions, text: "Auto Voice Captions" },
            { icon: Type, text: "14 Viral Fonts" },
            { icon: Flame, text: "Best or Continuous Cuts" },
            { icon: ScanFace, text: "9:16 Smart Reframe" },
            { icon: FolderArchive, text: "MP4 & ZIP Export" },
            { icon: ShieldCheck, text: "100% Private · No Watermark" },
          ].map(({ icon: Icon, text }) => (
            <span
              key={text}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[#f8fafc] text-[#334155] border border-[#e5e7eb]"
            >
              <Icon className="w-3.5 h-3.5 text-[#0f172a]" />
              {text}
            </span>
          ))}
        </div>

        {/* Clean Pure-White Workflow Preview Card */}
        <div className="mt-8 rounded-3xl border border-[#e5e7eb] bg-[#f8fafc] p-4 sm:p-6 text-left">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                step: "01",
                title: "Upload & Choose Style",
                desc: "Drop your video on the Generate page, pick Source language (Tamil, Auto, English, Hindi, Kannada, Telugu) and animated caption fonts.",
              },
              {
                step: "02",
                title: "Best or Continuous Cuts",
                desc: "Let AI pick the top viral moments or cut continuously to your exact clip count and duration with 9:16 speaker reframing.",
              },
              {
                step: "03",
                title: "Preview, Edit & Post",
                desc: "Review every Short stacked with virality score and transcript, tweak any clip via its 3-dot menu, download MP4, or schedule to UTubeFlow.",
              },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-2xl bg-white border border-[#e5e7eb] p-5 space-y-2 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
              >
                <span className="inline-block font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#f1f5f9] text-[#0f172a]">
                  STEP {item.step}
                </span>
                <h2 className="font-display text-[16px] font-bold text-[#0f172a]">{item.title}</h2>
                <p className="text-[13px] text-[#64748b] leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="site-chrome">
        <GuideVideoSection />
        <UTubeFlowSection />
        <KlapProSection />
        <FeaturesSection />
        <HowItWorksSection />
        <FaqSection faqs={faqs} />
      </div>
      <KlapHomePopup />
    </div>
  );
}
