import Link from "next/link";
import { ArrowRight, Captions, Flame, FolderArchive, Languages, ScanFace, Scissors, ShieldCheck, Smartphone, Sparkles } from "lucide-react";
import { FeaturesSection } from "@/components/FeaturesSection";
import { HowItWorksSection } from "@/components/HowItWorksSection";
import { FaqSection } from "@/components/FaqSection";
import { UTubeFlowSection } from "@/components/UTubeFlowSection";
import { GuideVideoSection } from "@/components/GuideVideoSection";
import { JsonLd } from "@/components/JsonLd";
import type { FaqItem } from "@/lib/content";

export function VideoCutLanding({
  badge = "AI Video Shorts Studio · Free & Private",
  headlineStart = "Turn long videos into",
  headlineHighlight = "viral Shorts with AI captions",
  lead = "Auto-read speech into animated Klap-style subtitles with viral fonts, detect high-scoring Shorts clips, auto-reframe speakers to 9:16, pick Tamil, Telugu, Hindi or English audio, and export as a ZIP — 100% free in your browser.",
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

      {/* Ambient backdrop */}
      <div className="site-chrome hero-grid" style={{ bottom: "auto", height: 720 }} />
      <div className="site-chrome studio-glow" />

      {/* Hero */}
      <section className="site-chrome relative z-10 text-center max-w-4xl mx-auto pt-14 sm:pt-20 pb-10 sm:pb-12 space-y-6 stagger">
        <div className="inline-flex items-center gap-2 pl-1.5 pr-3.5 py-1 rounded-full text-xs font-semibold bg-white text-[color:var(--muted)] border border-[color:var(--border)] shadow-[var(--shadow-sm)]">
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide text-white bg-gradient-to-r from-[var(--brand)] to-[var(--brand-2)]">
            AI Studio
          </span>
          {badge}
        </div>

        <h1 className="font-display text-[40px] leading-[1.05] sm:text-6xl lg:text-[66px] font-bold tracking-[-0.03em] text-[color:var(--fg)]">
          {headlineStart}
          <br className="hidden sm:block" /> <span className="text-gradient">{headlineHighlight}</span>
        </h1>

        <p className="text-base sm:text-lg text-[color:var(--muted)] max-w-2xl mx-auto leading-relaxed">
          {lead}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {[
            { icon: Captions, text: "AI Auto-Captions" },
            { icon: Sparkles, text: "8 Viral Fonts" },
            { icon: Flame, text: "Viral Score 0–100" },
            { icon: ScanFace, text: "9:16 Auto-Reframe" },
            { icon: Languages, text: "Tamil · Hindi · Telugu" },
            { icon: FolderArchive, text: "Batch ZIP" },
            { icon: ShieldCheck, text: "No watermark" },
          ].map(({ icon: Icon, text }) => (
            <span key={text} className="chip !text-xs !py-1.5 !px-3">
              <Icon className="w-3.5 h-3.5 text-[color:var(--brand)]" />
              {text}
            </span>
          ))}
        </div>

        <div className="flex justify-center pt-1">
          <Link href="/cutter/" className="btn btn-primary h-12 px-7 text-sm">
            <Scissors className="w-4 h-4" />
            Open Dark Studio Editor
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {/* Pure-white showcase card previewing the dark futuristic studio */}
        <div className="mt-8 rounded-3xl border border-[color:var(--border)] bg-white p-3 sm:p-4 shadow-[var(--shadow-lg)] max-w-3xl mx-auto text-left">
          <div className="rounded-2xl bg-[#07080d] border border-[#1e2235] p-5 sm:p-6 text-white grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-5 items-center">
            <div className="mx-auto w-[160px] aspect-[9/16] rounded-xl bg-gradient-to-b from-slate-900 via-indigo-950/60 to-slate-950 border border-white/10 p-3 flex flex-col justify-between relative overflow-hidden">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">94 VIRAL</span>
                <span className="text-slate-400">9:16</span>
              </div>
              <div className="text-center space-y-1 my-auto">
                <div className="w-12 h-12 rounded-full bg-indigo-500/20 border border-indigo-400/40 mx-auto flex items-center justify-center">
                  <Smartphone className="w-5 h-5 text-indigo-300" />
                </div>
                <div className="text-[10px] text-slate-400">Speaker Centered</div>
              </div>
              <div className="text-center pb-2">
                <span className="font-black text-sm tracking-wide uppercase drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
                  AUTO <span className="text-yellow-300">VIRAL</span> CAPTIONS
                </span>
              </div>
            </div>
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-500/30 text-[11px] font-semibold text-violet-300">
                <Sparkles className="w-3.5 h-3.5" /> Klap-Style Dark Studio
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
                Auto-read speech, animate every word &amp; export Shorts in seconds
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                On-device AI listens to your video (English, Tamil, Hindi, Telugu &amp; more), pops the active spoken word in Montserrat, Anton, Bangers or Space Grotesk, scores viral hooks, and burns everything into crisp 9:16 MP4s.
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {["Klap Pop", "Karaoke Pill", "Neon Cyber", "Viral Punch", "SRT / VTT"].map((tag) => (
                  <span key={tag} className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] font-medium text-slate-300">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <Link
          href="#utubeflow"
          className="inline-flex items-center gap-2 pl-1.5 pr-3.5 py-1.5 rounded-full text-xs sm:text-sm font-medium bg-[color:var(--brand-soft)] text-[color:var(--brand-fg)] border border-[color:var(--brand-line)] transition hover:-translate-y-0.5"
        >
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide text-white bg-gradient-to-r from-[var(--brand)] to-[var(--brand-2)]">
            New
          </span>
          <span className="sm:hidden">Send clips straight to UTubeFlow</span>
          <span className="hidden sm:inline">Connect UTubeFlow: send clips straight to YouTube scheduling</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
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

