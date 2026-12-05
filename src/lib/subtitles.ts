/**
 * Klap-style Subtitle & Viral Caption Engine.
 * Handles word-level timing, chunking, presets, fonts, SRT/VTT import/export,
 * live canvas rendering, and export state extraction.
 */

export interface SubtitleWord {
  word: string;
  start: number; // source seconds (or output seconds after projection)
  end: number;
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
  words: SubtitleWord[];
}

export type CaptionPresetId =
  | "klap-pop"
  | "karaoke-pill"
  | "neon-cyber"
  | "comic-punch"
  | "box-clean"
  | "minimal"
  | "pink-punch"
  | "cyan-pill"
  | "dark-pill"
  | "red-impact"
  | "bebas-tall"
  | "titan-bubble"
  | "gold-cinema"
  | "neon-mint"
  | "electric-blue"
  | "coral-punch"
  | "emerald-pop"
  | "violet-neon"
  | "amber-pill"
  | "retro-typewriter"
  | "podcast-clean"
  | "frost-pill"
  | "cyber-lime"
  | "crimson-glow";

export type CaptionFontId =
  | "montserrat"
  | "bebas"
  | "anton"
  | "oswald"
  | "bangers"
  | "poppins"
  | "rubik"
  | "syne"
  | "jakarta"
  | "titan"
  | "space"
  | "bricolage"
  | "marker"
  | "playfair";

export type CaptionAnimation = "pop" | "pill" | "glow" | "typewriter" | "none";

export interface CaptionStyle {
  enabled: boolean;
  preset: CaptionPresetId;
  font: CaptionFontId;
  /** Font size as % of the frame height (e.g. 4.6). */
  size: number;
  /** Horizontal center, 0..1 of frame width. */
  x: number;
  /** Vertical center, 0..1 of frame height. */
  y: number;
  /** Punchy words per caption group (1..6, Klap default = 3). */
  maxWordsPerLine: number;
  uppercase: boolean;
  color: string;
  highlightColor: string;
  bgColor: string;
  bgOpacity: number;
  /** Outline thickness relative to font size (0..0.3). */
  strokeWidth: number;
  animation: CaptionAnimation;
}

export interface CaptionFontMeta {
  id: CaptionFontId;
  label: string;
  tag: string;
  cssVar: string;
  fallback: string;
  weight: number;
}

export const CAPTION_FONTS: CaptionFontMeta[] = [
  { id: "montserrat", label: "Montserrat", tag: "Viral Bold", cssVar: "--font-cap-montserrat", fallback: '"Montserrat", sans-serif', weight: 900 },
  { id: "bebas", label: "Bebas Neue", tag: "Tall Shorts", cssVar: "--font-cap-bebas", fallback: '"Bebas Neue", Impact, sans-serif', weight: 400 },
  { id: "anton", label: "Anton", tag: "Heavy Impact", cssVar: "--font-cap-anton", fallback: '"Anton", Impact, sans-serif', weight: 400 },
  { id: "oswald", label: "Oswald", tag: "Condensed", cssVar: "--font-cap-oswald", fallback: '"Oswald", sans-serif', weight: 700 },
  { id: "poppins", label: "Poppins", tag: "Modern Clean", cssVar: "--font-cap-poppins", fallback: '"Poppins", sans-serif', weight: 800 },
  { id: "rubik", label: "Rubik", tag: "Rounded Bold", cssVar: "--font-cap-rubik", fallback: '"Rubik", sans-serif', weight: 900 },
  { id: "bangers", label: "Bangers", tag: "Comic Pop", cssVar: "--font-cap-bangers", fallback: '"Bangers", cursive, sans-serif', weight: 400 },
  { id: "titan", label: "Titan One", tag: "Chunky Pop", cssVar: "--font-cap-titan", fallback: '"Titan One", cursive, sans-serif', weight: 400 },
  { id: "syne", label: "Syne", tag: "Bold Studio", cssVar: "--font-cap-syne", fallback: '"Syne", sans-serif', weight: 800 },
  { id: "jakarta", label: "Plus Jakarta", tag: "Crisp UI", cssVar: "--font-cap-jakarta", fallback: '"Plus Jakarta Sans", sans-serif', weight: 800 },
  { id: "space", label: "Space Grotesk", tag: "Geometric", cssVar: "--font-cap-space", fallback: '"Space Grotesk", sans-serif', weight: 700 },
  { id: "bricolage", label: "Bricolage", tag: "Creator", cssVar: "--font-heading", fallback: '"Bricolage Grotesque", sans-serif', weight: 800 },
  { id: "marker", label: "Permanent Marker", tag: "Handwritten", cssVar: "--font-cap-marker", fallback: '"Permanent Marker", cursive', weight: 400 },
  { id: "playfair", label: "Playfair Display", tag: "Editorial", cssVar: "--font-cap-playfair", fallback: '"Playfair Display", Georgia, serif', weight: 800 },
];

