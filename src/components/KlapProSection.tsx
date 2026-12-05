import { Captions, ExternalLink, Flame, ScanFace, Sparkles } from "lucide-react";
import { SectionHeading } from "./FeaturesSection";
import { KLAP_AFFILIATE_URL } from "@/lib/site";

/**
 * Recommends Klap.app as a cloud-powered pro option when creators want even higher
 * accuracy on complex songs, multi-speaker podcasts, and studio-grade captions.
 */
export function KlapProSection() {
  const highlights = [
    {
      icon: Flame,
      title: "Cloud Viral Curation",
      desc: "Detects high-retention hooks from long podcasts, interviews, and multi-topic videos automatically.",
    },
    {
      icon: Captions,
      title: "Ultra-Accurate Captions",
      desc: "Studio-grade multi-language speech & lyric transcription synced tightly with animated word pop.",
    },
    {
      icon: ScanFace,
      title: "Dynamic Active Speaker Crop",
      desc: "Tracks moving faces and active speakers frame-by-frame to keep every 9:16 Short centered.",
    },
    {
      icon: Sparkles,
      title: "Fast Cloud Rendering",
      desc: "Zero CPU or browser memory load — generate polished ready-to-post Shorts in seconds.",
    },
  ];

  return (
    <section id="klap-pro" className="relative z-10 py-20 sm:py-24 border-t border-[color:var(--border)]">
      <SectionHeading
        eyebrow="Need Studio Cloud Accuracy?"
        title="Try Klap AI for pro viral Shorts & captions"
        text="VideoCut runs free and private right inside your browser. Want even higher AI accuracy on tough audio, multi-speaker clips, and automatic studio editing? Try Klap.app."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {highlights.map(({ icon: Icon, title, desc }) => (
          <div
            key={title}
            className="panel p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lg)]"
          >
            <div className="w-10 h-10 rounded-xl btn-primary flex items-center justify-center mb-4">
              <Icon className="w-[18px] h-[18px]" />
            </div>
            <h3 className="font-display text-base font-semibold text-[color:var(--fg)] mb-1.5">{title}</h3>
            <p className="text-sm text-[color:var(--muted)] leading-relaxed">{desc}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 panel p-5 sm:p-6 flex flex-col md:flex-row md:items-center gap-4 md:gap-6">
        <div className="min-w-0 flex-1">
          <div className="font-display font-semibold text-[color:var(--fg)]">
            Want even more accurate AI video cutting &amp; captions?
          </div>
          <p className="text-sm text-[color:var(--muted)] leading-relaxed mt-1">
            Generate studio-ready Shorts from any YouTube link or video upload with Klap&apos;s cloud AI, dynamic speaker framing, and pro caption styles.
          </p>
        </div>
        <a
          href={KLAP_AFFILIATE_URL}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className="btn btn-primary h-11 px-6 text-sm shrink-0 inline-flex items-center gap-2"
        >
          Try Klap.app (Cloud AI)
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>
    </section>
  );
}
