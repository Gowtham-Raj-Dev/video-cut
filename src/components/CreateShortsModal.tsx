"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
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
  Type,
  X,
  Zap,
} from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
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
  CAPTION_FONTS,
  CAPTION_PRESETS,
  CaptionFontId,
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
    title: "Create Shorts",
    subtitle: "Extract viral clips or continuous parts with smart reframing",
    previewHint: "Cuts vertical Shorts with voice captions & speaker centering",
    icon: Layers,
  },
  captions: {
    label: "Captions",
    title: "Auto Captions",
    subtitle: "Add animated word-by-word captions to your full video",
    previewHint: "Keeps full timeline and burns animated subtitles",
    icon: CaptionsIcon,
  },
  reframe: {
    label: "Reframe",
    title: "Smart Reframe",
    subtitle: "Adapt any landscape video to 9:16, 1:1, or 4:5",
    previewHint: "Tracks speaker position and adapts frame size",
    icon: Scan,
  },
};

function CaptionStyleCard({
  preset,
  active,
  fontOverride,
  onClick,
}: {
  preset: CaptionPresetMeta;
  active: boolean;
  fontOverride?: CaptionFontId;
  onClick: () => void;
}) {
  const { patch } = preset;
  const isPill = patch.animation === "pill";
  const isLightCard = patch.preset === "cyan-pill";
  const isDarkPill = patch.preset === "dark-pill";
  const fontFamily = resolveCaptionFontFamily(active && fontOverride ? fontOverride : patch.font);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative h-[64px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center text-center transition-all overflow-hidden ${
        active
          ? "bg-[#eff6ff] border-2 border-[#2563eb] shadow-[0_0_0_2px_rgba(37,99,235,0.12)]"
          : "bg-[#edf0f5] border border-transparent hover:border-[#cbd5e1] hover:bg-[#e5e9f0]"
      }`}
      title={`${preset.label} — ${preset.hint}`}
    >
      {preset.badge && <span className="text-[10px] leading-none mb-0.5 select-none">{preset.badge}</span>}
      {isLightCard ? (
        <div className="rounded-md bg-white px-2 py-1 shadow-sm leading-[1.12]">
          <div className="text-[9px] font-extrabold text-[#0f172a]" style={{ fontFamily }}>
            The quick <span className="border-b-2 border-[#0284c7] text-[#0f172a]">brown</span>
          </div>
          <div className="text-[8.5px] font-semibold text-[#64748b]" style={{ fontFamily }}>
            fox jumps over
          </div>
        </div>
      ) : isDarkPill ? (
        <div className="rounded-md bg-[#09090b] px-2 py-1 shadow-sm leading-[1.12]">
          <div className="text-[9px] font-bold text-white" style={{ fontFamily }}>
            The quick <span className="border-b-2 border-[#38bdf8] text-white">brown</span>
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
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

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

  if (!open || !mounted) return null;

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

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/35 backdrop-blur-[3px] p-4 sm:p-6 overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Create shorts"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative my-auto w-full max-w-[475px] rounded-[26px] bg-white border border-[#e5e7eb] shadow-[0_28px_70px_-16px_rgba(15,23,42,0.28)] p-5 sm:p-6 text-[#111827] animate-scale-in">
        {/* Top bar: VideoCut badge + Close */}
        <div className="flex items-center justify-between mb-1">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#f8fafc] border border-[#e5e7eb] text-[11px] font-semibold text-[#475569]">
            <Sparkles className="w-3 h-3 text-[#0f172a]" /> VideoCut AI
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#111827] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="relative flex flex-col items-center text-center">
          <button
            type="button"
            onClick={() => setModeMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[22px] font-bold tracking-[-0.02em] text-[#0f172a] hover:opacity-80 transition-opacity"
          >
            <span>{currentModeMeta.title}</span>
            <ChevronDown className="w-4 h-4 text-[#64748b] mt-0.5" />
          </button>
          <p className="mt-0.5 text-[12.5px] text-[#64748b] max-w-xs">{currentModeMeta.subtitle}</p>

          {modeMenuOpen && (
            <div className="absolute top-9 z-40 flex items-start gap-2.5">
              <div className="w-[180px] rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_16px_40px_-10px_rgba(15,23,42,0.2)] p-1.5 text-left">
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
                        active ? "bg-[#f1f5f9] text-[#0f172a]" : "text-[#374151] hover:bg-[#f8fafc]"
                      }`}
                    >
                      <Icon className="w-4 h-4 text-[#4b5563] shrink-0" />
                      <span className="flex-1">{m.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#0f172a]" />}
                    </button>
                  );
                })}
              </div>

              <div className="hidden sm:block w-[205px] rounded-2xl bg-[#0f172a] text-white p-3 shadow-xl text-left">
                <div className="rounded-xl bg-white/10 border border-white/10 p-2.5 mb-2 flex items-center justify-center gap-3">
                  <div className="w-14 h-9 rounded bg-white/15 flex items-center justify-center text-[9px] font-mono text-white/70">
                    16:9
                  </div>
                  <span className="text-xs text-white/50">→</span>
                  <div className="w-6 h-10 rounded bg-white/25 border border-white/30 flex items-center justify-center text-[8px] font-mono font-bold">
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

          {/* Separate Language Line + Multi-Audio Track */}
          <div className="mt-3 w-full space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11.5px] font-semibold text-[#475569]">Voice language</span>
              <span className="text-[11px] font-medium text-[#64748b]">
                {sourceLanguage === "auto"
                  ? "Auto-detects any language"
                  : `${AI_LANGUAGES.find((l) => l.id === sourceLanguage)?.shortLabel ?? sourceLanguage} only (strict)`}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {AI_LANGUAGES.slice(0, 7).map((l) => {
                const active = sourceLanguage === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => handleLanguageChange(l.id)}
                    className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold whitespace-nowrap border transition-all ${
                      active
                        ? "bg-[#0f172a] text-white border-[#0f172a] shadow-sm"
                        : "bg-[#f8fafc] text-[#334155] border-[#e5e7eb] hover:border-[#cbd5e1] hover:bg-[#f1f5f9]"
                    }`}
                  >
                    {l.id === "auto" ? "Auto" : l.nativeLabel === l.shortLabel ? l.shortLabel : `${l.nativeLabel} · ${l.shortLabel}`}
                  </button>
                );
              })}

              <CustomSelect
                variant="inline"
                align="right"
                menuWidthClass="w-52"
                ariaLabel="More languages"
                placeholder="More"
                value={AI_LANGUAGES.slice(7).some((l) => l.id === sourceLanguage) ? sourceLanguage : ""}
                onChange={handleLanguageChange}
                options={AI_LANGUAGES.slice(7).map((l) => ({
                  value: l.id,
                  label: l.label,
                }))}
              />
            </div>

            {tracks.length > 1 && (
              <div className="flex items-center justify-center gap-1.5 pt-0.5 text-[12px]">
                <AudioLines className="w-3.5 h-3.5 text-[#475569]" />
                <span className="text-[#64748b]">Audio track:</span>
                <CustomSelect
                  variant="inline"
                  align="right"
                  menuWidthClass="w-52"
                  ariaLabel="Audio track"
                  value={String(audioTrack)}
                  onChange={(v) => setAudioTrack(Number(v))}
                  options={tracks.map((t) => ({
                    value: String(t.index),
                    label: `${t.languageName} (Track ${t.index + 1})`,
                    hint: t.title,
                  }))}
                />
              </div>
            )}
          </div>

          {/* Voice Engine selector */}
          <div className="mt-1.5 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setEngineMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-[#64748b] hover:text-[#0f172a] px-2.5 py-0.5 rounded-full hover:bg-[#f3f4f6] transition-colors"
            >
              <span>
                Voice engine:{" "}
                <strong className="font-medium text-[#374151]">
                  {provider === "local"
                    ? modelId === "Xenova/whisper-small"
                      ? "Small (Best Tamil)"
                      : modelId === "Xenova/whisper-base"
                        ? "Base (Tamil & Multi)"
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
                    ["groq", "Groq API (Fast)"],
                    ["openai", "OpenAI API"],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setProvider(id)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                      provider === id
                        ? "bg-[#0f172a] text-white border-[#0f172a]"
                        : "bg-white text-[#374151] border-[#e5e7eb] hover:bg-[#f1f5f9]"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {provider === "local" ? (
                <CustomSelect
                  variant="full"
                  align="left"
                  menuWidthClass="w-full"
                  ariaLabel="Local speech model"
                  value={modelId}
                  onChange={(v) => setModelId(v as WhisperModelId)}
                  options={[
                    { value: "Xenova/whisper-base", label: "Multilingual Base (~75MB)", hint: "Good for Tamil, Hindi, Telugu & Kannada" },
                    { value: "Xenova/whisper-small", label: "Multilingual Small (~240MB)", hint: "Highest Tamil & Indic voice accuracy" },
                    { value: "Xenova/whisper-tiny", label: "Multilingual Tiny (~40MB)", hint: "Fastest on-device scan" },
                    { value: "Xenova/whisper-tiny.en", label: "English Only Tiny (~40MB)", hint: "Crisp English speech" },
                  ]}
                />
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
                    className="w-full rounded-xl border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[11.5px] text-[#0f172a] outline-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Caption Styles + Font Picker */}
        {mode !== "reframe" && (
          <div className="mt-4 rounded-2xl bg-[#f4f6f9] border border-[#e5e7eb] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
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
              <>
                <div className="grid grid-cols-3 gap-2">
                  {pagePresets.map((p) => (
                    <CaptionStyleCard
                      key={p.id}
                      preset={p}
                      active={captionStyle.preset === p.id}
                      fontOverride={captionStyle.font}
                      onClick={() => setCaptionStyle((prev) => ({ ...prev, ...p.patch, enabled: true }))}
                    />
                  ))}
                </div>

                {/* Caption Font Picker (14 viral fonts) */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#e2e8f0]">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#475569]">
                    <Type className="w-3.5 h-3.5" /> Caption font
                  </span>
                  <CustomSelect
                    variant="inline"
                    align="right"
                    menuWidthClass="w-56"
                    ariaLabel="Caption font"
                    value={captionStyle.font}
                    onChange={(v) => setCaptionStyle((prev) => ({ ...prev, font: v as CaptionFontId }))}
                    options={CAPTION_FONTS.map((f) => ({
                      value: f.id,
                      label: f.label,
                      hint: f.tag,
                      fontFamily: resolveCaptionFontFamily(f.id),
                    }))}
                  />
                </div>
              </>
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
                            ? "border-[#2563eb]"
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

        {/* Bottom Bar + Custom Options Popover */}
        <div className="mt-5 relative flex items-center justify-between gap-2">
          {/* Auto post custom dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setAutoPostMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#374151] hover:text-[#0f172a] px-2.5 py-1.5 rounded-xl hover:bg-[#f3f4f6] transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-[#0f172a]" />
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
              <div className="absolute bottom-11 left-0 z-40 w-52 rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_16px_40px_-10px_rgba(15,23,42,0.2)] p-1.5 text-left">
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
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-[12px] font-medium ${
                      autoPost === k ? "bg-[#f1f5f9] text-[#0f172a]" : "text-[#4b5563] hover:bg-[#f8fafc]"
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
            {/* Options Popover */}
            <div className="relative">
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
                <div className="absolute bottom-12 right-0 sm:right-auto sm:-left-48 z-40 w-[320px] rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.25)] p-4 text-left space-y-3 divide-y divide-[#f1f5f9]">
                  {mode === "shorts" && (
                    <div className="flex items-center justify-between gap-2 pt-0">
                      <div>
                        <div className="text-[13px] font-semibold text-[#0f172a]">Moments</div>
                        <div className="text-[11px] text-[#64748b]">
                          {moments === "best" ? "Auto highlights" : "Cut continuously"}
                        </div>
                      </div>
                      <CustomSelect
                        ariaLabel="Moments"
                        menuWidthClass="w-48"
                        value={moments}
                        onChange={(v) => setMoments(v as MomentsMode)}
                        options={[
                          { value: "best", label: "Best (Auto)", hint: "Top viral highlights" },
                          { value: "continuous", label: "Continuous", hint: "Cut start to end" },
                        ]}
                      />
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
                        <CustomSelect
                          ariaLabel="Number of shorts"
                          menuWidthClass="w-44"
                          value={
                            clipCount === "auto"
                              ? "auto"
                              : [3, 5, 10, 15, 20].includes(clipCount)
                                ? String(clipCount)
                                : "custom"
                          }
                          onChange={(v) => {
                            if (v === "auto") setClipCount("auto");
                            else if (v === "custom") setClipCount(customCount);
                            else setClipCount(Number(v));
                          }}
                          options={[
                            { value: "auto", label: "Auto" },
                            { value: "3", label: "3 shorts" },
                            { value: "5", label: "5 shorts" },
                            { value: "10", label: "10 shorts" },
                            { value: "15", label: "15 shorts" },
                            { value: "20", label: "20 shorts" },
                            { value: "custom", label: "Custom…" },
                          ]}
                        />
                      </div>
                      {clipCount !== "auto" && ![3, 5, 10, 15, 20].includes(clipCount) && (
                        <div className="flex items-center justify-between gap-2 bg-[#f8fafc] rounded-xl px-3 py-1.5">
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
                            className="w-16 rounded-lg border border-[#e5e7eb] bg-white px-2 py-0.5 text-xs font-mono text-right"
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
                        <CustomSelect
                          ariaLabel="Shorts length"
                          menuWidthClass="w-44"
                          value={
                            shortsLength === "auto"
                              ? "auto"
                              : [15, 30, 45, 60, 90].includes(shortsLength)
                                ? String(shortsLength)
                                : "custom"
                          }
                          onChange={(v) => {
                            if (v === "auto") setShortsLength("auto");
                            else if (v === "custom") setShortsLength(customLen);
                            else setShortsLength(Number(v));
                          }}
                          options={[
                            { value: "auto", label: "Auto (30–60s)" },
                            { value: "15", label: "15s" },
                            { value: "30", label: "30s" },
                            { value: "45", label: "45s" },
                            { value: "60", label: "60s" },
                            { value: "90", label: "90s" },
                            { value: "custom", label: "Custom (s)…" },
                          ]}
                        />
                      </div>
                      {shortsLength !== "auto" && ![15, 30, 45, 60, 90].includes(shortsLength) && (
                        <div className="flex items-center justify-between gap-2 bg-[#f8fafc] rounded-xl px-3 py-1.5">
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
                            className="w-16 rounded-lg border border-[#e5e7eb] bg-white px-2 py-0.5 text-xs font-mono text-right"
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
                    <CustomSelect
                      ariaLabel="Aspect ratio"
                      menuWidthClass="w-44"
                      value={aspect}
                      onChange={(v) => setAspect(v as Aspect)}
                      options={[
                        { value: "9:16", label: "9:16", hint: "Shorts · Reels · TikTok" },
                        { value: "1:1", label: "1:1", hint: "Square post" },
                        { value: "4:5", label: "4:5", hint: "Instagram feed" },
                        { value: "16:9", label: "16:9", hint: "Landscape" },
                        { value: "original", label: "Original" },
                      ]}
                    />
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
                          captionsEnabled ? "bg-[#2563eb]" : "bg-[#cbd5e1]"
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
                        <div className="text-[11px] text-[#64748b]">Hook title overlay</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={introTitle}
                        onClick={() => setIntroTitle((v) => !v)}
                        className={`relative w-10 h-5 rounded-full transition-colors ${
                          introTitle ? "bg-[#2563eb]" : "bg-[#cbd5e1]"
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
    </div>,
    document.body,
  );
}