export interface CaptionPresetMeta {
  id: CaptionPresetId;
  label: string;
  hint: string;
  badge?: string;
  patch: Omit<CaptionStyle, "enabled" | "x" | "y" | "maxWordsPerLine">;
}

export const CAPTION_PRESETS: CaptionPresetMeta[] = [
  {
    id: "klap-pop",
    label: "Klap Pop",
    hint: "Bold yellow pop",
    badge: "⚡",
    patch: {
      preset: "klap-pop",
      font: "montserrat",
      size: 3.8,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#facc15",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.22,
      animation: "pop",
    },
  },
  {
    id: "pink-punch",
    label: "Pink Box",
    hint: "Active pink badge",
    patch: {
      preset: "pink-punch",
      font: "montserrat",
      size: 4.8,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#ffffff",
      bgColor: "#f43f5e",
      bgOpacity: 0.96,
      strokeWidth: 0.18,
      animation: "pill",
    },
  },
  {
    id: "cyan-pill",
    label: "White Card",
    hint: "Clean white card",
    patch: {
      preset: "cyan-pill",
      font: "poppins",
      size: 4.3,
      uppercase: false,
      color: "#0f172a",
      highlightColor: "#0284c7",
      bgColor: "#ffffff",
      bgOpacity: 0.96,
      strokeWidth: 0,
      animation: "pop",
    },
  },
  {
    id: "comic-punch",
    label: "Classic Yellow",
    hint: "Crisp outline yellow",
    patch: {
      preset: "comic-punch",
      font: "anton",
      size: 5.4,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#fde047",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.22,
      animation: "pop",
    },
  },
  {
    id: "karaoke-pill",
    label: "Glow Yellow",
    hint: "Yellow flash pop",
    badge: "⚡",
    patch: {
      preset: "karaoke-pill",
      font: "poppins",
      size: 4.8,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#eab308",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.2,
      animation: "glow",
    },
  },
  {
    id: "neon-cyber",
    label: "Soft Highlight",
    hint: "Lowercase yellow",
    badge: "⚡",
    patch: {
      preset: "neon-cyber",
      font: "poppins",
      size: 4.5,
      uppercase: false,
      color: "#ffffff",
      highlightColor: "#fde047",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.16,
      animation: "pop",
    },
  },
  {
    id: "minimal",
    label: "Clean White",
    hint: "Subtle drop shadow",
    patch: {
      preset: "minimal",
      font: "space",
      size: 4.4,
      uppercase: false,
      color: "#ffffff",
      highlightColor: "#ffffff",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.12,
      animation: "none",
    },
  },
  {
    id: "dark-pill",
    label: "Dark Pill",
    hint: "Black box cyan",
    patch: {
      preset: "dark-pill",
      font: "poppins",
      size: 4.3,
      uppercase: false,
      color: "#e2e8f0",
      highlightColor: "#38bdf8",
      bgColor: "#09090b",
      bgOpacity: 0.9,
      strokeWidth: 0,
      animation: "pop",
    },
  },
  {
    id: "red-impact",
    label: "Red Impact",
    hint: "Bold red highlight",
    badge: "⚡",
    patch: {
      preset: "red-impact",
      font: "montserrat",
      size: 5.0,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#ef4444",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.22,
      animation: "pop",
    },
  },
  {
    id: "box-clean",
    label: "Clean Box",
    hint: "High contrast pill",
    patch: {
      preset: "box-clean",
      font: "poppins",
      size: 4.2,
      uppercase: false,
      color: "#ffffff",
      highlightColor: "#fde047",
      bgColor: "#09090b",
      bgOpacity: 0.78,
      strokeWidth: 0,
      animation: "none",
    },
  },
  {
    id: "bebas-tall",
    label: "Bebas Tall",
    hint: "Tall Shorts style",
    patch: {
      preset: "bebas-tall",
      font: "bebas",
      size: 6.0,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#4ade80",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.2,
      animation: "pop",
    },
  },
  {
    id: "titan-bubble",
    label: "Titan Bubble",
    hint: "Chunky comic yellow",
    patch: {
      preset: "titan-bubble",
      font: "titan",
      size: 4.4,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#fb923c",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.24,
      animation: "pop",
    },
  },
  {
    id: "gold-cinema",
    label: "Gold Cinema",
    hint: "Warm luxury gold",
    badge: "✨",
    patch: {
      preset: "gold-cinema",
      font: "playfair",
      size: 3.8,
      uppercase: false,
      color: "#fefce8",
      highlightColor: "#fbbf24",
      bgColor: "#000000",
      bgOpacity: 0.45,
      strokeWidth: 0.14,
      animation: "glow",
    },
  },
  {
    id: "neon-mint",
    label: "Neon Mint",
    hint: "Fresh mint highlight",
    badge: "⚡",
    patch: {
      preset: "neon-mint",
      font: "rubik",
      size: 4.0,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#34d399",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.2,
      animation: "pop",
    },
  },
  {
    id: "electric-blue",
    label: "Electric Blue",
    hint: "Royal blue karaoke pill",
    patch: {
      preset: "electric-blue",
      font: "poppins",
      size: 3.8,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#ffffff",
      bgColor: "#2563eb",
      bgOpacity: 0.96,
      strokeWidth: 0.14,
      animation: "pill",
    },
  },
  {
    id: "coral-punch",
    label: "Coral Punch",
    hint: "Coral pop highlight",
    badge: "⚡",
    patch: {
      preset: "coral-punch",
      font: "bricolage",
      size: 4.0,
      uppercase: false,
      color: "#fff7ed",
      highlightColor: "#fb7185",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.2,
      animation: "pop",
    },
  },
  {
    id: "emerald-pop",
    label: "Emerald Box",
    hint: "Green active pill",
    patch: {
      preset: "emerald-pop",
      font: "montserrat",
      size: 3.8,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#ffffff",
      bgColor: "#059669",
      bgOpacity: 0.96,
      strokeWidth: 0.14,
      animation: "pill",
    },
  },
  {
    id: "violet-neon",
    label: "Violet Glow",
    hint: "Purple creator glow",
    badge: "⚡",
    patch: {
      preset: "violet-neon",
      font: "syne",
      size: 4.0,
      uppercase: true,
      color: "#f5f3ff",
      highlightColor: "#c084fc",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.18,
      animation: "glow",
    },
  },
  {
    id: "amber-pill",
    label: "Amber Pill",
    hint: "Warm orange pill",
    patch: {
      preset: "amber-pill",
      font: "oswald",
      size: 4.2,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#0f172a",
      bgColor: "#f59e0b",
      bgOpacity: 0.96,
      strokeWidth: 0,
      animation: "pill",
    },
  },
  {
    id: "retro-typewriter",
    label: "Typewriter",
    hint: "Word-by-word reveal",
    patch: {
      preset: "retro-typewriter",
      font: "space",
      size: 3.6,
      uppercase: false,
      color: "#f8fafc",
      highlightColor: "#38bdf8",
      bgColor: "#0f172a",
      bgOpacity: 0.85,
      strokeWidth: 0,
      animation: "typewriter",
    },
  },
  {
    id: "podcast-clean",
    label: "Podcast Clean",
    hint: "Soft rounded cream",
    patch: {
      preset: "podcast-clean",
      font: "jakarta",
      size: 3.6,
      uppercase: false,
      color: "#fef3c7",
      highlightColor: "#fcd34d",
      bgColor: "#09090b",
      bgOpacity: 0.72,
      strokeWidth: 0,
      animation: "pop",
    },
  },
  {
    id: "frost-pill",
    label: "Frost Glass",
    hint: "White pill + cobalt",
    patch: {
      preset: "frost-pill",
      font: "rubik",
      size: 3.8,
      uppercase: false,
      color: "#0f172a",
      highlightColor: "#ffffff",
      bgColor: "#0284c7",
      bgOpacity: 0.94,
      strokeWidth: 0,
      animation: "pill",
    },
  },
  {
    id: "cyber-lime",
    label: "Cyber Lime",
    hint: "Electric acid green",
    badge: "⚡",
    patch: {
      preset: "cyber-lime",
      font: "anton",
      size: 4.4,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#a3e635",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.22,
      animation: "pop",
    },
  },
  {
    id: "crimson-glow",
    label: "Crimson Glow",
    hint: "Cinematic red glow",
    patch: {
      preset: "crimson-glow",
      font: "montserrat",
      size: 4.0,
      uppercase: true,
      color: "#ffffff",
      highlightColor: "#f43f5e",
      bgColor: "#000000",
      bgOpacity: 0,
      strokeWidth: 0.18,
      animation: "glow",
    },
  },
];

