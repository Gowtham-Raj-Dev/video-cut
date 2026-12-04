"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Captions as CaptionsIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Layers,
  Scan,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { AI_LANGUAGES, WhisperModelId, pickDefaultWhisperModel } from "@/lib/ai-transcribe";
import { estimateShortsCount } from "@/lib/ai-clips";
import { AudioTrackInfo } from "@/lib/audio-detector";
import { Aspect } from "@/lib/editor";
import { formatTime } from "@/lib/formatters";
import {
  AutoPostMode,
  CustomCaptionTemplate,
  KlapGenerationConfig,
  KlapMode,
  MomentsMode,
  deleteCustomTemplate,
  loadCustomTemplates,
  saveCustomTemplate,
} from "@/lib/project-store";
import {
  CAPTION_PRESETS,
  CaptionPresetMeta,
  CaptionStyle,
  defaultCaptionStyle,
  resolveCaptionFontFamily,
} from "@/lib/subtitles";

export interface CreateShortsModalProps {
  open: boolean;
  file: File;
  duration: number;
  thumbnailUrl: string;
  tracks: AudioTrackInfo[];
  initialConfig?: Partial<KlapGenerationConfig>;
  onClose: () => void;
  onGenerate: (config: KlapGenerationConfig) => void;
}

const MODE_META: Record<
  KlapMode,
  { label: string; title: string; subtitle: string; previewHint: string; icon: typeof Layers }
> = {
  shorts: {
    label: "Shorts",
    title: "Create shorts",
    subtitle: "Turn your video into viral shorts",
    previewHint: "Extract high-scoring Shorts with AI reframing & captions",
    icon: Layers,
  },
  captions: {
    label: "Captions",
    title: "Add captions",
    subtitle: "Auto-read voice into animated word captions",
    previewHint: "Keep full video & burn Klap-style animated subtitles",
    icon: CaptionsIcon,
  },
  reframe: {
    label: "Reframe",
    title: "Reframe video",
    subtitle: "Adapt your video to any aspect ratio",
    previewHint: "Smart speaker tracking for 9:16, 1:1, 4:5 or 16:9",
    icon: Scan,
  },
};

