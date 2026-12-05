"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AudioLines,
  Captions as CaptionsIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  KeyRound,
  Layers,
  Scan,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  X,
  Zap,
} from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import { appAlert } from "@/components/CustomDialog";
import { AI_LANGUAGES, WhisperModelId, pickDefaultWhisperModel } from "@/lib/ai-transcribe";
import { KLAP_AFFILIATE_URL } from "@/lib/site";
import { describeContinuousPlan, estimateShortsCount } from "@/lib/ai-clips";
import { AudioTrackInfo } from "@/lib/audio-detector";
import { Aspect, Fit, defaultEdit, drawFrame, outputDims } from "@/lib/editor";
import { formatTime } from "@/lib/formatters";
import {
  AutoPostMode,
  CustomCaptionTemplate,
  KlapGenerationConfig,
  KlapMode,
  MomentsMode,
  RemainderMode,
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
  syncWordsTiming,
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

type EngineOptionId =
  | "gemini"
  | "local-tamil"
  | "local-turbo"
  | "local-small"
  | "local-base"
  | "local-tiny"
  | "local-tiny-en"
  | "groq"
  | "openai";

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
      className={`group relative h-[52px] rounded-xl px-2 py-1 flex flex-col items-center justify-center text-center transition-all overflow-hidden ${
        active
          ? "bg-[#eff6ff] border-2 border-[#2563eb] shadow-[0_0_0_2px_rgba(37,99,235,0.12)]"
          : "bg-[#edf0f5] border border-transparent hover:border-[#cbd5e1] hover:bg-[#e5e9f0]"
      }`}
      title={`${preset.label} — ${preset.hint}`}
    >
      {preset.badge && <span className="text-[9px] leading-none mb-0.5 select-none">{preset.badge}</span>}
      {isLightCard ? (
        <div className="rounded-md bg-white px-2 py-0.5 shadow-sm leading-[1.1]">
          <div className="text-[8.5px] font-extrabold text-[#0f172a]" style={{ fontFamily }}>
            The quick <span className="border-b-2 border-[#0284c7] text-[#0f172a]">brown</span>
          </div>
          <div className="text-[8px] font-semibold text-[#64748b]" style={{ fontFamily }}>
            fox jumps over
          </div>
        </div>
      ) : isDarkPill ? (
        <div className="rounded-md bg-[#09090b] px-2 py-0.5 shadow-sm leading-[1.1]">
          <div className="text-[8.5px] font-bold text-white" style={{ fontFamily }}>
            The quick <span className="border-b-2 border-[#38bdf8] text-white">brown</span>
          </div>
          <div className="text-[8px] font-medium text-[#94a3b8]" style={{ fontFamily }}>
            fox jumps over
          </div>
        </div>
      ) : (
        <div
          className="leading-[1.08] tracking-tight font-extrabold text-[9px] select-none"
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
          <div className="text-[8px] opacity-95">fox jumps over</div>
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

  const [provider, setProvider] = useState<"local" | "gemini" | "groq" | "openai">(initialConfig?.provider ?? "local");
  const [modelId, setModelId] = useState<WhisperModelId>(
    initialConfig?.modelId ?? pickDefaultWhisperModel(initialConfig?.sourceLanguage ?? "auto"),
  );
  const [apiKey, setApiKey] = useState(initialConfig?.apiKey ?? "");

  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>(
    initialConfig?.captionStyle ?? defaultCaptionStyle(),
  );
  const [templateTab, setTemplateTab] = useState<"quick" | "mine">("quick");
  const [pageIdx, setPageIdx] = useState(0);
  const [customTemplates, setCustomTemplates] = useState<CustomCaptionTemplate[]>([]);

  const [moments, setMoments] = useState<MomentsMode>(initialConfig?.moments ?? "best");
  const [remainderMode, setRemainderMode] = useState<RemainderMode>(initialConfig?.remainderMode ?? "auto");
  const [clipCount, setClipCount] = useState<number | "auto">(initialConfig?.clipCount ?? "auto");
  const [customCount, setCustomCount] = useState(10);
  const [shortsLength, setShortsLength] = useState<number | "auto">(initialConfig?.shortsLength ?? "auto");
  const [customLen, setCustomLen] = useState(30);
  const [aspect, setAspect] = useState<Aspect>(initialConfig?.aspect ?? "9:16");
  const [frameFit, setFrameFit] = useState<Fit>(initialConfig?.frameFit ?? "fill");
  const [autoFrame, setAutoFrame] = useState<boolean>(initialConfig?.autoFrame ?? false);
  // Auto Frame moves a cropped (fill) vertical frame; blur / bars or the original shape have nothing to move.
  useEffect(() => {
    if (autoFrame && (frameFit !== "fill" || aspect === "original" || mode !== "shorts")) setAutoFrame(false);
  }, [autoFrame, frameFit, aspect, mode]);
  const [bgColor, setBgColor] = useState<string>(initialConfig?.bgColor ?? "#000000");
  const [blurStrength, setBlurStrength] = useState<number>(initialConfig?.blurStrength ?? 25);
  const [captionsEnabled, setCaptionsEnabled] = useState(initialConfig?.captionsEnabled ?? true);
  const [introTitle, setIntroTitle] = useState(initialConfig?.introTitle ?? true);
  const [autoPost, setAutoPost] = useState<AutoPostMode>(initialConfig?.autoPost ?? "off");
  const [cachedModels, setCachedModels] = useState<Record<string, boolean>>({});

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [autoPostMenuOpen, setAutoPostMenuOpen] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [thumbDims, setThumbDims] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [thumbVersion, setThumbVersion] = useState(0);

  useEffect(() => {
    setCustomTemplates(loadCustomTemplates());
    try {
      const saved = localStorage.getItem(`videocut_key_${provider}`);
      setApiKey(saved || "");
    } catch {
      setApiKey("");
    }
  }, [provider]);

  useEffect(() => {
    if (!open || typeof caches === "undefined") return;
    caches
      .open("transformers-cache")
      .then((cache) => cache.keys())
      .then((keys) => {
        const urls = keys.map((k) => k.url);
        const ids: WhisperModelId[] = [
          "santhosh63/whisper-tamil-medium-web",
          "onnx-community/whisper-large-v3-turbo",
          "Xenova/whisper-small",
          "Xenova/whisper-base",
          "Xenova/whisper-tiny",
          "Xenova/whisper-tiny.en",
        ];
        const map: Record<string, boolean> = {};
        for (const id of ids) {
          map[id] = urls.some((u) => u.includes(id) && u.includes(".onnx"));
        }
        setCachedModels(map);
      })
      .catch(() => {});
  }, [open]);

  // Decode thumbnail into an offscreen canvas so we can render a real live Shorts preview
  useEffect(() => {
    if (!open) return;
    if (!thumbnailUrl) {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 360;
      const ctx = c.getContext("2d");
      if (ctx) {
        const grad = ctx.createLinearGradient(0, 0, 640, 360);
        grad.addColorStop(0, "#1e293b");
        grad.addColorStop(1, "#0f172a");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 640, 360);
      }
      thumbCanvasRef.current = c;
      setThumbDims({ w: 640, h: 360 });
      setThumbVersion((v) => v + 1);
      return;
    }

    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const c = document.createElement("canvas");
      c.width = img.naturalWidth || 640;
      c.height = img.naturalHeight || 360;
      const ctx = c.getContext("2d");
      if (ctx) ctx.drawImage(img, 0, 0, c.width, c.height);
      thumbCanvasRef.current = c;
      setThumbDims({ w: c.width, h: c.height });
      setThumbVersion((v) => v + 1);
    };
    img.src = thumbnailUrl;
    return () => {
      alive = false;
    };
  }, [open, thumbnailUrl]);

  // Redraw live Shorts frame + caption preview whenever frame, ratio, language, font, or style changes
  useEffect(() => {
    const c = previewCanvasRef.current;
    const src = thumbCanvasRef.current;
    if (!open || !c || !src) return;

    const sampleLine =
      sourceLanguage === "tamil"
        ? "வணக்கம் தமிழ் ஷார்ட்ஸ்"
        : sourceLanguage === "tanglish"
          ? "Vanakkam nanbargale"
          : sourceLanguage === "hindi"
          ? "नमस्ते वायरल शॉर्ट्स"
          : sourceLanguage === "telugu"
            ? "హలో తెలుగు షార్ట్స్"
            : sourceLanguage === "kannada"
              ? "ನಮಸ್ಕಾರ ಕನ್ನಡ ಶಾರ್ಟ್ಸ್"
              : "THE QUICK BROWN FOX";

    const edit = defaultEdit(5);
    edit.aspect = aspect;
    edit.fit = aspect === "original" ? "fill" : frameFit;
    edit.bgColor = bgColor;
    edit.blur = blurStrength;
    edit.captionStyle = {
      ...captionStyle,
      enabled: mode !== "reframe" && (mode === "captions" || captionsEnabled),
    };
    edit.subtitles = [
      {
        id: "preview",
        start: 0,
        end: 5,
        text: sampleLine,
        words: syncWordsTiming(sampleLine, 0, 5),
      },
    ];
    if (mode === "shorts" && introTitle) {
      edit.texts = [
        {
          id: "intro",
          text: file.name.replace(/\.[^/.]+$/, "").slice(0, 26) || "Viral Short",
          x: 0.5,
          y: 0.14,
          size: 4.5,
          color: "#ffffff",
          style: "box",
          bold: true,
          from: 0,
          to: 5,
        },
      ];
    }

    const { W, H } = outputDims(edit, thumbDims.w, thumbDims.h, 320);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    drawFrame(ctx, src, thumbDims.w, thumbDims.h, W, H, edit, 1.8, 1);
  }, [
    open,
    thumbDims,
    thumbVersion,
    aspect,
    frameFit,
    bgColor,
    blurStrength,
    captionStyle,
    captionsEnabled,
    introTitle,
    mode,
    sourceLanguage,
    file.name,
  ]);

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
      try {
        const saved = localStorage.getItem(`videocut_lang_model_v3_${lang}`) as WhisperModelId | null;
        if (saved) {
          setModelId(saved);
          return;
        }
      } catch {}
      setModelId(pickDefaultWhisperModel(lang));
    }
  };

  const engineOptionValue: EngineOptionId =
    provider === "gemini"
      ? "gemini"
      : provider === "groq"
        ? "groq"
        : provider === "openai"
          ? "openai"
          : modelId === "santhosh63/whisper-tamil-medium-web"
            ? "local-tamil"
            : modelId === "onnx-community/whisper-large-v3-turbo"
              ? "local-turbo"
              : modelId === "Xenova/whisper-small"
                ? "local-small"
                : modelId === "Xenova/whisper-tiny"
                  ? "local-tiny"
                  : modelId === "Xenova/whisper-tiny.en"
                    ? "local-tiny-en"
                    : "local-base";

  const handleEngineOptionChange = (val: string) => {
    if (val === "gemini" || val === "groq" || val === "openai") {
      setProvider(val);
      return;
    }
    setProvider("local");
    const nextModel: WhisperModelId =
      val === "local-tamil"
        ? "santhosh63/whisper-tamil-medium-web"
        : val === "local-turbo"
          ? "onnx-community/whisper-large-v3-turbo"
          : val === "local-small"
            ? "Xenova/whisper-small"
            : val === "local-tiny"
              ? "Xenova/whisper-tiny"
              : val === "local-tiny-en"
                ? "Xenova/whisper-tiny.en"
                : "Xenova/whisper-base";
    setModelId(nextModel);
    try {
      localStorage.setItem(`videocut_lang_model_v3_${sourceLanguage}`, nextModel);
    } catch {}
  };

  const cycleFrameInModal = () => {
    if (aspect === "original") return;
    if (frameFit === "fill") setFrameFit("blur");
    else if (frameFit === "blur") {
      setFrameFit("color");
      setBgColor("#000000");
    } else if (frameFit === "color" && bgColor.toLowerCase() === "#000000") {
      setBgColor("#1e293b");
    } else {
      setFrameFit("fill");
    }
  };

  const continuousPlan = useMemo(
    () => describeContinuousPlan(duration, shortsLength, clipCount, remainderMode),
    [duration, shortsLength, clipCount, remainderMode],
  );

  const estimatedTotal = useMemo(() => {
    if (mode !== "shorts") return 1;
    if (clipCount !== "auto") return clipCount;
    if (moments === "continuous") return continuousPlan.count;
    return estimateShortsCount(duration, shortsLength, moments, remainderMode);
  }, [mode, clipCount, moments, shortsLength, duration, remainderMode, continuousPlan.count]);

  const pagePresets = useMemo(() => {
    const start = pageIdx * 9;
    return CAPTION_PRESETS.slice(start, start + 9);
  }, [pageIdx]);
  const totalPages = Math.max(1, Math.ceil(CAPTION_PRESETS.length / 9));

  if (!open || !mounted) return null;

  const currentModeMeta = MODE_META[mode];
  const previewModeMeta = MODE_META[hoveredMode ?? mode];

  const handleSubmit = () => {
    if ((provider === "gemini" || provider === "groq" || provider === "openai") && !apiKey.trim()) {
      const name = provider === "gemini" ? "Gemini" : provider === "groq" ? "Groq" : "OpenAI";
      void appAlert(`Please paste your ${name} API key, or switch Voice AI back to Browser AI.`, {
        title: `${name} API key needed`,
      });
      return;
    }
    const resolvedStyle: CaptionStyle = {
      ...captionStyle,
      enabled: mode === "reframe" ? false : mode === "captions" ? true : captionsEnabled,
    };
    onGenerate({
      mode,
      sourceLanguage,
      moments,
      remainderMode,
      clipCount: clipCount === "auto" ? "auto" : Math.max(1, Math.min(50, clipCount)),
      shortsLength: shortsLength === "auto" ? "auto" : Math.max(10, Math.min(180, shortsLength)),
      rangeStart: 0,
      rangeEnd: duration,
      aspect,
      frameFit,
      autoFrame: mode === "shorts" && autoFrame && frameFit === "fill" && aspect !== "original",
      bgColor,
      blurStrength,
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

  const isWide = mode !== "reframe";
  const fitBadge =
    aspect === "original"
      ? "Original"
      : frameFit === "blur"
        ? "Center + Blur"
        : frameFit === "color"
          ? bgColor.toLowerCase() === "#000000"
            ? "Black Bars"
            : "Color Bars"
          : "Auto Fill";

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[3px] p-0 sm:p-4 overflow-hidden animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Create shorts"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`relative flex flex-col w-full ${
          isWide ? "max-w-[820px]" : "max-w-[460px]"
        } max-h-[93dvh] sm:max-h-[90vh] rounded-t-[24px] sm:rounded-[24px] bg-white border border-[#e5e7eb] shadow-[0_28px_70px_-16px_rgba(15,23,42,0.28)] overflow-hidden text-[#111827] animate-scale-in`}
      >
        {/* Compact Sticky Top Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 pt-3.5 sm:pt-4 pb-2.5 sm:pb-3 border-b border-[#f1f5f9] bg-white">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#f8fafc] border border-[#e5e7eb] text-[10.5px] sm:text-[11px] font-semibold text-[#475569] shrink-0">
            <Sparkles className="w-3 h-3 text-[#0f172a]" /> VideoCut
          </span>

          <div className="relative flex flex-col items-center min-w-0">
            <button
              type="button"
              onClick={() => setModeMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[15.5px] sm:text-[18px] font-bold tracking-[-0.02em] text-[#0f172a] hover:opacity-80 transition-opacity truncate max-w-full"
            >
              <span className="truncate">{currentModeMeta.title}</span>
              <ChevronDown className="w-4 h-4 text-[#64748b] shrink-0" />
            </button>

            {modeMenuOpen && (
              <div className="absolute top-8 left-1/2 -translate-x-1/2 z-50 flex items-start gap-2.5 max-w-[calc(100vw-2rem)]">
                <div className="w-[175px] rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_16px_40px_-10px_rgba(15,23,42,0.2)] p-1.5 text-left">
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
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium transition-colors ${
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

                <div className="hidden sm:block w-[195px] rounded-2xl bg-[#0f172a] text-white p-3 shadow-xl text-left">
                  <div className="rounded-xl bg-white/10 border border-white/10 p-2 mb-1.5 flex items-center justify-center gap-2.5">
                    <div className="w-12 h-8 rounded bg-white/15 flex items-center justify-center text-[8.5px] font-mono text-white/70">
                      16:9
                    </div>
                    <span className="text-xs text-white/50">→</span>
                    <div className="w-5 h-9 rounded bg-white/25 border border-white/30 flex items-center justify-center text-[8px] font-mono font-bold">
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

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#111827] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body: Workflow Choice + Left Preview/Cut Plan + Right Language/AI/Captions */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 sm:px-5 py-3 sm:py-3.5 space-y-3">
          {/* Explicit Workflow Question: Cut into Shorts vs Captions Only vs Reframe */}
          <div className="rounded-2xl bg-[#f8fafc] border border-[#e5e7eb] p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-bold text-[#0f172a]">
                What do you want to create?
              </span>
              <span className="text-[10.5px] font-medium text-[#64748b] hidden sm:inline">
                {mode === "shorts" && autoFrame
                  ? "Cuts Shorts · the frame moves with the speaker"
                  : mode === "shorts"
                  ? "Cuts video into vertical or square Shorts"
                  : mode === "captions"
                    ? "Keeps full video intact · adds animated captions only"
                    : "Adjusts frame & speaker tracking only"}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  {
                    id: "autoframe" as const,
                    icon: Crosshair,
                    title: "Cut + Auto Frame",
                    desc: "Frame follows speaker + captions",
                    badge: "New",
                  },
                  {
                    id: "shorts" as const,
                    icon: Scissors,
                    title: "Cut into Shorts",
                    desc: "Clips / 0s-miss parts + captions",
                  },
                  {
                    id: "captions" as const,
                    icon: CaptionsIcon,
                    title: "Captions Only",
                    desc: "No cut · full video + captions",
                  },
                  {
                    id: "reframe" as const,
                    icon: Scan,
                    title: "Reframe Only",
                    desc: "Resize 9:16 · no captions",
                  },
                ] as Array<{ id: KlapMode | "autoframe"; icon: typeof Scan; title: string; desc: string; badge?: string }>
              ).map((item) => {
                const Icon = item.icon;
                const active = item.id === "autoframe" ? mode === "shorts" && autoFrame : item.id === "shorts" ? mode === "shorts" && !autoFrame : mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.desc}
                    onClick={() => {
                      if (item.id === "autoframe") {
                        setMode("shorts");
                        if (aspect === "original") setAspect("9:16");
                        setFrameFit("fill");
                        setCaptionsEnabled(true);
                        setAutoFrame(true);
                        return;
                      }
                      setAutoFrame(false);
                      setMode(item.id);
                      if (item.id === "captions") {
                        setCaptionsEnabled(true);
                      } else if (item.id === "reframe") {
                        setCaptionsEnabled(false);
                      }
                    }}
                    className={`relative flex items-center gap-2 px-2 py-1.5 rounded-xl border text-left transition-all min-w-0 ${
                      active
                        ? "bg-[#0f172a] text-white border-[#0f172a] shadow-sm"
                        : "bg-white text-[#334155] border-[#e2e8f0] hover:border-[#cbd5e1]"
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        active ? "bg-white/15 text-white" : "bg-[#f1f5f9] text-[#0f172a]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-[11px] font-bold leading-tight">
                        <span className="truncate">{item.title}</span>
                        {item.badge && (
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-px text-[8.5px] font-bold uppercase tracking-wide ${
                              active ? "bg-white/20 text-white" : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </span>
                      <span
                        className={`block text-[9.5px] leading-tight mt-0.5 truncate ${
                          active ? "text-white/75" : "text-[#64748b]"
                        }`}
                      >
                        {item.desc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className={`grid gap-3.5 sm:gap-4 items-start ${
              isWide ? "grid-cols-1 md:grid-cols-[270px_1fr]" : "grid-cols-1"
            }`}
          >
            {/* LEFT COLUMN: Live Shorts Preview + Click-to-Adjust Frame + Cut Mode */}
            <div className="space-y-2.5 min-w-0">
              <div className="relative rounded-2xl bg-[#0f172a] border border-[#e5e7eb] p-2 flex flex-col items-center justify-center overflow-hidden">
                <div className="relative flex items-center justify-center h-[156px] sm:h-[186px] w-full">
                  <canvas
                    ref={previewCanvasRef}
                    onClick={cycleFrameInModal}
                    title={aspect === "original" ? "Preview" : "Click to adjust frame (Fill → Blur → Black → Color)"}
                    className="max-h-[152px] sm:max-h-[182px] max-w-full w-auto h-auto rounded-lg shadow-md cursor-pointer"
                  />
                </div>

              <div className="w-full flex items-center justify-between gap-2 pt-1.5 text-[10.5px] text-white/80 font-mono px-1">
                <button
                  type="button"
                  onClick={cycleFrameInModal}
                  className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-white font-sans font-semibold text-[10px] transition-colors"
                >
                  {aspect} · {fitBadge}
                </button>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Frame Layout quick buttons */}
            {aspect !== "original" && (
              <div className="flex items-center gap-1">
                {(
                  [
                    ["fill", "Fill"],
                    ["blur", "Blur"],
                    ["color", "Black"],
                  ] as const
                ).map(([fitVal, lbl]) => {
                  const active =
                    fitVal === "color"
                      ? frameFit === "color" && bgColor.toLowerCase() === "#000000"
                      : frameFit === fitVal;
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => {
                        setFrameFit(fitVal);
                        if (fitVal === "color") setBgColor("#000000");
                      }}
                      className={`flex-1 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                        active
                          ? "bg-[#0f172a] text-white border-[#0f172a]"
                          : "bg-[#f8fafc] text-[#334155] border-[#e5e7eb] hover:bg-[#f1f5f9]"
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
                <label
                  title="Center original + custom color bars"
                  className={`relative w-7 h-[26px] rounded-lg border overflow-hidden cursor-pointer flex items-center justify-center shrink-0 ${
                    frameFit === "color" && bgColor.toLowerCase() !== "#000000"
                      ? "ring-2 ring-[#0f172a]"
                      : "border-[#cbd5e1]"
                  }`}
                  style={{ backgroundColor: frameFit === "color" ? bgColor : "#1e293b" }}
                >
                  <input
                    type="color"
                    value={bgColor}
                    onChange={(e) => {
                      setFrameFit("color");
                      setBgColor(e.target.value);
                    }}
                    className="absolute -inset-2 w-10 h-10 opacity-0 cursor-pointer"
                  />
                  <span className="text-[10px] font-bold text-white drop-shadow">+</span>
                </label>
              </div>
            )}

            {/* Full-Video Captions Quick Output Shape */}
            {mode === "captions" && (
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-2.5 space-y-1.5 text-left">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10.5px] font-bold text-[#0f172a]">Full video (No cuts)</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-white border border-[#e5e7eb] text-[10px] font-semibold text-[#0f172a]">
                    {formatTime(duration)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => setAspect("original")}
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                      aspect === "original"
                        ? "bg-[#0f172a] text-white border-[#0f172a]"
                        : "bg-white text-[#334155] border-[#e2e8f0] hover:border-[#cbd5e1]"
                    }`}
                  >
                    Original Size
                  </button>
                  <button
                    type="button"
                    onClick={() => setAspect("9:16")}
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                      aspect === "9:16"
                        ? "bg-[#0f172a] text-white border-[#0f172a]"
                        : "bg-white text-[#334155] border-[#e2e8f0] hover:border-[#cbd5e1]"
                    }`}
                  >
                    9:16 Reels
                  </button>
                </div>
              </div>
            )}

            {/* Explicit Cut Mode Question */}
            {mode === "shorts" && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMoments("best")}
                    className={`px-2.5 py-1.5 rounded-xl border text-left transition-all ${
                      moments === "best"
                        ? "bg-[#0f172a] text-white border-[#0f172a] shadow-sm"
                        : "bg-[#f8fafc] text-[#334155] border-[#e5e7eb] hover:border-[#cbd5e1]"
                    }`}
                  >
                    <span className="block text-[11px] font-semibold leading-tight">Auto Viral Cuts</span>
                    <span className={`block text-[9.5px] leading-tight mt-0.5 ${moments === "best" ? "text-white/75" : "text-[#64748b]"}`}>
                      Top hook moments
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoments("continuous")}
                    className={`px-2.5 py-1.5 rounded-xl border text-left transition-all ${
                      moments === "continuous"
                        ? "bg-[#0f172a] text-white border-[#0f172a] shadow-sm"
                        : "bg-[#f8fafc] text-[#334155] border-[#e5e7eb] hover:border-[#cbd5e1]"
                    }`}
                  >
                    <span className="block text-[11px] font-semibold leading-tight">Full Video (0s miss)</span>
                    <span className={`block text-[9.5px] leading-tight mt-0.5 ${moments === "continuous" ? "text-white/75" : "text-[#64748b]"}`}>
                      {shortsLength === "auto" ? "30s" : `${shortsLength}s`} cuts · {formatTime(duration)}
                    </span>
                  </button>
                </div>

                {moments === "continuous" ? (
                  <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-2.5 space-y-2 text-left">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[10.5px] font-bold text-[#0f172a]">Cut length</span>
                      <span className="px-1.5 py-0.5 rounded-full bg-white border border-[#e5e7eb] text-[10px] font-semibold text-[#0f172a] tabular-nums">
                        {continuousPlan.count} cut{continuousPlan.count === 1 ? "" : "s"} · 0s miss
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {([30, 45, 60] as const).map((sec) => {
                        const active = (shortsLength === "auto" ? 30 : shortsLength) === sec && clipCount === "auto";
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => {
                              setShortsLength(sec);
                              setClipCount("auto");
                            }}
                            className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                              active
                                ? "bg-[#0f172a] text-white border-[#0f172a]"
                                : "bg-white text-[#334155] border-[#e2e8f0] hover:border-[#cbd5e1]"
                            }`}
                          >
                            {sec}s
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          setShortsLength(customLen);
                          setClipCount("auto");
                        }}
                        className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                          shortsLength !== "auto" && ![30, 45, 60].includes(shortsLength) && clipCount === "auto"
                            ? "bg-[#0f172a] text-white border-[#0f172a]"
                            : "bg-white text-[#334155] border-[#e2e8f0] hover:border-[#cbd5e1]"
                        }`}
                      >
                        Custom
                      </button>
                      {shortsLength !== "auto" && ![30, 45, 60].includes(shortsLength) && clipCount === "auto" && (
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
                          className="w-12 rounded-md border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-[10.5px] font-mono text-center"
                          title="Seconds per cut"
                        />
                      )}
                    </div>

                    <div className="text-[10.5px] text-[#475569] leading-snug">
                      {clipCount !== "auto" ? (
                        <>
                          Split <strong className="text-[#0f172a]">{formatTime(duration)}</strong> into{" "}
                          <strong className="text-[#0f172a]">{continuousPlan.count}</strong> equal cuts (
                          <strong className="text-[#0f172a]">{continuousPlan.perPartMixedTotalSec.toFixed(1)}s</strong> each)
                        </>
                      ) : continuousPlan.remainderSec >= 0.5 ? (
                        <>
                          {formatTime(duration)} ÷ {continuousPlan.targetLenSec}s ={" "}
                          <strong className="text-[#0f172a]">{continuousPlan.baseCount} cuts</strong> +{" "}
                          <strong className="text-amber-700">{Math.round(continuousPlan.remainderSec)}s extra</strong>
                        </>
                      ) : (
                        <>
                          {formatTime(duration)} →{" "}
                          <strong className="text-[#0f172a]">
                            {continuousPlan.count} × {Math.round(continuousPlan.perPartMixedTotalSec)}s
                          </strong>{" "}
                          clean cuts
                        </>
                      )}
                    </div>

                    {clipCount === "auto" && continuousPlan.remainderSec >= 0.5 && (
                      <div className="rounded-lg bg-white border border-[#e5e7eb] p-2 space-y-1.5">
                        <div className="text-[10px] font-semibold text-[#0f172a]">
                          Mix extra {Math.round(continuousPlan.remainderSec)}s into all {continuousPlan.baseCount} parts?
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          <button
                            type="button"
                            onClick={() => setRemainderMode("mix")}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors ${
                              continuousPlan.willMix
                                ? "bg-[#0f172a] text-white border-[#0f172a]"
                                : "bg-[#f8fafc] text-[#475569] border-[#e2e8f0] hover:bg-[#f1f5f9]"
                            }`}
                          >
                            Mix ({continuousPlan.perPartMixedTotalSec.toFixed(1)}s ea)
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemainderMode("separate")}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors ${
                              !continuousPlan.willMix
                                ? "bg-[#0f172a] text-white border-[#0f172a]"
                                : "bg-[#f8fafc] text-[#475569] border-[#e2e8f0] hover:bg-[#f1f5f9]"
                            }`}
                          >
                            +{Math.round(continuousPlan.remainderSec)}s last cut
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      <span className="text-[10px] font-semibold text-[#64748b]">Parts:</span>
                      <div className="flex items-center gap-1">
                        {(["auto", 2, 3, 4, 5] as const).map((cnt) => (
                          <button
                            key={String(cnt)}
                            type="button"
                            onClick={() => setClipCount(cnt)}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                              clipCount === cnt
                                ? "bg-[#0f172a] text-white border-[#0f172a]"
                                : "bg-white text-[#475569] border-[#e2e8f0]"
                            }`}
                          >
                            {cnt === "auto" ? "Auto" : cnt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-2.5 space-y-1.5 text-left">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-bold text-[#0f172a]">Target clip length</span>
                      <span className="text-[10px] font-semibold text-[#64748b]">~{estimatedTotal} shorts</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {(["auto", 30, 45, 60] as const).map((sec) => (
                        <button
                          key={String(sec)}
                          type="button"
                          onClick={() => setShortsLength(sec)}
                          className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                            shortsLength === sec
                              ? "bg-[#0f172a] text-white border-[#0f172a]"
                              : "bg-white text-[#334155] border-[#e2e8f0] hover:border-[#cbd5e1]"
                          }`}
                        >
                          {sec === "auto" ? "Auto" : `${sec}s`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Languages + Voice AI + Caption Styles & Fonts */}
          <div className="space-y-3 min-w-0">
            {/* Separate Language Pills + Voice AI */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#475569]">Voice language</span>
                <span className="text-[10.5px] font-medium text-[#64748b]">
                  {sourceLanguage === "auto"
                    ? "Auto-detect"
                    : `${AI_LANGUAGES.find((l) => l.id === sourceLanguage)?.shortLabel ?? sourceLanguage} only`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {AI_LANGUAGES.slice(0, 7).map((l) => {
                  const active = sourceLanguage === l.id;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => handleLanguageChange(l.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-all ${
                        active
                          ? "bg-[#0f172a] text-white border-[#0f172a] shadow-sm"
                          : "bg-[#f8fafc] text-[#334155] border-[#e5e7eb] hover:border-[#cbd5e1] hover:bg-[#f1f5f9]"
                      }`}
                    >
                      {l.id === "auto" ? "Auto" : l.nativeLabel}
                    </button>
                  );
                })}

                <CustomSelect
                  variant="inline"
                  align="left"
                  menuWidthClass="w-48"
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#475569]">
                  Voice AI
                  {provider === "local" && (
                    <>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold ${
                          cachedModels[modelId]
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-[#f1f5f9] text-[#64748b]"
                        }`}
                      >
                        {cachedModels[modelId] ? "Cached ✓" : "1-time DL"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setProvider("gemini")}
                        className="px-1.5 py-0.5 rounded-full bg-[#eef2ff] hover:bg-[#e0e7ff] text-[#1e40af] text-[9.5px] font-semibold transition-colors"
                      >
                        Use Gemini key
                      </button>
                    </>
                  )}
                </span>
                <CustomSelect
                  variant="inline"
                  align="right"
                  menuWidthClass="w-64"
                  ariaLabel="Voice AI engine"
                  value={engineOptionValue}
                  onChange={handleEngineOptionChange}
                  options={[
                    {
                      value: "gemini",
                      label: "Gemini 2.5 Flash · Songs Best",
                      hint: "Understands Tamil songs, music & lyrics cleanly (Free API key)",
                    },
                    {
                      value: "local-turbo",
                      label: `Large-v3 Turbo · Browser${cachedModels["onnx-community/whisper-large-v3-turbo"] ? " ✓" : " (~540MB)"}`,
                      hint: "Free on-device · Best offline Tamil & speech (1-time download)",
                    },
                    {
                      value: "local-small",
                      label: `Browser Small · Faster${cachedModels["Xenova/whisper-small"] ? " ✓" : " (~240MB)"}`,
                      hint: "Lighter download (~240MB) · Good clear speech",
                    },
                    {
                      value: "local-tamil",
                      label: `Tamil News Model${cachedModels["santhosh63/whisper-tamil-medium-web"] ? " ✓" : " (~740MB)"}`,
                      hint: "Speech/news dialogue only (not recommended for songs/music)",
                    },
                    {
                      value: "local-base",
                      label: `Browser Base · Light${cachedModels["Xenova/whisper-base"] ? " ✓" : " (~75MB)"}`,
                      hint: "Lightweight multi-language · Fast on slower laptops",
                    },
                    {
                      value: "local-tiny",
                      label: `Browser Tiny · Ultra-Fast${cachedModels["Xenova/whisper-tiny"] ? " ✓" : " (~40MB)"}`,
                      hint: "Quickest scan (~40MB 1-time)",
                    },
                    {
                      value: "local-tiny-en",
                      label: `Browser English · Fast${cachedModels["Xenova/whisper-tiny.en"] ? " ✓" : " (~40MB)"}`,
                      hint: "Crisp & fast English only (downloads once)",
                    },
                    { value: "groq", label: "Groq Whisper Large v3 (Instant)", hint: "5 min video in ~5 sec · Highest song lyrics accuracy (free API key)" },
                    { value: "openai", label: "OpenAI Whisper-1", hint: "Cloud transcription (API key)" },
                  ]}
                />
              </div>

              {provider === "local" && (
                <p className="text-[10px] text-[#64748b] flex flex-wrap items-center justify-between gap-1">
                  <span>Need studio cloud AI accuracy for tough audio &amp; captions?</span>
                  <a
                    href={KLAP_AFFILIATE_URL}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    onClick={(e) => e.stopPropagation()}
                    className="font-semibold text-[#0f172a] underline hover:opacity-80"
                  >
                    Try Klap.app ↗
                  </a>
                </p>
              )}

              {(provider === "gemini" || provider === "groq" || provider === "openai") && (
                <div className="space-y-1">
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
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
                      placeholder={
                        provider === "gemini"
                          ? "Paste Gemini API key (AIza...)"
                          : provider === "groq"
                            ? "Paste Groq API key (gsk_...)"
                            : "Paste OpenAI API key (sk-...)"
                      }
                      className="flex-1 min-w-[140px] rounded-xl border border-[#e5e7eb] bg-[#f8fafc] px-2.5 py-1 text-[11.5px] text-[#0f172a] outline-none focus:border-[#0f172a]"
                    />
                    <a
                      href={
                        provider === "gemini"
                          ? "https://aistudio.google.com/app/apikey"
                          : provider === "groq"
                            ? "https://console.groq.com/keys"
                            : "https://platform.openai.com/api-keys"
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="shrink-0 px-2.5 py-1 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-[10.5px] font-semibold text-[#0f172a] whitespace-nowrap transition-colors"
                    >
                      Get free key ↗
                    </a>
                  </div>
                  {provider === "gemini" && !apiKey.trim() && (
                    <p className="text-[10px] text-[#64748b] pl-5">
                      Click{" "}
                      <a
                        href="https://aistudio.google.com/app/apikey"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline font-semibold text-[#0f172a]"
                      >
                        aistudio.google.com/app/apikey
                      </a>{" "}
                      → Create API key → paste here (saved in your browser).
                    </p>
                  )}
                </div>
              )}

              {tracks.length > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#475569]">
                    <AudioLines className="w-3.5 h-3.5" /> Audio track
                  </span>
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

            {/* Caption Styles + Fonts */}
            {isWide && (
              <div className="rounded-2xl bg-[#f4f6f9] border border-[#e5e7eb] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setTemplateTab("quick")}
                      className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold transition-colors ${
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
                      className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold transition-colors ${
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
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {pagePresets.map((p) => (
                        <CaptionStyleCard
                          key={p.id}
                          preset={p}
                          active={captionStyle.preset === p.id}
                          fontOverride={captionStyle.font}
                          onClick={() =>
                            setCaptionStyle((prev) => ({
                              ...prev,
                              ...p.patch,
                              size: prev.size,
                              maxWordsPerLine: prev.maxWordsPerLine,
                              enabled: true,
                            }))
                          }
                        />
                      ))}
                    </div>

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

                    {/* Caption Size (Small / Med / Large + slider) & Auto-Wrap */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#e2e8f0]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-semibold text-[#475569] shrink-0">Size</span>
                        <div className="flex items-center gap-0.5 rounded-lg bg-white border border-[#e5e7eb] p-0.5">
                          {(
                            [
                              ["S", 2.8, "Small"],
                              ["M", 3.8, "Medium"],
                              ["L", 4.8, "Large"],
                            ] as const
                          ).map(([lbl, sz, tip]) => {
                            const active = Math.abs(captionStyle.size - sz) < 0.35;
                            return (
                              <button
                                key={lbl}
                                type="button"
                                title={tip}
                                onClick={() => setCaptionStyle((prev) => ({ ...prev, size: sz }))}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                                  active ? "bg-[#0f172a] text-white" : "text-[#475569] hover:bg-[#f1f5f9]"
                                }`}
                              >
                                {lbl}
                              </button>
                            );
                          })}
                        </div>
                        <input
                          type="range"
                          min={2.0}
                          max={6.0}
                          step={0.2}
                          value={captionStyle.size}
                          aria-label="Caption size"
                          onChange={(e) => setCaptionStyle((prev) => ({ ...prev, size: Number(e.target.value) }))}
                          className="w-20 accent-[#0f172a]"
                        />
                        <span className="text-[10px] font-mono text-[#64748b]">{captionStyle.size.toFixed(1)}%</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-[#475569]">Wrap</span>
                        <div className="flex items-center gap-0.5 rounded-lg bg-white border border-[#e5e7eb] p-0.5">
                          {([2, 3, 4] as const).map((w) => (
                            <button
                              key={w}
                              type="button"
                              title={`Auto-wrap up to ${w} words per line`}
                              onClick={() => setCaptionStyle((prev) => ({ ...prev, maxWordsPerLine: w }))}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                                captionStyle.maxWordsPerLine === w
                                  ? "bg-[#0f172a] text-white"
                                  : "text-[#475569] hover:bg-[#f1f5f9]"
                              }`}
                            >
                              {w}w
                            </button>
                          ))}
                        </div>
                      </div>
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
                      <div className="h-[155px] flex items-center justify-center text-center text-[12px] text-[#64748b] px-4">
                        Pick any Quick start template and save it here for 1-click reuse.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 max-h-[155px] overflow-y-auto">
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
          </div>
        </div>
      </div>

        {/* Sticky Bottom Footer Row */}
        <div className="shrink-0 px-4 sm:px-5 py-2.5 sm:py-3 border-t border-[#f1f5f9] bg-white relative flex flex-wrap items-center justify-between gap-2">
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
              <div className="absolute bottom-11 left-0 z-50 w-52 rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_16px_40px_-10px_rgba(15,23,42,0.2)] p-1.5 text-left">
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

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setOptionsOpen((v) => !v)}
                aria-label="Clip cutting options"
                className={`h-10 px-3 sm:px-3.5 rounded-xl flex items-center gap-1.5 border text-[12px] sm:text-[12.5px] font-semibold transition-colors ${
                  optionsOpen
                    ? "bg-[#0f172a] border-[#0f172a] text-white"
                    : "bg-[#f8fafc] border-[#e5e7eb] text-[#374151] hover:bg-[#f1f5f9]"
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Options</span>
              </button>
            </div>

            {optionsOpen &&
              mounted &&
              createPortal(
                <div
                  className="fixed inset-0 z-[115] flex items-center justify-center bg-black/35 backdrop-blur-[3px] p-4 animate-in fade-in duration-150"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Clip cutting options"
                  onClick={() => setOptionsOpen(false)}
                >
                  <div
                    className="w-full max-w-[440px] max-h-[88vh] overflow-y-auto rounded-3xl bg-white border border-[#e5e7eb] shadow-[0_28px_70px_-14px_rgba(15,23,42,0.3)] p-5 sm:p-6 text-left text-[#111827] space-y-4"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#f1f5f9]">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-xl bg-[#f1f5f9] flex items-center justify-center text-[#0f172a]">
                          <SlidersHorizontal className="w-4 h-4" />
                        </span>
                        <div>
                          <div className="text-[14.5px] font-bold text-[#0f172a]">Clip &amp; Export Options</div>
                          <div className="text-[11px] text-[#64748b]">Customize cut timing, remainder mixing &amp; overlays</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOptionsOpen(false)}
                        aria-label="Close options"
                        className="w-8 h-8 rounded-full bg-[#f8fafc] border border-[#e5e7eb] text-[#64748b] hover:text-[#0f172a] flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-3 divide-y divide-[#f1f5f9]">
                      {mode === "shorts" && (
                        <div className="flex items-center justify-between gap-3 pt-0">
                          <div>
                            <div className="text-[13px] font-semibold text-[#0f172a]">Cut mode</div>
                            <div className="text-[11px] text-[#64748b]">
                              {moments === "best" ? "Best viral moments" : "Full video (0s missed)"}
                            </div>
                          </div>
                          <CustomSelect
                            ariaLabel="Moments"
                            menuWidthClass="w-56"
                            value={moments}
                            onChange={(v) => setMoments(v as MomentsMode)}
                            options={[
                              { value: "best", label: "Auto Viral Cuts", hint: "Top viral highlights" },
                              { value: "continuous", label: "Full Video (0s miss)", hint: "Zero seconds skipped" },
                            ]}
                          />
                        </div>
                      )}

                      {mode === "shorts" && (
                        <div className="pt-3 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="text-[13px] font-semibold text-[#0f172a]">Number of shorts</div>
                              <div className="text-[11px] text-[#64748b]">
                                Estimated {estimatedTotal} cut{estimatedTotal === 1 ? "" : "s"}
                              </div>
                            </div>
                            <CustomSelect
                              ariaLabel="Number of shorts"
                              menuWidthClass="w-48"
                              value={
                                clipCount === "auto"
                                  ? "auto"
                                  : [1, 2, 3, 4, 5, 10, 15, 20].includes(clipCount)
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
                                { value: "1", label: "1 short", hint: "Single Short only" },
                                { value: "2", label: "2 shorts" },
                                { value: "3", label: "3 shorts" },
                                { value: "4", label: "4 shorts" },
                                { value: "5", label: "5 shorts" },
                                { value: "10", label: "10 shorts" },
                                { value: "15", label: "15 shorts" },
                                { value: "20", label: "20 shorts" },
                                { value: "custom", label: "Custom…" },
                              ]}
                            />
                          </div>
                          {clipCount !== "auto" && ![1, 2, 3, 4, 5, 10, 15, 20].includes(clipCount) && (
                            <div className="flex items-center justify-between gap-2 bg-[#f8fafc] rounded-xl px-3 py-2 border border-[#e2e8f0]">
                              <span className="text-[11.5px] text-[#64748b]">Exact count (1–50):</span>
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
                                className="w-16 rounded-lg border border-[#e5e7eb] bg-white px-2 py-1 text-xs font-mono text-right"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {mode === "shorts" && (
                        <div className="pt-3 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="text-[13px] font-semibold text-[#0f172a]">Shorts length</div>
                              <div className="text-[11px] text-[#64748b]">Seconds per cut</div>
                            </div>
                            <CustomSelect
                              ariaLabel="Shorts length"
                              menuWidthClass="w-48"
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
                                {
                                  value: "auto",
                                  label: moments === "continuous" ? "Auto (30s)" : "Auto (30–45s)",
                                },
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
                            <div className="flex items-center justify-between gap-2 bg-[#f8fafc] rounded-xl px-3 py-2 border border-[#e2e8f0]">
                              <span className="text-[11.5px] text-[#64748b]">Duration (10–180s):</span>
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
                                className="w-16 rounded-lg border border-[#e5e7eb] bg-white px-2 py-1 text-xs font-mono text-right"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {mode === "shorts" && moments === "continuous" && (
                        <div className="flex items-center justify-between gap-3 pt-3">
                          <div>
                            <div className="text-[13px] font-semibold text-[#0f172a]">Extra leftover seconds</div>
                            <div className="text-[11px] text-[#64748b]">
                              {continuousPlan.remainderSec >= 0.5
                                ? `${Math.round(continuousPlan.remainderSec)}s left over after ${continuousPlan.baseCount} cuts`
                                : "Mix short tail across parts or keep tail cut"}
                            </div>
                          </div>
                          <CustomSelect
                            ariaLabel="Leftover seconds handling"
                            menuWidthClass="w-56"
                            value={remainderMode}
                            onChange={(v) => setRemainderMode(v as RemainderMode)}
                            options={[
                              { value: "auto", label: "Smart Mix", hint: "Auto-spread short tail (<45%)" },
                              { value: "mix", label: "Always Mix Evenly", hint: "Spread across every part" },
                              { value: "separate", label: "Keep Final Cut", hint: "Keep leftover seconds separate" },
                            ]}
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3 pt-3">
                        <div>
                          <div className="text-[13px] font-semibold text-[#0f172a]">Aspect ratio</div>
                          <div className="text-[11px] text-[#64748b]">Smart reframe to fit</div>
                        </div>
                        <CustomSelect
                          ariaLabel="Aspect ratio"
                          menuWidthClass="w-48"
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

                      {aspect !== "original" && frameFit === "blur" && (
                        <div className="pt-3 space-y-1">
                          <div className="flex justify-between text-[12px]">
                            <span className="font-semibold text-[#0f172a]">Blur strength</span>
                            <span className="font-mono text-[#64748b]">{blurStrength}px</span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={60}
                            value={blurStrength}
                            onChange={(e) => setBlurStrength(Number(e.target.value))}
                            className="w-full"
                          />
                        </div>
                      )}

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

                    <div className="pt-3 border-t border-[#f1f5f9] flex items-center justify-between gap-3">
                      <span className="text-[11.5px] font-medium text-[#64748b]">
                        {mode === "shorts"
                          ? moments === "continuous"
                            ? `${continuousPlan.count} cuts · ~${Math.round(continuousPlan.perPartMixedTotalSec)}s · ${aspect}`
                            : `~${estimatedTotal} shorts · ${aspect}`
                          : aspect}
                      </span>
                      <button
                        type="button"
                        onClick={() => setOptionsOpen(false)}
                        className="px-4 py-2 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[12.5px] font-semibold transition-colors"
                      >
                        Apply &amp; Done
                      </button>
                    </div>
                  </div>
                </div>,
                document.body,
              )}

            <button
              type="button"
              onClick={handleSubmit}
              className="h-10 px-4 sm:px-5 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors flex-1 sm:flex-initial whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              {mode === "shorts"
                ? `Generate ~${estimatedTotal} short${estimatedTotal === 1 ? "" : "s"}`
                : mode === "captions"
                  ? "Add Captions (No Cut)"
                  : "Reframe video"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