export const defaultCaptionStyle = (): CaptionStyle => ({
  enabled: true,
  preset: "klap-pop",
  font: "montserrat",
  size: 3.8,
  x: 0.5,
  y: 0.78,
  maxWordsPerLine: 3,
  uppercase: true,
  color: "#ffffff",
  highlightColor: "#fde047",
  bgColor: "#000000",
  bgOpacity: 0,
  strokeWidth: 0.2,
  animation: "pop",
});

let cueCounter = 0;
export const newCueId = () => `c${Date.now().toString(36)}${(cueCounter++).toString(36)}`;

/** Resolves a CaptionFontId to a canvas-ready font-family string (including Tamil/Hindi/Telugu/Kannada fallback). */
export function resolveCaptionFontFamily(fontId: CaptionFontId): string {
  const meta = CAPTION_FONTS.find((f) => f.id === fontId) ?? CAPTION_FONTS[0];
  let resolved = meta.fallback;
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const cs = getComputedStyle(document.documentElement);
    const cssVal = cs.getPropertyValue(meta.cssVar).trim();
    if (cssVal) resolved = cssVal;
    const indic = [
      cs.getPropertyValue("--font-cap-tamil").trim(),
      cs.getPropertyValue("--font-cap-devanagari").trim(),
      cs.getPropertyValue("--font-cap-telugu").trim(),
      cs.getPropertyValue("--font-cap-kannada").trim(),
    ].filter(Boolean);
    if (indic.length) return `${resolved}, ${indic.join(", ")}, system-ui, sans-serif`;
  }
  return `${resolved}, "Noto Sans Tamil", "Noto Sans Devanagari", "Noto Sans Telugu", "Noto Sans Kannada", system-ui, sans-serif`;
}

