"use client";

import { useEffect, useRef, useState } from "react";
import { saveAs } from "file-saver";
import {
  Captions,
  Download,
  FileText,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { AI_LANGUAGES, WhisperModelId, finishCaptionCues } from "@/lib/ai-transcribe";
import { hasTamil } from "@/lib/indic-text";
import { appAlert } from "@/components/CustomDialog";
import {
  CAPTION_FONTS,
  CAPTION_PRESETS,
  CaptionAnimation,
  CaptionStyle,
  SubtitleCue,
  cuesFromPlainText,
  exportSrt,
  exportVtt,
  newCueId,
  parseSubtitles,
  rechunkCues,
  resolveCaptionFontFamily,
  syncWordsTiming,
} from "@/lib/subtitles";
import { formatTime, formatTimeWithMs } from "@/lib/formatters";
import { KLAP_AFFILIATE_URL } from "@/lib/site";

const TEXT_COLORS = ["#ffffff", "#fde047", "#4ade80", "#22d3ee", "#f472b6", "#fb7185", "#000000"];
const ANIMATIONS: { id: CaptionAnimation; label: string }[] = [
  { id: "pop", label: "Word Pop" },
  { id: "pill", label: "Karaoke Pill" },
  { id: "glow", label: "Neon Glow" },
  { id: "typewriter", label: "Typewriter" },
  { id: "none", label: "Static" },
];

export interface CaptionsPanelProps {
  cues: SubtitleCue[];
  style: CaptionStyle;
  currentTime: number;
  duration: number;
  transcribing: boolean;
  aiStatus: string;
  aiProgress: number;
  aiError: string;
  activeRange?: { label: string; start: number; end: number } | null;
  onTranscribe: (opts: {
    language: string;
    modelId: WhisperModelId;
    provider: "local" | "gemini" | "groq" | "openai";
    apiKey: string;
    task: "transcribe" | "translate";
    scope: "part" | "full";
  }) => void;
  onCancelTranscribe: () => void;
  onUpdateCues: (cues: SubtitleCue[], key?: string) => void;
  onUpdateStyle: (patch: Partial<CaptionStyle>, key?: string) => void;
  onSeek: (srcTime: number) => void;
}

const inputCls =
  "w-full text-xs bg-[color:var(--card-alt)] border border-[color:var(--border)] rounded-lg px-2.5 py-1.5 text-[color:var(--fg)] outline-none focus:border-[color:var(--brand)] transition-colors";

export function CaptionsPanel({
  cues,
  style,
  currentTime,
  duration,
  transcribing,
  aiStatus,
  aiProgress,
  aiError,
  activeRange,
  onTranscribe,
  onCancelTranscribe,
  onUpdateCues,
  onUpdateStyle,
  onSeek,
}: CaptionsPanelProps) {
  const [subTab, setSubTab] = useState<"ai" | "style" | "edit">(cues.length ? "style" : "ai");
  const [language, setLanguage] = useState("auto");
  const [task, setTask] = useState<"transcribe" | "translate">("transcribe");
  const [provider, setProvider] = useState<"local" | "gemini" | "groq" | "openai">("local");
  const [modelId, setModelId] = useState<WhisperModelId>("Xenova/whisper-base");
  const [scope, setScope] = useState<"part" | "full">(activeRange ? "part" : "full");
  const [apiKey, setApiKey] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const srtInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`videocut_key_${provider}`);
      if (saved) setApiKey(saved);
      else setApiKey("");
    } catch {}
  }, [provider]);

  const saveKey = (val: string) => {
    setApiKey(val);
    try {
      if (provider !== "local") localStorage.setItem(`videocut_key_${provider}`, val);
    } catch {}
  };

  const handleImportFile = async (f: File) => {
    const text = await f.text();
    const parsed = parseSubtitles(text);
    if (!parsed.length) {
      await appAlert("Could not find any valid SRT or VTT subtitle cues in that file.", {
        title: "Invalid subtitle file",
      });
      return;
    }
    onUpdateCues(rechunkCues(parsed, style.maxWordsPerLine));
    if (!style.enabled) onUpdateStyle({ enabled: true });
    setSubTab("style");
  };

  const handlePasteImport = () => {
    const text = pasteText.trim();
    if (!text) return;
    const isTimed = text.includes("-->");
    const parsed = isTimed
      ? rechunkCues(parseSubtitles(text), style.maxWordsPerLine)
      : cuesFromPlainText(text, duration, style.maxWordsPerLine);
    if (!parsed.length) return;
    onUpdateCues(parsed);
    if (!style.enabled) onUpdateStyle({ enabled: true });
    setPasteOpen(false);
    setPasteText("");
    setSubTab("style");
  };

  const addCueAtNow = () => {
    const start = Math.max(0, Math.min(duration - 0.5, currentTime));
    const end = Math.min(duration, start + 2.2);
    const cue: SubtitleCue = {
      id: newCueId(),
      start,
      end,
      text: "New caption",
      words: syncWordsTiming("New caption", start, end),
    };
    onUpdateCues([...cues, cue].sort((a, b) => a.start - b.start));
    if (!style.enabled) onUpdateStyle({ enabled: true });
  };

  const patchCueText = (id: string, text: string) => {
    onUpdateCues(
      cues.map((c) => (c.id === id ? { ...c, text, words: syncWordsTiming(text, c.start, c.end) } : c)),
      `cue-${id}`,
    );
  };

  const removeCue = (id: string) => {
    onUpdateCues(cues.filter((c) => c.id !== id));
  };

  return (
    <div className="space-y-4">
      {/* Top enable toggle + sub-navigation */}
      <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[color:var(--card-alt)] border border-[color:var(--border)]">
        <div className="flex items-center gap-2 min-w-0">
          <Captions className="w-4 h-4 text-[color:var(--brand-fg)] shrink-0" />
          <span className="text-xs font-semibold text-[color:var(--fg)] truncate">
            {cues.length ? `${cues.length} caption cues` : "Auto Subtitles"}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={style.enabled}
          aria-label="Show captions"
          data-on={style.enabled}
          onClick={() => onUpdateStyle({ enabled: !style.enabled })}
          className="switch"
        />
      </div>

      <div className="segmented grid-cols-3">
        <div
          className="segmented-thumb"
          style={{
            width: "calc(33.333% - 2.7px)",
            transform: `translateX(${["ai", "style", "edit"].indexOf(subTab) * 100}%)`,
          }}
        />
        {(
          [
            ["ai", "Auto Read"],
            ["style", "Fonts & Style"],
            ["edit", `Text (${cues.length})`],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" data-active={subTab === k} onClick={() => setSubTab(k)} className="!py-1.5 !text-[11px]">
            {l}
          </button>
        ))}
      </div>

      {subTab === "ai" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[color:var(--brand-line)] bg-[color:var(--brand-soft)] p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[color:var(--brand-fg)] shrink-0" />
              <span className="font-display text-xs font-bold text-[color:var(--fg)]">AI Auto-Read & Caption</span>
            </div>
            <p className="text-[11px] text-[color:var(--muted)] leading-relaxed">
              Automatically listens to your video&apos;s selected audio track and generates word-synced Klap captions.{" "}
              <a
                href={KLAP_AFFILIATE_URL}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="underline font-semibold text-[color:var(--fg)]"
              >
                Try Klap.app for studio cloud accuracy ↗
              </a>
            </p>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="label">Spoken Language</span>
                <span className="text-[10px] text-[color:var(--muted)]">
                  {language === "auto" ? "Auto-detect" : `${AI_LANGUAGES.find((l) => l.id === language)?.shortLabel ?? language} only`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {AI_LANGUAGES.slice(0, 7).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    data-active={language === l.id}
                    onClick={() => {
                      setLanguage(l.id);
                      if (provider === "local") {
                        setModelId(l.id === "english" ? "Xenova/whisper-tiny.en" : "Xenova/whisper-base");
                      }
                    }}
                    className="option px-2 py-1 text-[11px] font-semibold text-[color:var(--fg)]"
                  >
                    {l.id === "auto" ? "Auto" : l.nativeLabel === l.shortLabel ? l.shortLabel : `${l.nativeLabel} ${l.shortLabel}`}
                  </button>
                ))}
              </div>
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className={inputCls}>
                {AI_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <span className="label">AI Engine</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["local", "Free Local", "On device"],
                    ["gemini", "Gemini 2.5", "Songs & Lyrics"],
                    ["groq", "Groq Fast", "API key"],
                    ["openai", "OpenAI", "API key"],
                  ] as const
                ).map(([id, title, hint]) => (
                  <button
                    key={id}
                    type="button"
                    data-active={provider === id}
                    onClick={() => setProvider(id)}
                    className="option py-2 px-1.5 text-center"
                  >
                    <span className="block text-[11px] font-bold text-[color:var(--fg)]">{title}</span>
                    <span className="block text-[9px] text-[color:var(--muted)]">{hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {provider === "local" ? (
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="label">Local Model</span>
                  <select value={modelId} onChange={(e) => setModelId(e.target.value as WhisperModelId)} className={inputCls}>
                    <option value="onnx-community/whisper-large-v3-turbo">Large-v3 Turbo (~540MB · Best Tamil &amp; Songs)</option>
                    <option value="Xenova/whisper-small">Multilingual Small (~240MB · Balanced)</option>
                    <option value="santhosh63/whisper-tamil-medium-web">Tamil Speech/Dialogue Only (~740MB)</option>
                    <option value="Xenova/whisper-base">Multilingual Base (~75MB · Light)</option>
                    <option value="Xenova/whisper-tiny">Multilingual Tiny (~40MB · Fastest)</option>
                    <option value="Xenova/whisper-tiny.en">English Only Tiny (~40MB · Crisp)</option>
                  </select>
                </label>
                {language !== "english" && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-active={task === "transcribe"}
                      onClick={() => setTask("transcribe")}
                      className="option py-1.5 px-2 text-center text-[11px] font-semibold text-[color:var(--fg)]"
                    >
                      Same language
                    </button>
                    <button
                      type="button"
                      data-active={task === "translate"}
                      onClick={() => setTask("translate")}
                      className="option py-1.5 px-2 text-center text-[11px] font-semibold text-[color:var(--fg)]"
                    >
                      Translate to EN
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <div className="label flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1">
                    <KeyRound className="w-3 h-3" />{" "}
                    {provider === "gemini" ? "Gemini API Key" : provider === "groq" ? "Groq API Key" : "OpenAI API Key"}
                  </span>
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
                    className="text-[10px] underline font-semibold text-[color:var(--brand-fg)]"
                  >
                    Get free key ↗
                  </a>
                </div>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => saveKey(e.target.value)}
                  placeholder={provider === "gemini" ? "AIza..." : provider === "groq" ? "gsk_..." : "sk-..."}
                  className={inputCls}
                />
                <span className="block text-[10px] text-[color:var(--muted)]">
                  {provider === "gemini"
                    ? "Get key at aistudio.google.com/app/apikey — stored only in your browser."
                    : "Stored only in your browser."}
                </span>
              </div>
            )}

            {activeRange && (
              <div className="space-y-1.5">
                <span className="label">Transcribe Scope</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-active={scope === "part"}
                    onClick={() => setScope("part")}
                    className="option py-2 px-2 text-center"
                  >
                    <span className="block text-[11px] font-bold text-[color:var(--fg)] truncate">{activeRange.label}</span>
                    <span className="block text-[9px] text-[color:var(--muted)]">{formatTime(activeRange.end - activeRange.start)} · Fast</span>
                  </button>
                  <button
                    type="button"
                    data-active={scope === "full"}
                    onClick={() => setScope("full")}
                    className="option py-2 px-2 text-center"
                  >
                    <span className="block text-[11px] font-bold text-[color:var(--fg)]">Full Video</span>
                    <span className="block text-[9px] text-[color:var(--muted)]">{formatTime(duration)}</span>
                  </button>
                </div>
              </div>
            )}

            {transcribing && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[color:var(--fg)] font-medium truncate">{aiStatus || "Processing…"}</span>
                  <span className="font-mono text-[color:var(--brand-fg)] shrink-0">{aiProgress}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[color:var(--card)] overflow-hidden">
                  <div
                    className="h-full rounded-full progress-stripes"
                    style={{ width: `${Math.max(6, aiProgress)}%`, backgroundColor: "var(--brand)", transition: "width 0.3s ease" }}
                  />
                </div>
              </div>
            )}

            {!transcribing && aiStatus && !aiError && (
              <div className="text-[11px] font-medium text-emerald-700 px-1">{aiStatus}</div>
            )}

            {aiError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-700 leading-relaxed">
                {aiError}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={transcribing || (provider !== "local" && !apiKey.trim())}
                onClick={() => onTranscribe({ language, modelId, provider, apiKey, task, scope: activeRange ? scope : "full" })}
                className="btn btn-primary h-10 flex-1 text-xs"
              >
                {transcribing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                {transcribing ? "Reading Audio…" : cues.length ? "Re-Generate Captions" : "Auto-Read & Add Subtitles"}
              </button>
              {transcribing && (
                <button
                  type="button"
                  onClick={onCancelTranscribe}
                  className="btn btn-secondary h-10 px-3 text-xs shrink-0 hover:!text-rose-400"
                  title="Stop and keep captions generated so far"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <span className="label">Or import subtitles / script</span>
            <input
              ref={srtInputRef}
              type="file"
              accept=".srt,.vtt,.txt"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleImportFile(e.target.files[0])}
            />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => srtInputRef.current?.click()} className="btn btn-secondary h-9 text-xs">
                <Upload className="w-3.5 h-3.5" /> Import SRT/VTT
              </button>
              <button type="button" onClick={() => setPasteOpen((v) => !v)} className="btn btn-secondary h-9 text-xs">
                <FileText className="w-3.5 h-3.5" /> Paste Script
              </button>
            </div>
            {pasteOpen && (
              <div className="space-y-2 p-2.5 rounded-xl border border-[color:var(--border)] bg-[color:var(--card-alt)]">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={4}
                  placeholder="Paste SRT/VTT timestamps OR plain script text — we'll auto-split it into animated chunks!"
                  className={`${inputCls} resize-none`}
                />
                <button type="button" onClick={handlePasteImport} className="btn btn-primary h-8 w-full text-xs">
                  Apply Text as Captions
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "style" && (
        <div className="space-y-5">
          {/* Klap Presets */}
          <div className="space-y-2">
            <span className="label">Viral Templates</span>
            <div className="grid grid-cols-2 gap-1.5">
              {CAPTION_PRESETS.map((p) => {
                const active = style.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-active={active}
                    onClick={() => onUpdateStyle({ ...p.patch, size: style.size, enabled: true })}
                    className="option p-2.5 text-left"
                  >
                    <div
                      className="text-xs font-extrabold tracking-wide truncate"
                      style={{
                        fontFamily: resolveCaptionFontFamily(p.patch.font),
                        color: p.patch.highlightColor,
                        textShadow: "0 1px 4px rgba(0,0,0,0.8)",
                      }}
                    >
                      {p.patch.uppercase ? p.label.toUpperCase() : p.label}
                    </div>
                    <div className="text-[10px] text-[color:var(--muted)] mt-0.5">{p.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font Picker */}
          <div className="space-y-2">
            <span className="label">Caption Font</span>
            <div className="grid grid-cols-2 gap-1.5">
              {CAPTION_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-active={style.font === f.id}
                  onClick={() => onUpdateStyle({ font: f.id })}
                  className="option px-2.5 py-2 text-left"
                >
                  <span
                    className="block text-[13px] text-[color:var(--fg)] truncate leading-tight"
                    style={{ fontFamily: resolveCaptionFontFamily(f.id), fontWeight: f.weight }}
                  >
                    {f.label}
                  </span>
                  <span className="block text-[9px] text-[color:var(--muted)] mt-0.5">{f.tag}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Animation */}
          <div className="space-y-2">
            <span className="label">Word Animation</span>
            <div className="grid grid-cols-3 gap-1.5">
              {ANIMATIONS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  data-active={style.animation === a.id}
                  onClick={() => onUpdateStyle({ animation: a.id })}
                  className="option py-2 px-1 text-center text-[11px] font-semibold text-[color:var(--fg)]"
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          {/* Words per line */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="label">Words per phrase</span>
              <span className="font-mono text-xs text-[color:var(--fg)]">{style.maxWordsPerLine}</span>
            </div>
            <input
              type="range"
              min={1}
              max={6}
              step={1}
              value={style.maxWordsPerLine}
              onChange={(e) => {
                const n = Number(e.target.value);
                onUpdateStyle({ maxWordsPerLine: n }, "cap-words");
                if (cues.length) onUpdateCues(rechunkCues(cues, n), "cap-rechunk");
              }}
              className="w-full"
            />
          </div>

          {/* Size & Y position */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="label">Font Size</span>
              <span className="font-mono text-xs text-[color:var(--fg)]">{style.size.toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min={1.8}
              max={10}
              step={0.2}
              value={style.size}
              onChange={(e) => onUpdateStyle({ size: Number(e.target.value) }, "cap-size")}
              className="w-full"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="label">Position (or drag on preview)</span>
              <span className="font-mono text-xs text-[color:var(--muted)]">{Math.round(style.y * 100)}%</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["Top", 0.16],
                  ["Middle", 0.5],
                  ["Bottom", 0.8],
                ] as const
              ).map(([l, y]) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => onUpdateStyle({ x: 0.5, y })}
                  className="option py-1.5 text-center text-[11px] font-semibold text-[color:var(--fg)]"
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          {/* Colors */}
          <div className="space-y-2">
            <span className="label">Active Word Highlight</span>
            <div className="flex flex-wrap items-center gap-2">
              {TEXT_COLORS.map((c) => (
                <button
                  key={`hl-${c}`}
                  type="button"
                  onClick={() => onUpdateStyle({ highlightColor: c })}
                  className={`w-6 h-6 rounded-full border ${
                    style.highlightColor === c
                      ? "ring-2 ring-[color:var(--brand)] ring-offset-2 ring-offset-[color:var(--card)]"
                      : "border-[color:var(--border-strong)]"
                  }`}
                  style={{ background: c }}
                />
              ))}
              <label className="relative w-6 h-6 rounded-full border border-[color:var(--border-strong)] overflow-hidden">
                <input
                  type="color"
                  value={style.highlightColor}
                  onChange={(e) => onUpdateStyle({ highlightColor: e.target.value }, "cap-hl")}
                  className="absolute -inset-2 w-10 h-10"
                />
              </label>
            </div>
          </div>

          <div className="space-y-2">
            <span className="label">Base Text Color</span>
            <div className="flex flex-wrap items-center gap-2">
              {TEXT_COLORS.map((c) => (
                <button
                  key={`tx-${c}`}
                  type="button"
                  onClick={() => onUpdateStyle({ color: c })}
                  className={`w-6 h-6 rounded-full border ${
                    style.color === c
                      ? "ring-2 ring-[color:var(--brand)] ring-offset-2 ring-offset-[color:var(--card)]"
                      : "border-[color:var(--border-strong)]"
                  }`}
                  style={{ background: c }}
                />
              ))}
              <label className="relative w-6 h-6 rounded-full border border-[color:var(--border-strong)] overflow-hidden">
                <input
                  type="color"
                  value={style.color}
                  onChange={(e) => onUpdateStyle({ color: e.target.value }, "cap-col")}
                  className="absolute -inset-2 w-10 h-10"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[color:var(--fg)]">ALL CAPS</span>
            <button
              type="button"
              role="switch"
              aria-checked={style.uppercase}
              data-on={style.uppercase}
              onClick={() => onUpdateStyle({ uppercase: !style.uppercase })}
              className="switch"
            />
          </div>
        </div>
      )}

      {subTab === "edit" && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={addCueAtNow} className="btn btn-primary h-8 px-2.5 text-xs flex-1">
              <Plus className="w-3.5 h-3.5" /> Add at {formatTimeWithMs(currentTime)}
            </button>
            {cues.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => saveAs(new Blob([exportSrt(cues)], { type: "text/plain;charset=utf-8" }), "subtitles.srt")}
                  className="btn btn-secondary h-8 px-2 text-[11px]"
                  title="Download SRT"
                >
                  <Download className="w-3 h-3" /> SRT
                </button>
                <button
                  type="button"
                  onClick={() => saveAs(new Blob([exportVtt(cues)], { type: "text/vtt;charset=utf-8" }), "subtitles.vtt")}
                  className="btn btn-secondary h-8 px-2 text-[11px]"
                  title="Download VTT"
                >
                  VTT
                </button>
              </>
            )}
          </div>

          {cues.some((c) => hasTamil(c.text)) && (
            <button
              type="button"
              onClick={() => onUpdateCues(finishCaptionCues(cues, "tanglish"), "tanglish")}
              className="btn btn-secondary h-8 w-full px-2.5 text-xs"
              title="Writes every Tamil word in English letters (Tanglish), keeping the timing"
            >
              தமிழ் → Tanglish (English letters)
            </button>
          )}

          {cues.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-[color:var(--border-strong)] text-center space-y-2">
              <p className="text-xs text-[color:var(--muted)]">No captions yet. Use Auto Read to transcribe automatically!</p>
              <button type="button" onClick={() => setSubTab("ai")} className="btn btn-secondary h-8 px-3 text-xs">
                <Wand2 className="w-3.5 h-3.5" /> Open Auto Read
              </button>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[46vh] overflow-y-auto pr-1">
              {cues.map((c) => {
                const active = currentTime >= c.start - 0.05 && currentTime <= c.end + 0.05;
                return (
                  <div
                    key={c.id}
                    className={`rounded-xl border p-2 space-y-1.5 transition-colors ${
                      active ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)]" : "border-[color:var(--border)] bg-[color:var(--card-alt)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSeek(c.start + 0.02)}
                        className="font-mono text-[10px] font-semibold text-[color:var(--brand-fg)] hover:underline"
                      >
                        {formatTimeWithMs(c.start)} → {formatTimeWithMs(c.end)}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeCue(c.id)}
                        className="text-[color:var(--muted)] hover:text-rose-400 p-0.5"
                        aria-label="Delete caption cue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      value={c.text}
                      onChange={(e) => patchCueText(c.id, e.target.value)}
                      className={inputCls}
                      aria-label="Caption text"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
