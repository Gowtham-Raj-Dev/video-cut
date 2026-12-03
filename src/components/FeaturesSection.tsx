import { Captions, Flame, FolderArchive, Languages, ScanFace, Sparkles } from "lucide-react";

export function SectionHeading({
  eyebrow,
  title,
  text,
}: {
  eyebrow: string;
  title: string;
  text: string;
}) {
  return (
    <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-14 space-y-3">
      <div className="label !text-[color:var(--brand-fg)]">{eyebrow}</div>
      <h2 className="font-display text-3xl sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-[color:var(--fg)]">
        {title}
      </h2>
      <p className="text-[15px] text-[color:var(--muted)] leading-relaxed">{text}</p>
    </div>
  );
}

export function FeaturesSection() {
  const features = [
    {
      icon: Captions,
      title: "AI Auto-Read Subtitles",
      description:
        "Automatically transcribes your video's audio in-browser with word-level timestamps in English, Tamil, Hindi, Telugu & more.",
    },
    {
      icon: Sparkles,
      title: "Klap Viral Fonts & Animations",
      description:
        "Style captions with Word Pop, Karaoke Pill, Neon Cyber, or Typewriter animations in Montserrat, Anton, Bangers & Space Grotesk.",
    },
    {
      icon: Flame,
      title: "AI Viral Clip Finder",
      description:
        "Finds the best 15s–60s hooks at natural sentence boundaries and scores each clip 0–100 for virality.",
    },
    {
      icon: ScanFace,
      title: "Smart 9:16 Auto-Reframe",
      description:
        "Detects the active speaker or focal subject and centers them automatically for 9:16 Reels, Shorts & TikTok — or use blur fill.",
    },
    {
      icon: Languages,
      title: "Multi-audio track picker",
      description:
        "Detects every dub in MKV and MP4 files. Choose Tamil, Telugu, Hindi or English, preview live & auto-caption that exact track.",
    },
    {
      icon: FolderArchive,
      title: "Private Batch ZIP & SRT",
      description:
        "Everything runs locally in your browser with zero watermark. Export all clips in a single ZIP plus .SRT subtitles.",
    },
  ];

  return (
    <section id="features" className="relative z-10 py-20 sm:py-24 border-t border-[color:var(--border)]">
      <SectionHeading
        eyebrow="Features"
        title="Everything you need to repurpose long videos"
        text="Skip the heavy desktop editor. Splitting, 9:16 framing, audio selection and batch export all happen in one place."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px rounded-3xl overflow-hidden border border-[color:var(--border)] bg-[color:var(--border)]">
        {features.map((feat) => {
          const Icon = feat.icon;
          return (
            <div
              key={feat.title}
              className="group relative p-7 sm:p-8 bg-[color:var(--card)] transition-colors duration-300 hover:bg-[color:var(--card-alt)]"
            >
              <div className="w-11 h-11 rounded-xl bg-[color:var(--brand-soft)] border border-[color:var(--brand-line)] text-[color:var(--brand-fg)] flex items-center justify-center mb-5 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-105">
                <Icon className="w-5 h-5" />
              </div>
              <h3 className="font-display text-[17px] font-semibold text-[color:var(--fg)] mb-2">{feat.title}</h3>
              <p className="text-sm text-[color:var(--muted)] leading-relaxed">{feat.description}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