export function getCaptionFontWeight(fontId: CaptionFontId): number {
  return (CAPTION_FONTS.find((f) => f.id === fontId) ?? CAPTION_FONTS[0]).weight;
}

/** Letters of every script the captions may use: the browser fetches the font files that cover them. */
const FONT_SAMPLE = "Aa1 தமிழ் எழுத்து हिन्दी తెలుగు ಕನ್ನಡ";
const fontJobs = new Map<string, Promise<void>>();

/**
 * A canvas never waits for a web font: until the Tamil font file has arrived it draws with whatever the
 * system has (or nothing on some phones), so captions came out missing letters. This fetches the caption
 * font and the Tamil / Hindi / Telugu / Kannada fonts (every weight used) and resolves when they are ready,
 * or after 6 s at most.
 */
export function ensureCaptionFonts(fontId: CaptionFontId): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return Promise.resolve();
  const family = resolveCaptionFontFamily(fontId);
  const weight = getCaptionFontWeight(fontId);
  const key = `${weight}|${family}`;
  let job = fontJobs.get(key);
  if (!job) {
    const loads = [weight, 600, 700, 800].map((w) => document.fonts.load(`${w} 48px ${family}`, FONT_SAMPLE).catch(() => []));
    job = Promise.race([Promise.all(loads).then(() => undefined), new Promise<void>((r) => setTimeout(r, 6000))]);
    fontJobs.set(key, job);
  }
  return job;
}