function CaptionStyleCard({
  preset,
  active,
  onClick,
}: {
  preset: CaptionPresetMeta;
  active: boolean;
  onClick: () => void;
}) {
  const { patch } = preset;
  const isPill = patch.animation === "pill";
  const isLightCard = patch.preset === "cyan-pill";
  const isDarkPill = patch.preset === "dark-pill";
  const fontFamily = resolveCaptionFontFamily(patch.font);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative h-[64px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center text-center transition-all overflow-hidden ${
        active
          ? "bg-[#eff6ff] border-2 border-[#3b82f6] shadow-[0_0_0_2px_rgba(59,130,246,0.12)]"
          : "bg-[#eceff4] border border-transparent hover:border-[#cbd5e1] hover:bg-[#e5e9f0]"
      }`}
      title={`${preset.label} — ${preset.hint}`}
    >
      {preset.badge && (
        <span className="text-[10px] leading-none mb-0.5 select-none">{preset.badge}</span>
      )}
      {isLightCard ? (
        <div className="rounded-md bg-white px-2 py-1 shadow-sm leading-[1.12]">
          <div className="text-[9px] font-extrabold text-[#0f172a]" style={{ fontFamily }}>
            The quick{" "}
            <span className="border-b-2 border-[#0284c7] text-[#0f172a]">brown</span>
          </div>
          <div className="text-[8.5px] font-semibold text-[#64748b]" style={{ fontFamily }}>
            fox jumps over
          </div>
        </div>
      ) : isDarkPill ? (
        <div className="rounded-md bg-[#09090b] px-2 py-1 shadow-sm leading-[1.12]">
          <div className="text-[9px] font-bold text-white" style={{ fontFamily }}>
            The quick{" "}
            <span className="border-b-2 border-[#38bdf8] text-white">brown</span>
          </div>
          <div className="text-[8.5px] font-medium text-[#94a3b8]" style={{ fontFamily }}>
            fox jumps over
          </div>
        </div>
      ) : (
        <div
          className="leading-[1.08] tracking-tight font-extrabold text-[9.5px] select-none"
          style={{
            fontFamily,
            textTransform: patch.uppercase ? "uppercase" : "none",
            color: patch.color,
            textShadow:
              patch.strokeWidth > 0
                ? "-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 2px 4px rgba(0,0,0,0.45)"
                : "0 1px 3px rgba(0,0,0,0.65)",
          }}
        >
          <div>
            The quick{" "}
            {isPill ? (
              <span
                className="inline-block rounded px-1 py-0.2"
                style={{ backgroundColor: patch.bgColor, color: patch.highlightColor }}
              >
                brown
              </span>
            ) : (
              <span style={{ color: patch.highlightColor }}>brown</span>
            )}
          </div>
          <div className="text-[8.5px] opacity-95">fox jumps over</div>
        </div>
      )}
    </button>
  );
}

export function CreateShortsModal({
  open,
  file,
  duration,
  thumbnailUrl,
  tracks,
  initialConfig,
  onClose,
  onGenerate,
}: CreateShortsModalProps) {
  const [mode, setMode] = useState<KlapMode>(initialConfig?.mode ?? "shorts");
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [hoveredMode, setHoveredMode] = useState<KlapMode | null>(null);

  const [sourceLanguage, setSourceLanguage] = useState(initialConfig?.sourceLanguage ?? "auto");
  const [audioTrack, setAudioTrack] = useState<number>(() => {
    if (typeof initialConfig?.audioTrack === "number") return initialConfig.audioTrack;
    if (tracks.length > 1) {
      const ta = tracks.find(
        (t) => t.languageName.toLowerCase() === "tamil" || t.title.toLowerCase().includes("tamil"),
      );
      return (ta ?? tracks.find((t) => t.isDefault) ?? tracks[0]).index;
    }
    return -1;
  });

  const [provider, setProvider] = useState<"local" | "groq" | "openai">(initialConfig?.provider ?? "local");
  const [modelId, setModelId] = useState<WhisperModelId>(
    initialConfig?.modelId ?? pickDefaultWhisperModel(initialConfig?.sourceLanguage ?? "auto"),
  );
  const [apiKey, setApiKey] = useState(initialConfig?.apiKey ?? "");
  const [engineMenuOpen, setEngineMenuOpen] = useState(false);

  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>(
    initialConfig?.captionStyle ?? defaultCaptionStyle(),
  );
  const [templateTab, setTemplateTab] = useState<"quick" | "mine">("quick");
  const [pageIdx, setPageIdx] = useState(0);
  const [customTemplates, setCustomTemplates] = useState<CustomCaptionTemplate[]>([]);

  const [moments, setMoments] = useState<MomentsMode>(initialConfig?.moments ?? "best");
  const [clipCount, setClipCount] = useState<number | "auto">(initialConfig?.clipCount ?? "auto");
  const [customCount, setCustomCount] = useState(10);
  const [shortsLength, setShortsLength] = useState<number | "auto">(initialConfig?.shortsLength ?? "auto");
  const [customLen, setCustomLen] = useState(30);
  const [aspect, setAspect] = useState<Aspect>(initialConfig?.aspect ?? "9:16");
  const [captionsEnabled, setCaptionsEnabled] = useState(initialConfig?.captionsEnabled ?? true);
  const [introTitle, setIntroTitle] = useState(initialConfig?.introTitle ?? true);
  const [autoPost, setAutoPost] = useState<AutoPostMode>(initialConfig?.autoPost ?? "off");

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [autoPostMenuOpen, setAutoPostMenuOpen] = useState(false);
  const optionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCustomTemplates(loadCustomTemplates());
    try {
      const saved = localStorage.getItem(`videocut_key_${provider}`);
      if (saved) setApiKey(saved);
    } catch {}
  }, [provider]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (optionsOpen) setOptionsOpen(false);
        else if (modeMenuOpen) setModeMenuOpen(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, optionsOpen, modeMenuOpen, onClose]);

  const handleLanguageChange = (lang: string) => {
    setSourceLanguage(lang);
    if (provider === "local") {
      setModelId(pickDefaultWhisperModel(lang));
    }
  };

  const estimatedTotal = useMemo(() => {
    if (mode !== "shorts") return 1;
    if (clipCount !== "auto") return clipCount;
    if (moments === "continuous") {
      const l = shortsLength === "auto" ? 35 : shortsLength;
      return Math.max(1, Math.min(40, Math.ceil(duration / Math.max(10, l))));
    }
    return estimateShortsCount(duration, shortsLength);
  }, [mode, clipCount, moments, shortsLength, duration]);

  const pagePresets = useMemo(() => {
    const start = pageIdx * 9;
    return CAPTION_PRESETS.slice(start, start + 9);
  }, [pageIdx]);
  const totalPages = Math.max(1, Math.ceil(CAPTION_PRESETS.length / 9));

  if (!open) return null;

  const currentModeMeta = MODE_META[mode];
  const previewModeMeta = MODE_META[hoveredMode ?? mode];

  const handleSubmit = () => {
    const resolvedStyle: CaptionStyle = {
      ...captionStyle,
      enabled: mode === "reframe" ? false : mode === "captions" ? true : captionsEnabled,
    };
    onGenerate({
      mode,
      sourceLanguage,
      moments,
      clipCount: clipCount === "auto" ? "auto" : Math.max(1, Math.min(50, clipCount)),
      shortsLength: shortsLength === "auto" ? "auto" : Math.max(10, Math.min(180, shortsLength)),
      aspect,
      captionsEnabled: resolvedStyle.enabled,
      introTitle: mode === "shorts" ? introTitle : false,
      autoPost,
      captionStyle: resolvedStyle,
      audioTrack,
      provider,
      modelId,
      apiKey,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-3 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Create shorts"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-[445px] rounded-[26px] bg-white border border-[#e5e7eb] shadow-[0_24px_64px_-16px_rgba(15,23,42,0.22)] p-5 sm:p-6 text-[#111827] animate-scale-in">
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 w-8 h-8 rounded-full flex items-center justify-center text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#111827] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Top Mode Switcher ("Create shorts v") */}
        <div className="relative flex flex-col items-center text-center">
          <button
            type="button"
            onClick={() => setModeMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[22px] font-bold tracking-[-0.02em] text-[#0f172a] hover:opacity-80 transition-opacity"
          >
            <span>{currentModeMeta.title}</span>
            <ChevronDown className="w-4 h-4 text-[#64748b] mt-0.5" />
          </button>
          <p className="mt-1 text-[13px] text-[#64748b]">{currentModeMeta.subtitle}</p>

          {modeMenuOpen && (
            <div className="absolute top-9 z-30 flex items-start gap-2.5">
              <div className="w-[180px] rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_16px_40px_-10px_rgba(15,23,42,0.18)] p-1.5 text-left">
                {(["shorts", "captions", "reframe"] as KlapMode[]).map((k) => {
                  const m = MODE_META[k];
                  const Icon = m.icon;
                  const active = mode === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onMouseEnter={() => setHoveredMode(k)}
                      onMouseLeave={() => setHoveredMode(null)}
                      onClick={() => {
                        setMode(k);
                        setModeMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors ${
                        active ? "bg-[#f3f4f6] text-[#0f172a]" : "text-[#374151] hover:bg-[#f9fafb]"
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#4b5563] shrink-0" />
                      <span className="flex-1">{m.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#0f172a]" />}
                    </button>
                  );
                })}
              </div>

              <div className="hidden sm:block w-[210px] rounded-2xl bg-[#0f172a] text-white p-3 shadow-xl text-left">
                <div className="rounded-xl bg-white/10 border border-white/10 p-2.5 mb-2 flex items-center justify-center gap-3">
                  <div className="w-16 h-10 rounded bg-white/15 flex items-center justify-center text-[9px] font-mono text-white/70">
                    16:9
                  </div>
                  <span className="text-xs text-white/50">→</span>
                  <div className="w-7 h-11 rounded bg-white/25 border border-white/30 flex items-center justify-center text-[8px] font-mono font-bold">
                    {aspect}
                  </div>
                </div>
                <p className="text-[11px] font-medium leading-snug text-white/90">
                  {previewModeMeta.previewHint}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Video Preview Card */}
        <div className="mt-4 flex flex-col items-center">
          <div className="relative w-[184px] aspect-video rounded-xl overflow-hidden bg-[#0a0a0a] shadow-sm border border-[#e5e7eb]">
            {thumbnailUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumbnailUrl} alt={file.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[11px] text-white/60">
                Video Preview
              </div>
            )}
            <span className="absolute right-1.5 bottom-1.5 px-1.5 py-0.5 rounded-md bg-black/75 text-white font-mono text-[10px] font-semibold">
              {formatTime(duration)}
            </span>
          </div>

          {/* Source Language + Multi-audio track + Voice Engine */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[12.5px]">
            <label className="inline-flex items-center gap-1.5 text-[#64748b]">
              <span>Source language:</span>
              <select
                value={sourceLanguage}
                onChange={(e) => handleLanguageChange(e.target.value)}
                className="font-semibold text-[#0f172a] bg-transparent border-0 outline-none cursor-pointer pr-1 hover:underline"
              >
                {AI_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>

            {tracks.length > 1 && (
              <label className="inline-flex items-center gap-1 text-[#64748b] pl-2 border-l border-[#e5e7eb]">
                <AudioLines className="w-3.5 h-3.5 text-[#0f172a]" />
                <select
                  value={audioTrack}
                  onChange={(e) => setAudioTrack(Number(e.target.value))}
                  className="font-semibold text-[#0f172a] bg-transparent border-0 outline-none cursor-pointer max-w-[125px] truncate"
                  aria-label="Audio track"
                >
                  {tracks.map((t) => (
                    <option key={t.index} value={t.index}>
                      {t.languageName} (Track {t.index + 1})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Subtle Voice Engine selector for Tamil / Indic accuracy */}
          <div className="mt-1.5 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setEngineMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-[#64748b] hover:text-[#0f172a] px-2 py-0.5 rounded-full hover:bg-[#f3f4f6] transition-colors"
            >
              <span>
                Voice AI:{" "}
                <strong className="font-medium text-[#374151]">
                  {provider === "local"
                    ? modelId === "Xenova/whisper-small"
                      ? "Small (Best Tamil)"
                      : modelId === "Xenova/whisper-base"
                        ? "Base (Tamil/Multi)"
                        : "Tiny (Fast)"
                    : provider === "groq"
                      ? "Groq Whisper v3"
                      : "OpenAI Whisper"}
                </strong>
              </span>
              <ChevronDown className="w-3 h-3" />
            </button>
          </div>

          {engineMenuOpen && (
            <div className="mt-2 w-full rounded-xl border border-[#e5e7eb] bg-[#f8fafc] p-3 space-y-2 text-left text-xs">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ["local", "Browser AI (Free)"],
                    ["groq", "Groq API (Ultra Fast)"],
                    ["openai", "OpenAI API"],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setProvider(id)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                      provider === id
                        ? "bg-[#111827] text-white border-[#111827]"
                        : "bg-white text-[#374151] border-[#e5e7eb] hover:bg-[#f3f4f6]"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {provider === "local" ? (
                <select
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value as WhisperModelId)}
                  className="w-full rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[11.5px] text-[#0f172a] outline-none"
                >
                  <option value="Xenova/whisper-base">Multilingual Base (~75MB · Good Tamil, Hindi, Telugu, Kannada)</option>
                  <option value="Xenova/whisper-small">Multilingual Small (~240MB · Best Tamil & Indic accuracy)</option>
                  <option value="Xenova/whisper-tiny">Multilingual Tiny (~40MB · Fastest)</option>
                  <option value="Xenova/whisper-tiny.en">English Only Tiny (~40MB)</option>
                </select>
              ) : (
                <div className="flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#64748b] shrink-0" />
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => {
                      const val = e.target.value;
                      setApiKey(val);
                      try {
                        localStorage.setItem(`videocut_key_${provider}`, val);
                      } catch {}
                    }}
                    placeholder={provider === "groq" ? "Paste Groq API key (gsk_...)" : "Paste OpenAI key (sk-...)"}
                    className="w-full rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[11.5px] text-[#0f172a] outline-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Caption Styles Picker Box (Screenshots 2 & 4) */}
        {mode !== "reframe" && (
          <div className="mt-4 rounded-2xl bg-[#f4f6f9] border border-[#eef0f4] p-3">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTemplateTab("quick")}
                  className={`px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-colors ${
                    templateTab === "quick"
                      ? "bg-white text-[#0f172a] shadow-sm"
                      : "text-[#64748b] hover:text-[#0f172a]"
                  }`}
                >
                  Quick start
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateTab("mine")}
                  className={`px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-colors ${
                    templateTab === "mine"
                      ? "bg-white text-[#0f172a] shadow-sm"
                      : "text-[#64748b] hover:text-[#0f172a]"
                  }`}
                >
                  My templates
                </button>
              </div>
              {templateTab === "quick" && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={pageIdx === 0}
                    onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                    className="w-6 h-6 rounded-md flex items-center justify-center text-[#64748b] hover:bg-white disabled:opacity-35"
                    aria-label="Previous templates"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={pageIdx >= totalPages - 1}
                    onClick={() => setPageIdx((p) => Math.min(totalPages - 1, p + 1))}
                    className="w-6 h-6 rounded-md flex items-center justify-center text-[#64748b] hover:bg-white disabled:opacity-35"
                    aria-label="Next templates"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {templateTab === "quick" ? (
              <div className="grid grid-cols-3 gap-2">
                {pagePresets.map((p) => (
                  <CaptionStyleCard
                    key={p.id}
                    preset={p}
                    active={captionStyle.preset === p.id}
                    onClick={() => setCaptionStyle((prev) => ({ ...prev, ...p.patch, enabled: true }))}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#64748b]">Saved caption styles</span>
                  <button
                    type="button"
                    onClick={() => {
                      const label =
                        CAPTION_PRESETS.find((x) => x.id === captionStyle.preset)?.label || "Custom";
                      setCustomTemplates(
                        saveCustomTemplate({
                          id: `tpl_${Date.now()}`,
                          label: `${label} (${captionStyle.font})`,
                          style: captionStyle,
                        }),
                      );
                    }}
                    className="text-[11px] font-semibold text-[#0f172a] bg-white border border-[#e5e7eb] rounded-lg px-2 py-1 hover:bg-[#f9fafb]"
                  >
                    + Save current style
                  </button>
                </div>
                {customTemplates.length === 0 ? (
                  <div className="h-[130px] flex items-center justify-center text-center text-[12px] text-[#64748b] px-4">
                    Pick any Quick start template and save it here for 1-click reuse.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 max-h-[175px] overflow-y-auto">
                    {customTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className={`flex items-center justify-between gap-1 rounded-xl border px-2.5 py-2 bg-white ${
                          captionStyle.preset === tpl.style.preset &&
                          captionStyle.highlightColor === tpl.style.highlightColor
                            ? "border-[#3b82f6]"
                            : "border-[#e5e7eb]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setCaptionStyle(tpl.style)}
                          className="text-left text-[11px] font-semibold text-[#0f172a] truncate flex-1"
                        >
                          {tpl.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomTemplates(deleteCustomTemplate(tpl.id))}
                          className="text-[#94a3b8] hover:text-rose-500 p-0.5"
                          aria-label="Remove template"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Bottom Action Row + Sliders Options Popover (Screenshot 3) */}
        <div className="mt-5 relative flex items-center justify-between gap-2">
          {/* Auto post: Off v */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setAutoPostMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#374151] hover:text-[#0f172a] px-2 py-1.5 rounded-lg hover:bg-[#f3f4f6] transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-[#111827]" />
              <span>
                Auto post:{" "}
                <span className="text-[#64748b] font-normal">
                  {autoPost === "off"
                    ? "Off"
                    : autoPost === "utubeflow-ready"
                      ? "UTubeFlow"
                      : "Schedule"}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#64748b]" />
            </button>

            {autoPostMenuOpen && (
              <div className="absolute bottom-10 left-0 z-30 w-52 rounded-xl bg-white border border-[#e5e7eb] shadow-xl p-1 text-left">
                {(
                  [
                    ["off", "Off (Review first)"],
                    ["utubeflow-ready", "Send to UTubeFlow"],
                    ["utubeflow-schedule", "UTubeFlow Auto-Schedule"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setAutoPost(k);
                      setAutoPostMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[12px] font-medium ${
                      autoPost === k ? "bg-[#f3f4f6] text-[#0f172a]" : "text-[#4b5563] hover:bg-[#f9fafb]"
                    }`}
                  >
                    <span>{lbl}</span>
                    {autoPost === k && <Check className="w-3.5 h-3.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Options Popover Button */}
            <div ref={optionsRef} className="relative">
              <button
                type="button"
                onClick={() => setOptionsOpen((v) => !v)}
                aria-label="Clip cutting options"
                className={`w-10 h-10 rounded-xl flex items-center justify-center border transition-colors ${
                  optionsOpen
                    ? "bg-[#e5e7eb] border-[#cbd5e1] text-[#0f172a]"
                    : "bg-[#f3f4f6] border-[#e5e7eb] text-[#374151] hover:bg-[#e5e7eb]"
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {optionsOpen && (
                <div className="absolute bottom-12 right-0 sm:right-auto sm:-left-44 z-40 w-[308px] rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22)] p-4 text-left space-y-3 divide-y divide-[#f1f5f9]">
                  {mode === "shorts" && (
                    <div className="flex items-center justify-between gap-2 pt-0">
                      <div>
                        <div className="text-[13px] font-semibold text-[#0f172a]">Moments</div>
                        <div className="text-[11px] text-[#64748b]">
                          {moments === "best" ? "Auto highlights" : "Cut continuously"}
                        </div>
                      </div>
                      <select
                        value={moments}
                        onChange={(e) => setMoments(e.target.value as MomentsMode)}
                        className="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-[#0f172a] outline-none"
                      >
                        <option value="best">Best (Auto viral)</option>
                        <option value="continuous">Continuous</option>
                      </select>
                    </div>
                  )}

                  {mode === "shorts" && (
                    <div className="pt-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-semibold text-[#0f172a]">Number of shorts</div>
                          <div className="text-[11px] text-[#64748b]">
                            Estimated {estimateShortsCount(duration, shortsLength)} total
                          </div>
                        </div>
                        <select
                          value={clipCount === "auto" ? "auto" : [3, 5, 10, 15, 20].includes(clipCount) ? String(clipCount) : "custom"}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "auto") setClipCount("auto");
                            else if (v === "custom") setClipCount(customCount);
                            else setClipCount(Number(v));
                          }}
                          className="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-[#0f172a] outline-none"
                        >
                          <option value="auto">Auto</option>
                          <option value="3">3 shorts</option>
                          <option value="5">5 shorts</option>
                          <option value="10">10 shorts</option>
                          <option value="15">15 shorts</option>
                          <option value="20">20 shorts</option>
                          <option value="custom">Custom…</option>
                        </select>
                      </div>
                      {clipCount !== "auto" && ![3, 5, 10, 15, 20].includes(clipCount) && (
                        <div className="flex items-center justify-between gap-2 bg-[#f8fafc] rounded-lg px-2.5 py-1.5">
                          <span className="text-[11px] text-[#64748b]">Exact count (1–50):</span>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={clipCount}
                            onChange={(e) => {
                              const n = Math.max(1, Math.min(50, Number(e.target.value) || 1));
                              setCustomCount(n);
                              setClipCount(n);
                            }}
                            className="w-16 rounded border border-[#e5e7eb] bg-white px-2 py-0.5 text-xs font-mono text-right"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {mode === "shorts" && (
                    <div className="pt-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-semibold text-[#0f172a]">Shorts length</div>
                          <div className="text-[11px] text-[#64748b]">Seconds per short</div>
                        </div>
                        <select
                          value={shortsLength === "auto" ? "auto" : [15, 30, 45, 60, 90].includes(shortsLength) ? String(shortsLength) : "custom"}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "auto") setShortsLength("auto");
                            else if (v === "custom") setShortsLength(customLen);
                            else setShortsLength(Number(v));
                          }}
                          className="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-[#0f172a] outline-none"
                        >
                          <option value="auto">Auto</option>
                          <option value="15">15s</option>
                          <option value="30">30s</option>
                          <option value="45">45s</option>
                          <option value="60">60s</option>
                          <option value="90">90s</option>
                          <option value="custom">Custom (s)…</option>
                        </select>
                      </div>
                      {shortsLength !== "auto" && ![15, 30, 45, 60, 90].includes(shortsLength) && (
                        <div className="flex items-center justify-between gap-2 bg-[#f8fafc] rounded-lg px-2.5 py-1.5">
                          <span className="text-[11px] text-[#64748b]">Duration (10–180s):</span>
                          <input
                            type="number"
                            min={10}
                            max={180}
                            value={shortsLength}
                            onChange={(e) => {
                              const n = Math.max(10, Math.min(180, Number(e.target.value) || 30));
                              setCustomLen(n);
                              setShortsLength(n);
                            }}
                            className="w-16 rounded border border-[#e5e7eb] bg-white px-2 py-0.5 text-xs font-mono text-right"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Aspect ratio */}
                  <div className="flex items-center justify-between gap-2 pt-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[#0f172a]">Aspect ratio</div>
                      <div className="text-[11px] text-[#64748b]">Smart reframe to fit</div>
                    </div>
                    <select
                      value={aspect}
                      onChange={(e) => setAspect(e.target.value as Aspect)}
                      className="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-[#0f172a] outline-none"
                    >
                      <option value="9:16">9:16</option>
                      <option value="1:1">1:1</option>
                      <option value="4:5">4:5</option>
                      <option value="16:9">16:9</option>
                      <option value="original">Original</option>
                    </select>
                  </div>

                  {mode !== "reframe" && (
                    <div className="flex items-center justify-between gap-2 pt-3">
                      <span className="text-[13px] font-semibold text-[#0f172a]">Captions</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={captionsEnabled}
                        onClick={() => setCaptionsEnabled((v) => !v)}
                        className={`relative w-10 h-5 rounded-full transition-colors ${
                          captionsEnabled ? "bg-[#3b82f6]" : "bg-[#cbd5e1]"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                            captionsEnabled ? "translate-x-5" : ""
                          }`}
                        />
                      </button>
                    </div>
                  )}

                  {mode === "shorts" && (
                    <div className="flex items-center justify-between gap-2 pt-3">
                      <div>
                        <div className="text-[13px] font-semibold text-[#0f172a]">Intro title</div>
                        <div className="text-[11px] text-[#64748b]">TikTok-style title overlay</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={introTitle}
                        onClick={() => setIntroTitle((v) => !v)}
                        className={`relative w-10 h-5 rounded-full transition-colors ${
                          introTitle ? "bg-[#3b82f6]" : "bg-[#cbd5e1]"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                            introTitle ? "translate-x-5" : ""
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Generate CTA */}
            <button
              type="button"
              onClick={handleSubmit}
              className="h-10 px-5 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {mode === "shorts"
                ? `Generate ~${estimatedTotal} short${estimatedTotal === 1 ? "" : "s"}`
                : mode === "captions"
                  ? "Generate captions"
                  : "Reframe video"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