/** Splits cue text into words and interpolates proportional word timestamps across [start, end]. */
export function syncWordsTiming(text: string, start: number, end: number): SubtitleWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const safeEnd = Math.max(start + 0.15, end);
  const dur = safeEnd - start;
  const weights = tokens.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, "").length));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || tokens.length;
  let cursor = start;
  return tokens.map((word, i) => {
    const share = (weights[i] / totalWeight) * dur;
    const wStart = cursor;
    const wEnd = i === tokens.length - 1 ? safeEnd : cursor + share;
    cursor = wEnd;
    return { word, start: wStart, end: wEnd };
  });
}

/**
 * Re-chunks cues into punchy Klap-style short blocks of `maxWords` words,
 * breaking naturally on pauses (>0.45s) or sentence punctuation.
 */
export function rechunkCues(cues: SubtitleCue[], maxWords: number): SubtitleCue[] {
  const limit = Math.max(1, Math.min(8, Math.round(maxWords)));
  const allWords: SubtitleWord[] = [];
  for (const cue of cues) {
    const words = cue.words?.length ? cue.words : syncWordsTiming(cue.text, cue.start, cue.end);
    allWords.push(...words);
  }
  if (!allWords.length) return [];

  const out: SubtitleCue[] = [];
  let buf: SubtitleWord[] = [];

  const flush = () => {
    if (!buf.length) return;
    out.push({
      id: newCueId(),
      start: buf[0].start,
      end: Math.max(buf[0].start + 0.12, buf[buf.length - 1].end),
      text: buf.map((w) => w.word).join(" "),
      words: buf,
    });
    buf = [];
  };

  for (let i = 0; i < allWords.length; i++) {
    const w = allWords[i];
    const prev = buf[buf.length - 1];
    if (prev && (w.start - prev.end > 0.35 || buf.length >= limit)) {
      flush();
    }
    buf.push(w);
    if (/[.!?।]$/.test(w.word)) {
      flush();
    }
  }
  flush();
  return out;
}

/** Converts plain script text into evenly timed cues across `duration`. */
export function cuesFromPlainText(raw: string, duration: number, maxWords = 3): SubtitleCue[] {
  const clean = raw.trim();
  if (!clean) return [];
  const total = Math.max(2, duration || 10);
  const words = syncWordsTiming(clean.replace(/\n+/g, " "), 0.2, Math.max(1.0, total - 0.2));
  const pseudo: SubtitleCue = {
    id: newCueId(),
    start: words[0]?.start ?? 0,
    end: words[words.length - 1]?.end ?? total,
    text: clean,
    words,
  };
  return rechunkCues([pseudo], maxWords);
}

function parseTimestamp(ts: string): number {
  const clean = ts.trim().replace(",", ".");
  const parts = clean.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] ?? 0;
}

function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(rem).padStart(3, "0")}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(",", ".");
}

/** Parses .srt or .vtt text into SubtitleCue[]. */
export function parseSubtitles(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/^WEBVTT[^\n]*\n+/, "");
  const blocks = normalized.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes("-->"));
    if (arrowIdx < 0) continue;
    const [a, b] = lines[arrowIdx].split("-->").map((s) => s.trim().split(/\s+/)[0]);
    const start = parseTimestamp(a);
    const end = Math.max(start + 0.15, parseTimestamp(b));
    const text = lines
      .slice(arrowIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (!text) continue;
    cues.push({
      id: newCueId(),
      start,
      end,
      text,
      words: syncWordsTiming(text, start, end),
    });
  }
  return cues.sort((x, y) => x.start - y.start);
}

export function exportSrt(cues: SubtitleCue[]): string {
  return cues
    .map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text.trim()}`)
    .join("\n\n");
}

export function exportVtt(cues: SubtitleCue[]): string {
  const body = cues
    .map((c) => `${formatVttTime(c.start)} --> ${formatVttTime(c.end)}\n${c.text.trim()}`)
    .join("\n\n");
  return `WEBVTT\n\n${body}`;
}

// ---------- Canvas Rendering & Hit-Testing ----------

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(0, 0, 0, ${alpha})`;
}

export function getActiveWordIndex(cue: SubtitleCue, t: number): number {
  if (!cue.words.length) return -1;
  for (let i = 0; i < cue.words.length; i++) {
    if (t >= cue.words[i].start - 0.01 && t <= cue.words[i].end + 0.02) return i;
  }
  // If between words inside the cue, pick the nearest started word
  let best = 0;
  for (let i = 0; i < cue.words.length; i++) {
    if (t >= cue.words[i].start) best = i;
  }
  return best;
}

interface MeasuredWord {
  text: string;
  w: number;
  idx: number;
}

function layoutCueLines(
  ctx: CanvasRenderingContext2D,
  cue: SubtitleCue,
  style: CaptionStyle,
  W: number,
  px: number,
  activeWordIdx: number,
) {
  const words = cue.words.length ? cue.words : syncWordsTiming(cue.text, cue.start, cue.end);
  const visibleWords =
    style.animation === "typewriter" && activeWordIdx >= 0 ? words.slice(0, activeWordIdx + 1) : words;
  const maxLineW = W * 0.84;
  // Minimum word gap prevents heavy outlines on Tamil script from visually fusing adjacent words
  const spaceW = Math.max(px * 0.34, ctx.measureText(" ").width * 1.45);

  const lines: { items: MeasuredWord[]; width: number }[] = [];
  let cur: MeasuredWord[] = [];
  let curW = 0;

  for (let i = 0; i < visibleWords.length; i++) {
    const raw = visibleWords[i].word;
    const text = style.uppercase ? raw.toUpperCase() : raw;
    const w = ctx.measureText(text).width;
    const needed = cur.length ? curW + spaceW + w : w;
    if (cur.length && (needed > maxLineW || cur.length >= style.maxWordsPerLine)) {
      lines.push({ items: cur, width: curW });
      cur = [{ text, w, idx: i }];
      curW = w;
    } else {
      cur.push({ text, w, idx: i });
      curW = needed;
    }
  }
  if (cur.length) lines.push({ items: cur, width: curW });

  const lineH = px * 1.34;
  const maxW = Math.max(px * 2, ...lines.map((l) => l.width));
  const totalH = Math.max(lineH, lines.length * lineH);
  return { lines, lineH, maxW, totalH, spaceW };
}

export function captionBounds(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  cue: SubtitleCue,
  style: CaptionStyle,
  activeWordIdx: number,
) {
  const basePx = Math.max(8, (style.size / 100) * H);
  const font = resolveCaptionFontFamily(style.font);
  const weight = getCaptionFontWeight(style.font);
  ctx.font = `${weight} ${basePx}px ${font}`;
  let layout = layoutCueLines(ctx, cue, style, W, basePx, activeWordIdx);
  let px = basePx;

  // Smart auto-wrap width fit: shrink font dynamically if a long word or line exceeds 86% safe frame width
  const safeMaxW = W * 0.86;
  if (layout.maxW > safeMaxW && layout.maxW > 0) {
    const fitScale = Math.max(0.45, Math.min(1, safeMaxW / layout.maxW));
    px = Math.max(8, basePx * fitScale);
    ctx.font = `${weight} ${px}px ${font}`;
    layout = layoutCueLines(ctx, cue, style, W, px, activeWordIdx);
  }

  const padX = px * 0.55;
  const padY = px * 0.35;
  const w = layout.maxW + padX * 2;
  const h = layout.totalH + padY * 2;
  return {
    px,
    font,
    weight,
    layout,
    w,
    h,
    left: style.x * W - w / 2,
    top: style.y * H - h / 2,
  };
}

/** Draws a single caption cue onto `ctx` at frame size `W×H` with word-level animation. */
export function drawCaptionCue(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  cue: SubtitleCue,
  style: CaptionStyle,
  activeWordIdx: number,
) {
  if (!style.enabled || !cue.text.trim()) return;
  // Starts fetching the fonts the first time (the live preview redraws once they arrive).
  void ensureCaptionFonts(style.font);
  ctx.save();
  const B = captionBounds(ctx, W, H, cue, style, activeWordIdx);
  const { px, font, weight, layout } = B;
  const cx = style.x * W;
  const cy = style.y * H;

  ctx.font = `${weight} ${px}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Phrase-level background box (for box-clean or neon-cyber subtle backdrop)
  if (style.bgOpacity > 0 && style.animation !== "pill") {
    ctx.fillStyle = hexToRgba(style.bgColor, style.bgOpacity);
    ctx.beginPath();
    ctx.roundRect(B.left, B.top, B.w, B.h, px * 0.35);
    ctx.fill();
  }

  const startY = cy - ((layout.lines.length - 1) * layout.lineH) / 2;

  layout.lines.forEach((line, lineIdx) => {
    const lineY = startY + lineIdx * layout.lineH;
    let cursorX = cx - line.width / 2;

    for (const item of line.items) {
      const wordCx = cursorX + item.w / 2;
      const isActive = item.idx === activeWordIdx;
      const scale = isActive && style.animation === "pop" ? 1.15 : 1;

      ctx.save();
      ctx.translate(wordCx, lineY);
      if (scale !== 1) ctx.scale(scale, scale);

      // Active word karaoke pill
      if (isActive && style.animation === "pill") {
        const pillPadX = px * 0.28;
        const pillPadY = px * 0.16;
        ctx.fillStyle = hexToRgba(style.bgColor, Math.max(0.75, style.bgOpacity));
        ctx.beginPath();
        ctx.roundRect(-item.w / 2 - pillPadX, -px * 0.56 - pillPadY / 2, item.w + pillPadX * 2, px * 1.12 + pillPadY, px * 0.28);
        ctx.fill();
      }

      // Drop shadow / neon glow
      if (style.animation === "glow") {
        ctx.shadowColor = isActive ? style.highlightColor : "rgba(0, 0, 0, 0.85)";
        ctx.shadowBlur = isActive ? px * 0.55 : px * 0.2;
        ctx.shadowOffsetY = isActive ? 0 : px * 0.06;
      } else if (style.bgOpacity === 0 || style.animation === "pill") {
        ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
        ctx.shadowBlur = px * 0.16;
        ctx.shadowOffsetY = px * 0.08;
      }

      if (style.strokeWidth > 0) {
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        ctx.lineWidth = px * style.strokeWidth;
        ctx.strokeStyle = "#000000";
        ctx.strokeText(item.text, 0, 0);
      }

      ctx.fillStyle = isActive ? style.highlightColor : style.color;
      ctx.fillText(item.text, 0, 0);
      ctx.restore();

      cursorX += item.w + layout.spaceW;
    }
  });

  ctx.restore();
}

// ---------- Export Timeline Flattening ----------

export interface CaptionFrameSpan {
  start: number;
  end: number;
  cue: SubtitleCue | null;
  activeWordIdx: number;
}

/**
 * Breaks projected output cues [0..total] into discrete static visual intervals
 * (one per active word or blank gap), so FFmpeg can overlay them cleanly via ffconcat.
 */
export function collectCaptionSpans(cues: SubtitleCue[], total: number, style: CaptionStyle): CaptionFrameSpan[] {
  if (!style.enabled || !cues.length || total <= 0) return [];
  const sorted = [...cues].filter((c) => c.end > 0 && c.start < total && c.text.trim()).sort((a, b) => a.start - b.start);
  if (!sorted.length) return [];

  const spans: CaptionFrameSpan[] = [];
  let cursor = 0;

  for (const cue of sorted) {
    const cStart = Math.max(cursor, cue.start);
    const cEnd = Math.min(total, cue.end);
    if (cEnd - cStart < 0.03) continue;

    if (cStart - cursor > 0.03) {
      spans.push({ start: cursor, end: cStart, cue: null, activeWordIdx: -1 });
    }

    const words = cue.words.length ? cue.words : syncWordsTiming(cue.text, cStart, cEnd);
    const hasWordAnim = style.animation !== "none" && words.length > 1;
    if (!hasWordAnim) {
      spans.push({ start: cStart, end: cEnd, cue, activeWordIdx: words.length === 1 ? 0 : -1 });
    } else {
      let wCursor = cStart;
      for (let i = 0; i < words.length; i++) {
        const wEnd = i === words.length - 1 ? cEnd : Math.min(cEnd, Math.max(wCursor + 0.03, words[i].end));
        if (wEnd - wCursor >= 0.025) {
          spans.push({ start: wCursor, end: wEnd, cue, activeWordIdx: i });
          wCursor = wEnd;
        }
      }
      if (cEnd - wCursor >= 0.025) {
        spans.push({ start: wCursor, end: cEnd, cue, activeWordIdx: words.length - 1 });
      }
    }
    cursor = cEnd;
  }

  if (total - cursor > 0.03) {
    spans.push({ start: cursor, end: total, cue: null, activeWordIdx: -1 });
  }
  return spans;
}
