/**
 * AI Viral Clip Finder + Full-Range 0s-Gap Cutter + Clean Titles/Descriptions/Tags/Hashtags + Smart Auto-Reframe.
 */
import { Seg } from "@/lib/editor";
import { SubtitleCue } from "@/lib/subtitles";

export interface ViralClipSuggestion {
  id: string;
  start: number;
  end: number;
  score: number; // 0..100
  title: string;
  description: string;
  reason: string;
  analysis: string;
  hashtags: string[];
  tags: string[];
}

export type RemainderMode = "auto" | "mix" | "separate";

export interface FindClipsOptions {
  /** "best" = top non-overlapping viral moments; "continuous" = full range 0s-missed sequential shorts. */
  mode?: "best" | "continuous";
  /** How to handle trailing seconds in continuous mode: "auto" (mix <45%), "mix" (spread across parts), or "separate" (final tail clip). */
  remainderMode?: RemainderMode;
  /** Target clip count, or "auto" to estimate from selected range duration. */
  clipCount?: number | "auto";
  /** Target clip duration in seconds, or "auto" (35s smart sentence-aligned). */
  targetLen?: number | "auto";
  /** Optional custom range start (seconds in source video). */
  rangeStart?: number;
  /** Optional custom range end (seconds in source video). */
  rangeEnd?: number;
  /** Hint for language-appropriate summary text & hashtags. */
  language?: string;
  /** Optional source filename/title for topic hashtags and fallback titles. */
  sourceTitle?: string;
}

const HOOK_WORDS = [
  "how", "why", "what", "secret", "truth", "never", "always", "best", "worst", "top",
  "stop", "wait", "actually", "listen", "mistake", "hack", "trick", "money", "fast",
  "free", "amazing", "crazy", "important", "finally", "remember", "first", "reason", "story", "shock",
  "epdi", "eppadi", "yen", "enna", "super", "semma", "machi", "nanba", "ippo", "parunga", "unga", "theriyuma", "aana", "athu",
  "எப்படி", "ஏன்", "என்ன", "உண்மை", "ரகசியம்", "முடியாது", "பாருங்க", "கேளுங்க", "சொல்லு", "வலி", "சாவு", "வாழ்க்கை",
  "கடைசி", "அதிர்ச்சி", "மறக்காதீங்க", "தெரியுமா", "ஆனால்", "இப்போ", "நம்ம", "இல்ல", "கஷ்டம்", "சந்தோஷம்", "பயம்", "பேய்", "ராத்திரி",
  "कैसे", "क्यों", "क्या", "सच", "राज़", "सुनो", "देखो", "गलती", "ज़िंदगी", "पैसा", "हमेशा", "कभी",
  "ఎలా", "ఎందుకు", "ఏంటి", "నిజం", "రహస్యం", "చూడండి", "వినండి", "జీవితం",
  "ಹೇಗೆ", "ಯಾಕೆ", "ಏನು", "ನಿಜ", "ರಹಸ್ಯ", "ನೋಡಿ", "ಕೇಳಿ", "ಜೀವನ",
];

const STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "your", "have", "what", "when", "where", "which",
  "into", "about", "there", "their", "they", "will", "just", "like", "then", "than", "also", "very",
  "only", "more", "some", "been", "were", "here", "part", "video", "short", "shorts", "mp4", "mkv", "mov", "snapyt", "app",
  "ஒரு", "இந்த", "அந்த", "இது", "அது", "என்று", "என்ன", "ஆனால்", "மற்றும்", "கூட", "தான்", "உள்ள", "இருக்கு",
  "இல்லை", "இப்ப", "அப்ப", "நான்", "நீ", "அவன்", "அவள்", "அவர்கள்", "நம்ம", "எல்லாம்", "மாதிரி",
]);

function buildEnergyProfile(samples: Float32Array | undefined, spanDuration: number, bins = 240): number[] {
  if (!samples?.length || spanDuration <= 0) return Array(bins).fill(0.5);
  const step = Math.max(1, Math.floor(samples.length / bins));
  const out: number[] = [];
  let max = 0.001;
  for (let i = 0; i < bins; i++) {
    const a = i * step;
    const b = Math.min(samples.length, a + step);
    let sum = 0;
    for (let j = a; j < b; j++) sum += samples[j] * samples[j];
    const rms = Math.sqrt(sum / Math.max(1, b - a));
    out.push(rms);
    if (rms > max) max = rms;
  }
  return out.map((v) => v / max);
}

function windowEnergy(
  profile: number[],
  start: number,
  end: number,
  rangeStart: number,
  rangeSpan: number,
): { avg: number; peak: number } {
  if (!profile.length || rangeSpan <= 0) return { avg: 0.5, peak: 0.5 };
  const relStart = Math.max(0, start - rangeStart);
  const relEnd = Math.min(rangeSpan, end - rangeStart);
  const i0 = Math.max(0, Math.floor((relStart / rangeSpan) * profile.length));
  const i1 = Math.min(profile.length - 1, Math.ceil((relEnd / rangeSpan) * profile.length));
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (let i = i0; i <= i1; i++) {
    sum += profile[i];
    if (profile[i] > peak) peak = profile[i];
    count++;
  }
  const avg = count ? sum / count : 0.5;
  return { avg: avg * 0.65 + peak * 0.35, peak };
}

function hasTamilScript(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(text);
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function cleanTextLine(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:\-–—"'`]+/, "")
    .replace(/[\s,;\-–—]+$/, "")
    .trim();
}

/** Word- and Tamil-grapheme-safe truncation so combining vowel signs are never cut in half. */
function truncateSafe(text: string, maxChars: number): string {
  const clean = text.normalize("NFC").trim();
  if (clean.length <= maxChars) return clean;
  const words = clean.split(/\s+/);
  let out = "";
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > maxChars - 1) break;
    out = next;
  }
  if (out) return `${out}…`;
  // Fallback: avoid breaking before Tamil/Indic dependent combining vowel signs
  let end = maxChars - 1;
  while (end > 0 && /[\u0BBE-\u0BCD\u0BD7\u093E-\u094D\u0C3E-\u0C4D\u0CBE-\u0CCD\u0D3E-\u0D4D]/.test(clean[end])) {
    end--;
  }
  return `${clean.slice(0, Math.max(1, end))}…`;
}

function capitalizeSentence(text: string): string {
  if (!text) return "";
  return /^[a-z]/.test(text) ? text[0].toUpperCase() + text.slice(1) : text;
}

function generateClipTitle(cues: SubtitleCue[], fallbackIdx: number, sourceTitle?: string): string {
  const combined = cleanTextLine(
    cues
      .slice(0, 4)
      .map((c) => c.text.trim())
      .join(" "),
  );
  if (!combined) {
    const baseName = cleanTextLine(sourceTitle || "Highlight");
    return `${baseName} — Part ${fallbackIdx}`.slice(0, 72);
  }
  const sentence = cleanTextLine(combined.split(/[.!?।]/)[0] || combined);
  const base = sentence.length >= 10 ? sentence : combined;
  const words = base.split(/\s+/).slice(0, 8).join(" ");
  const polished = capitalizeSentence(cleanTextLine(words));
  return truncateSafe(polished, 62);
}

function extractKeyQuote(cues: SubtitleCue[]): string {
  if (!cues.length) return "";
  let best = cleanTextLine(cues[0].text);
  let bestRank = -1;
  for (let i = 0; i < cues.length; i++) {
    const t = cleanTextLine(cues[i].text);
    if (!t) continue;
    let r = Math.min(6, t.split(/\s+/).length);
    if (t.includes("?") || t.includes("!")) r += 5;
    if (HOOK_WORDS.some((w) => t.toLowerCase().includes(w))) r += 4;
    if (i === 0) r += 2;
    if (r > bestRank) {
      bestRank = r;
      best = t;
    }
  }
  return best.length > 68 ? `${best.slice(0, 65)}…` : best;
}

function generateTagsAndHashtags(
  cues: SubtitleCue[],
  language?: string,
  sourceTitle?: string,
  clipIndex = 0,
): { hashtags: string[]; tags: string[] } {
  const text = `${sourceTitle || ""} ${cues.map((c) => c.text).join(" ")}`;
  const isTamil = language === "tamil" || hasTamilScript(text);
  const isHindi = language === "hindi" || /[\u0900-\u097F]/.test(text);
  const isTelugu = language === "telugu" || /[\u0C00-\u0C7F]/.test(text);
  const isKannada = language === "kannada" || /[\u0C80-\u0CFF]/.test(text);

  const freq = new Map<string, number>();
  const tokens = text
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w.toLowerCase()));

  for (const tok of tokens) {
    const key = /^[a-zA-Z0-9]+$/.test(tok) ? tok.toLowerCase() : tok;
    freq.set(key, (freq.get(key) ?? 0) + 1);
  }

  const topKeywords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k]) => k);

  const baseLangTags = isTamil
    ? ["TamilShorts", "TamilReels", "Tamil", "TamilVideo", "Shorts", "TrendingTamil"]
    : isHindi
      ? ["HindiShorts", "HindiReels", "Shorts", "TrendingHindi", "ViralShorts"]
      : isTelugu
        ? ["TeluguShorts", "TeluguReels", "Shorts", "TrendingTelugu", "ViralShorts"]
        : isKannada
          ? ["KannadaShorts", "KannadaReels", "Shorts", "TrendingKannada", "ViralShorts"]
          : ["Shorts", "Reels", "ViralShorts", "YouTubeShorts", "Trending"];

  const keywordTags = topKeywords
    .map((kw) => kw.replace(/\s+/g, ""))
    .filter((kw) => kw.length >= 3 && kw.length <= 24);

  const combinedTags: string[] = [];
  for (const t of [...keywordTags.slice(0, 3), ...baseLangTags, clipIndex % 2 === 0 ? "FYP" : "Explore"]) {
    const clean = t.replace(/^#+/, "");
    if (clean && !combinedTags.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      combinedTags.push(clean);
    }
  }

  const hashtags = combinedTags.slice(0, 7).map((t) => `#${t}`);
  const tags = combinedTags.slice(0, 10).map((t) => t.replace(/([a-z])([A-Z])/g, "$1 $2"));
  return { hashtags, tags };
}

function buildYouTubeDescription(params: {
  title: string;
  cues: SubtitleCue[];
  start: number;
  end: number;
  hashtags: string[];
  language?: string;
  sourceTitle?: string;
}): string {
  const { title, cues, start, end, hashtags, language, sourceTitle } = params;
  const fullTranscript = cleanTextLine(cues.map((c) => c.text.trim()).join(" "));
  const snippet = fullTranscript ? capitalizeSentence(truncateSafe(fullTranscript, 150)) : "";
  const isTamil = language === "tamil" || hasTamilScript(`${title} ${fullTranscript}`);
  const baseName = cleanTextLine(sourceTitle || "Video");

  const summary = snippet
    ? snippet
    : isTamil
      ? `${baseName} வீடியோவின் சிறப்பான பகுதி (${fmtSec(start)} – ${fmtSec(end)}).`
      : `Watch this highlight from ${baseName} (${fmtSec(start)} – ${fmtSec(end)}).`;

  const cta = isTamil
    ? "முழு வீடியோவையும் பார்க்க சேனலை சப்ஸ்கிரைப் செய்யுங்கள்!"
    : "Subscribe for more highlights and Shorts!";

  return `${title}\n\n${summary}\n\n${cta}\n\n${hashtags.join(" ")}`.trim();
}

function buildUniqueAnalysisText(params: {
  clipIndex: number;
  cues: SubtitleCue[];
  start: number;
  end: number;
  wps: number;
  energyAvg: number;
  energyPeak: number;
  hasHook: boolean;
  hasQuestion: boolean;
  hasExclaim: boolean;
  language?: string;
  mode: "best" | "continuous";
}): { reason: string; analysis: string } {
  const { clipIndex, cues, start, end, wps, energyAvg, energyPeak, hasHook, hasQuestion, hasExclaim, language, mode } = params;
  const sampleText = cues.map((c) => c.text).join(" ");
  const isTamil = language === "tamil" || hasTamilScript(sampleText);
  const lenSec = Math.max(1, Math.round(end - start));
  const quote = extractKeyQuote(cues);
  const wordCount = cues.reduce((n, c) => n + Math.max(1, c.words?.length || c.text.split(/\s+/).length), 0);
  const variant = clipIndex % 3;

  if (isTamil) {
    const lead = quote
      ? variant === 0
        ? `“${quote}” என்ற வரி இந்த ${lenSec} வினாடி கிளிப்பின் கவனத்தை உடனே ஈர்க்கிறது.`
        : variant === 1
          ? `${fmtSec(start)}–${fmtSec(end)} பகுதியில் வரும் “${quote}” என்ற வரி ஷார்ட்ஸ் பார்வையாளர்களை நிறுத்திப் பார்க்க வைக்கும்.`
          : `“${quote}” என்ற முக்கிய வரி இந்த கிளிப்பைத் தனித்து நிற்கச் செய்கிறது.`
      : `${fmtSec(start)} முதல் ${fmtSec(end)} வரை (${lenSec} வினாடி) உள்ள இந்தப் பகுதி தனி ஷார்ட்டாகத் தெளிவாகப் பொருந்துகிறது.`;

    const mid = hasQuestion
      ? `கேள்வித் தொனியில் வருவதால் கமெண்ட் மற்றும் ரீவாட்ச் வாய்ப்பு அதிகம்.`
      : hasExclaim || energyPeak > 0.78
        ? `குரலின் உயர்ந்த அழுத்தமும் (${Math.round(energyPeak * 100)}% பீக்) உணர்ச்சி வேகமும் கடைசி வரை ஈர்க்கும்.`
        : hasHook
          ? `வலுவான ஹூக் சொற்கள் இருப்பதால் முதல் 3 வினாடிகளிலேயே ஸ்க்ரோல் செய்வதைத் தடுக்கும்.`
          : `சீரான குரல் ஆற்றலுடன் (${Math.round(energyAvg * 100)}%) கருத்து ஓட்டம் உடையாமல் செல்கிறது.`;

    const tail =
      mode === "continuous"
        ? `${wordCount > 0 ? `${wordCount} சொற்களுடன் ` : ""}தொடர்ச்சியான பகுதி #${clipIndex + 1} ஆக கட் செய்யப்பட்டுள்ளது.`
        : wps >= 2.0
          ? `வேகமான பேச்சு நடை (${wps.toFixed(1)} சொல்/வினாடி) ரீல்ஸ் மற்றும் யூடியூப் ஷார்ட்ஸில் நல்ல ரெடென்ஷன் தரும்.`
          : `தெளிவான இடைவெளிகளும் வாக்கிய முடிவும் இருப்பதால் ஷேர் செய்ய எளிதாக இருக்கும்.`;

    const reason = hasQuestion
      ? "கேள்வி ஹூக் · அதிக ரீவாட்ச்"
      : energyPeak > 0.78
        ? `உயர் குரல் பீக் (${Math.round(energyPeak * 100)}%)`
        : hasHook
          ? "கவன ஈர்ப்பு ஹூக்"
          : mode === "continuous"
            ? `முழுத் தொடர்ச்சி · ${lenSec}s`
            : `தெளிவான நடை · ${lenSec}s`;

    return { reason, analysis: `${lead} ${mid} ${tail}` };
  }

  const lead = quote
    ? variant === 0
      ? `Opens with “${quote}”, giving this ${lenSec}s clip an immediate scroll-stopping hook.`
      : variant === 1
        ? `From ${fmtSec(start)} to ${fmtSec(end)}, the line “${quote}” holds viewer attention naturally.`
        : `The standout line “${quote}” makes this ${lenSec}s clip work cleanly as a standalone Short.`
    : `Segment ${fmtSec(start)}–${fmtSec(end)} (${lenSec}s) captures a clean, self-contained beat for vertical viewing.`;

  const mid = hasQuestion
    ? `Direct questioning encourages comments and higher completion rates.`
    : energyPeak > 0.78
      ? `Strong vocal peak (${Math.round(energyPeak * 100)}% energy) adds punch through the middle.`
      : hasHook
        ? `Hook keywords early in the clip reduce first-3-second drop-off.`
        : `Steady vocal delivery (${Math.round(energyAvg * 100)}% energy) keeps pacing clear.`;

  const tail =
    mode === "continuous"
      ? `Cut as sequential Part #${clipIndex + 1}${wordCount ? ` (${wordCount} spoken words)` : ""}.`
      : wps >= 2.0
        ? `Brisk ${wps.toFixed(1)} words/sec cadence pairs well with animated captions.`
        : `Clean sentence framing gives viewers a satisfying finish.`;

  const reason = hasQuestion
    ? "Question hook · High retention"
    : energyPeak > 0.78
      ? `Vocal peak ${Math.round(energyPeak * 100)}%`
      : hasHook
        ? "Strong opening hook"
        : mode === "continuous"
          ? `Full sequence · ${lenSec}s`
          : `Clean flow · ${lenSec}s`;

  return { reason, analysis: `${lead} ${mid} ${tail}` };
}

function scoreWindow(
  clipIndex: number,
  slice: SubtitleCue[],
  start: number,
  end: number,
  rangeStart: number,
  rangeSpan: number,
  energy: number[],
  mode: "best" | "continuous",
  language?: string,
  sourceTitle?: string,
) {
  const len = Math.max(1, end - start);
  const wordCount = slice.reduce((n, c) => n + Math.max(1, c.words?.length || c.text.split(/\s+/).length), 0);
  const wps = wordCount / len;
  const openText = slice.slice(0, 2).map((c) => c.text.toLowerCase()).join(" ");
  const fullText = slice.map((c) => c.text.toLowerCase()).join(" ");

  const hookHits = HOOK_WORDS.filter((w) => openText.includes(w)).length;
  const bodyHooks = HOOK_WORDS.filter((w) => fullText.includes(w)).length;
  const hasQuestion = openText.includes("?") || fullText.includes("?");
  const hasExclaim = fullText.includes("!");
  const { avg: energyAvg, peak: energyPeak } = windowEnergy(energy, start, end, rangeStart, rangeSpan);

  let score = 62;
  score += Math.min(16, hookHits * 6 + bodyHooks * 1.5);
  if (hasQuestion) score += 6;
  if (hasExclaim) score += 4;
  if (wps >= 1.6 && wps <= 4.2) score += 8;
  else if (wps >= 0.8) score += 4;
  score += Math.round(energyAvg * 11);
  if (slice.length && /[.!?।]$/.test(slice[slice.length - 1].text.trim())) score += 3;
  score = Math.max(58, Math.min(99, Math.round(score)));

  const { reason, analysis } = buildUniqueAnalysisText({
    clipIndex,
    cues: slice,
    start,
    end,
    wps,
    energyAvg,
    energyPeak,
    hasHook: hookHits > 0,
    hasQuestion,
    hasExclaim,
    language,
    mode,
  });

  const title = generateClipTitle(slice, clipIndex + 1, sourceTitle);
  const { hashtags, tags } = generateTagsAndHashtags(slice, language, sourceTitle, clipIndex);
  const description = buildYouTubeDescription({
    title,
    cues: slice,
    start,
    end,
    hashtags,
    language,
    sourceTitle,
  });

  return { score, title, description, reason, analysis, hashtags, tags };
}

export interface ContinuousPlan {
  count: number;
  baseCount: number;
  targetLenSec: number;
  remainderSec: number;
  mixedPerPartSec: number;
  perPartMixedTotalSec: number;
  willMix: boolean;
  exactCutLengths: number[];
}

/**
 * Computes exact cut count, leftover seconds, and per-part durations for Full Video (0s miss) cuts.
 */
export function describeContinuousPlan(
  durationSec: number,
  targetLen: number | "auto" = "auto",
  clipCount: number | "auto" = "auto",
  remainderMode: RemainderMode = "auto",
): ContinuousPlan {
  const safeDur = Math.max(1, durationSec);
  const targetLenSec = targetLen === "auto" ? 30 : Math.max(10, Math.min(180, targetLen));

  if (clipCount !== "auto" && clipCount >= 1) {
    const count = Math.max(1, Math.min(120, clipCount));
    const evenLen = safeDur / count;
    return {
      count,
      baseCount: count,
      targetLenSec,
      remainderSec: 0,
      mixedPerPartSec: 0,
      perPartMixedTotalSec: evenLen,
      willMix: true,
      exactCutLengths: Array.from({ length: count }, () => evenLen),
    };
  }

  if (safeDur <= targetLenSec) {
    return {
      count: 1,
      baseCount: 1,
      targetLenSec,
      remainderSec: 0,
      mixedPerPartSec: 0,
      perPartMixedTotalSec: safeDur,
      willMix: false,
      exactCutLengths: [safeDur],
    };
  }

  const baseCount = Math.max(1, Math.floor(safeDur / targetLenSec));
  const rem = Math.max(0, safeDur - baseCount * targetLenSec);
  if (rem < 0.4) {
    const evenLen = safeDur / baseCount;
    return {
      count: baseCount,
      baseCount,
      targetLenSec,
      remainderSec: 0,
      mixedPerPartSec: 0,
      perPartMixedTotalSec: evenLen,
      willMix: false,
      exactCutLengths: Array.from({ length: baseCount }, () => evenLen),
    };
  }

  const autoMix = rem < Math.max(12, targetLenSec * 0.45);
  const willMix = remainderMode === "mix" ? true : remainderMode === "separate" ? false : autoMix;

  if (willMix) {
    const evenLen = safeDur / baseCount;
    return {
      count: baseCount,
      baseCount,
      targetLenSec,
      remainderSec: rem,
      mixedPerPartSec: rem / baseCount,
      perPartMixedTotalSec: evenLen,
      willMix: true,
      exactCutLengths: Array.from({ length: baseCount }, () => evenLen),
    };
  }

  const exactCutLengths = [...Array.from({ length: baseCount }, () => targetLenSec), rem];
  return {
    count: baseCount + 1,
    baseCount,
    targetLenSec,
    remainderSec: rem,
    mixedPerPartSec: rem / baseCount,
    perPartMixedTotalSec: safeDur / baseCount,
    willMix: false,
    exactCutLengths,
  };
}

/**
 * Estimates a sensible number of shorts from selected duration and target clip length.
 */
export function estimateShortsCount(
  durationSec: number,
  targetLen: number | "auto" = "auto",
  mode: "best" | "continuous" = "best",
  remainderMode: RemainderMode = "auto",
): number {
  if (durationSec <= 0) return 1;
  const len = targetLen === "auto" ? (mode === "continuous" ? 30 : 38) : Math.max(10, targetLen);
  if (mode === "continuous") {
    return describeContinuousPlan(durationSec, len, "auto", remainderMode).count;
  }
  return Math.max(1, Math.min(25, Math.round(durationSec / len)));
}

/**
 * Finds viral clips OR cuts the selected [rangeStart, rangeEnd] continuously without missing 1 second.
 */
export function findViralClips(
  duration: number,
  cues: SubtitleCue[],
  audioSamples?: Float32Array,
  targetLenOrOpts: number | FindClipsOptions = 30,
): ViralClipSuggestion[] {
  const opts: FindClipsOptions =
    typeof targetLenOrOpts === "number" ? { targetLen: targetLenOrOpts, mode: "best", clipCount: "auto" } : targetLenOrOpts;

  const startBound = Math.max(0, Math.min(duration - 1, opts.rangeStart ?? 0));
  const endBound = Math.min(duration, Math.max(startBound + 1, opts.rangeEnd ?? duration));
  const rangeSpan = Math.max(1, endBound - startBound);

  const mode = opts.mode ?? "best";
  const resolvedLen =
    opts.targetLen === "auto" || !opts.targetLen
      ? mode === "continuous"
        ? 30
        : 35
      : Math.max(8, Math.min(180, opts.targetLen));

  const energy = buildEnergyProfile(audioSamples, rangeSpan);
  const sortedCues = [...cues]
    .filter((c) => c.end > startBound + 0.05 && c.start < endBound - 0.05)
    .sort((a, b) => a.start - b.start);

  if (
    rangeSpan <= 8 ||
    (rangeSpan <= 75 &&
      (!opts.clipCount || opts.clipCount === "auto") &&
      (!opts.targetLen || opts.targetLen === "auto") &&
      mode === "best")
  ) {
    const scored = scoreWindow(0, sortedCues, startBound, endBound, startBound, rangeSpan, energy, mode, opts.language, opts.sourceTitle);
    return [
      {
        id: "v0",
        start: startBound,
        end: endBound,
        score: scored.score,
        title: scored.title,
        description: scored.description,
        reason: scored.reason,
        analysis: scored.analysis,
        hashtags: scored.hashtags,
        tags: scored.tags,
      },
    ];
  }

  // ---------------- FULL RANGE CONTINUOUS MODE (0s MISSED, EVENLY DISTRIBUTED) ----------------
  if (mode === "continuous") {
    const plan = describeContinuousPlan(
      rangeSpan,
      resolvedLen,
      opts.clipCount ?? "auto",
      opts.remainderMode ?? "auto",
    );
    const targetEnds: number[] = [];
    let running = startBound;
    for (let idx = 0; idx < plan.exactCutLengths.length; idx++) {
      running = idx === plan.exactCutLengths.length - 1 ? endBound : Math.min(endBound, running + plan.exactCutLengths[idx]);
      targetEnds.push(running);
    }

    const out: ViralClipSuggestion[] = [];
    let cursor = startBound;

    for (let idx = 0; idx < targetEnds.length && cursor < endBound - 0.1; idx++) {
      const isLastSlot = idx === targetEnds.length - 1;
      const nominalLen = plan.exactCutLengths[idx] ?? resolvedLen;
      let end = isLastSlot ? endBound : Math.min(endBound, targetEnds[idx]);

      if (!isLastSlot && sortedCues.length >= 2) {
        const tolerance = Math.min(1.6, nominalLen * 0.08);
        const minAllowedEnd = cursor + Math.max(4, nominalLen * 0.65);
        let bestEnd = end;
        let bestScore = Infinity;
        for (const c of sortedCues) {
          if (c.end >= minAllowedEnd && c.end <= endBound - 1.5 && Math.abs(c.end - end) <= tolerance) {
            const dist = Math.abs(c.end - end) - (/[.!?।]$/.test(c.text.trim()) ? 0.8 : 0);
            if (dist < bestScore) {
              bestScore = dist;
              bestEnd = Math.min(endBound, c.end + 0.08);
            }
          }
        }
        end = bestEnd;
      }

      const slice = sortedCues.filter((c) => c.end > cursor + 0.05 && c.start < end - 0.05);
      const scored = scoreWindow(idx, slice, cursor, end, startBound, rangeSpan, energy, "continuous", opts.language, opts.sourceTitle);
      out.push({
        id: `full_${idx}`,
        start: cursor,
        end,
        score: scored.score,
        title: scored.title,
        description: scored.description,
        reason: scored.reason,
        analysis: scored.analysis,
        hashtags: scored.hashtags,
        tags: scored.tags,
      });

      cursor = end;
    }

    if (out.length > 0 && out[out.length - 1].end < endBound) {
      out[out.length - 1].end = endBound;
    }
    return out;
  }

  // ---------------- AUTO VIRAL HIGHLIGHTS (BEST MOMENTS) MODE ----------------
  const maxClips =
    opts.clipCount === "auto" || !opts.clipCount
      ? Math.max(1, Math.min(15, Math.round(rangeSpan / Math.max(25, resolvedLen * 1.15))))
      : Math.max(1, Math.min(50, opts.clipCount));

  const minLen = Math.min(rangeSpan, Math.max(10, resolvedLen * 0.65));
  const maxLen = Math.min(rangeSpan, Math.max(minLen + 4, resolvedLen * 1.45));

  if (sortedCues.length >= 2) {
    const candidates: Array<{
      id: string;
      start: number;
      end: number;
      slice: SubtitleCue[];
      score: number;
    }> = [];

    for (let i = 0; i < sortedCues.length; i++) {
      const start = Math.max(startBound, sortedCues[i].start - 0.15);
      let j = i;
      while (j + 1 < sortedCues.length && sortedCues[j].end - start < resolvedLen) j++;
      while (
        j + 1 < sortedCues.length &&
        sortedCues[j + 1].end - start <= maxLen &&
        !/[.!?।]$/.test(sortedCues[j].text.trim())
      ) {
        j++;
      }

      let end = Math.min(endBound, sortedCues[j].end + 0.25);
      // Never output a tiny 3-second clip when the source video has room to extend cleanly around the hook
      const minAcceptable = Math.min(rangeSpan, Math.max(12, minLen * 0.65));
      if (end - start < minAcceptable) {
        end = Math.min(endBound, start + Math.min(rangeSpan, resolvedLen));
      }
      const len = end - start;
      if (len < minAcceptable) continue;

      const slice = sortedCues.filter((c) => c.end > start + 0.05 && c.start < end - 0.05);
      const scored = scoreWindow(candidates.length, slice.length ? slice : sortedCues.slice(i, j + 1), start, end, startBound, rangeSpan, energy, "best", opts.language, opts.sourceTitle);
      candidates.push({ id: `v_${i}_${j}`, start, end, slice, score: scored.score });
    }

    candidates.sort((a, b) => b.score - a.score);
    const picked: ViralClipSuggestion[] = [];
    for (const c of candidates) {
      const overlaps = picked.some(
        (p) => Math.min(p.end, c.end) - Math.max(p.start, c.start) > Math.min(4, (c.end - c.start) * 0.2),
      );
      if (!overlaps) {
        const finalScored = scoreWindow(picked.length, c.slice, c.start, c.end, startBound, rangeSpan, energy, "best", opts.language, opts.sourceTitle);
        picked.push({
          id: c.id,
          start: c.start,
          end: c.end,
          score: c.score,
          title: finalScored.title,
          description: finalScored.description,
          reason: finalScored.reason,
          analysis: finalScored.analysis,
          hashtags: finalScored.hashtags,
          tags: finalScored.tags,
        });
      }
      if (picked.length >= maxClips) break;
    }

    if (picked.length) return picked.sort((a, b) => b.score - a.score);
  }

  // Fallback: audio-energy highlight windows inside [startBound, endBound]
  const step = Math.max(5, Math.floor(resolvedLen * 0.5));
  const rawWindows: Array<{ start: number; end: number; avg: number }> = [];
  for (let s = startBound; s < endBound - 4; s += step) {
    const e = Math.min(endBound, s + resolvedLen);
    if (e - s < Math.min(8, rangeSpan)) continue;
    const { avg } = windowEnergy(energy, s, e, startBound, rangeSpan);
    rawWindows.push({ start: s, end: e, avg });
  }
  if (!rawWindows.length) {
    rawWindows.push({ start: startBound, end: endBound, avg: 0.6 });
  }

  rawWindows.sort((a, b) => b.avg - a.avg);
  const picked: ViralClipSuggestion[] = [];
  for (const w of rawWindows) {
    const overlaps = picked.some((p) => Math.min(p.end, w.end) - Math.max(p.start, w.start) > 3);
    if (!overlaps) {
      const scored = scoreWindow(picked.length, [], w.start, w.end, startBound, rangeSpan, energy, "best", opts.language, opts.sourceTitle);
      picked.push({
        id: `a_${picked.length}`,
        start: w.start,
        end: w.end,
        score: scored.score,
        title: scored.title,
        description: scored.description,
        reason: scored.reason,
        analysis: scored.analysis,
        hashtags: scored.hashtags,
        tags: scored.tags,
      });
    }
    if (picked.length >= maxClips) break;
  }
  return picked.sort((a, b) => b.score - a.score);
}

export function viralClipsToSegs(clips: ViralClipSuggestion[]): Seg[] {
  return clips.map((c, idx) => ({
    id: `ai_${Date.now().toString(36)}_${idx}`,
    start: c.start,
    end: c.end,
    title: c.title,
    description: c.description,
    viralScore: c.score,
    viralReason: c.reason,
    viralAnalysis: c.analysis,
    hashtags: c.hashtags,
    tags: c.tags,
  }));
}

/**
 * Smart Auto-Reframe: detects the speaker's face (via MediaPipe BlazeFace, native FaceDetector,
 * or visual saliency fallback) + crops out letterbox black bars, and returns exact
 * zoom / panX / panY for 9:16 Zoom & Crop.
 */
export interface AutoReframeResult {
  zoom: number;
  panX: number;
  panY: number;
  method: "mediapipe" | "face" | "focus";
  facesFound: number;
  note: string;
  /** Centre of the main face (or the busiest area), 0..1 of the source width / height. */
  cx: number;
  cy: number;
}

let mpDetectorPromise: Promise<any> | null = null;

async function getMediaPipeFaceDetector() {
  if (!mpDetectorPromise) {
    mpDetectorPromise = (async () => {
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm",
      );
      return vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
        },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.45,
      });
    })().catch((err) => {
      mpDetectorPromise = null;
      throw err;
    });
  }
  return mpDetectorPromise;
}

function detectBlackBarCrop(ctx: CanvasRenderingContext2D, pw: number, ph: number) {
  const data = ctx.getImageData(0, 0, pw, ph).data;
  const rowLuma = (y: number) => {
    let sum = 0;
    for (let x = 0; x < pw; x += 2) {
      const i = (y * pw + x) * 4;
      sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    }
    return sum / (pw / 2);
  };
  let top = 0;
  let bottom = ph - 1;
  while (top < ph * 0.32 && rowLuma(top) < 16) top++;
  while (bottom > ph * 0.68 && rowLuma(bottom) < 16) bottom--;
  const visibleHeightRatio = Math.max(0.45, (bottom - top + 1) / ph);
  return { topRatio: top / ph, bottomRatio: bottom / ph, visibleHeightRatio };
}

export async function detectAutoReframePan(
  video: HTMLVideoElement,
  rotate: 0 | 90 | 180 | 270 = 0,
): Promise<AutoReframeResult> {
  const vw = video.videoWidth || 1920;
  const vh = video.videoHeight || 1080;
  const sw = rotate % 180 !== 0 ? vh : vw;
  const sh = rotate % 180 !== 0 ? vw : vh;

  const pw = 360;
  const ph = Math.max(120, Math.round((pw * sh) / sw));
  const canvas = document.createElement("canvas");
  canvas.width = pw;
  canvas.height = ph;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { zoom: 1, panX: 0, panY: 0, method: "focus", facesFound: 0, note: "Centered frame", cx: 0.5, cy: 0.5 };

  ctx.save();
  ctx.translate(pw / 2, ph / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  const drawW = rotate % 180 !== 0 ? ph : pw;
  const drawH = rotate % 180 !== 0 ? pw : ph;
  ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  const bars = detectBlackBarCrop(ctx, pw, ph);

  let cx = 0.5;
  let cy = (bars.topRatio + bars.bottomRatio) / 2;
  let faceH = 0;
  let facesFound = 0;
  let method: AutoReframeResult["method"] = "focus";

  try {
    const detector = await getMediaPipeFaceDetector();
    const res = detector.detect(canvas);
    const dets = res?.detections ?? [];
    if (dets.length > 0) {
      const main = dets.sort(
        (a: any, b: any) =>
          (b.boundingBox?.width ?? 0) * (b.boundingBox?.height ?? 0) -
          (a.boundingBox?.width ?? 0) * (a.boundingBox?.height ?? 0),
      )[0];
      const b = main.boundingBox;
      if (b && b.width > 0 && b.height > 0) {
        cx = (b.originX + b.width / 2) / pw;
        cy = (b.originY + b.height / 2) / ph;
        faceH = b.height / ph;
        facesFound = dets.length;
        method = "mediapipe";
      }
    }
  } catch {}

  if (facesFound === 0 && (window as any).FaceDetector) {
    try {
      const detector = new (window as any).FaceDetector({ fastMode: true, maxDetectedFaces: 3 });
      const faces = await detector.detect(canvas);
      if (Array.isArray(faces) && faces.length > 0) {
        const main = faces.sort(
          (a: any, b: any) => b.boundingBox.width * b.boundingBox.height - a.boundingBox.width * a.boundingBox.height,
        )[0];
        cx = (main.boundingBox.x + main.boundingBox.width / 2) / pw;
        cy = (main.boundingBox.y + main.boundingBox.height / 2) / ph;
        faceH = main.boundingBox.height / ph;
        facesFound = faces.length;
        method = "face";
      }
    } catch {}
  }

  if (facesFound === 0) {
    try {
      const data = ctx.getImageData(0, 0, pw, ph).data;
      let sumX = 0;
      let sumY = 0;
      let totalW = 0;
      const yStart = Math.max(4, Math.floor(bars.topRatio * ph));
      const yEnd = Math.min(ph - 4, Math.ceil(bars.bottomRatio * ph));

      for (let y = yStart; y < yEnd; y += 2) {
        for (let x = 4; x < pw - 4; x += 2) {
          const idx = (y * pw + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const lIdx = (y * pw + (x - 2)) * 4;
          const edge = Math.abs(r - data[lIdx]) + Math.abs(g - data[lIdx + 1]) + Math.abs(b - data[lIdx + 2]);
          const isSkin = r > 85 && g > 38 && b > 20 && r > g && r > b && Math.abs(r - g) > 12;
          const w = edge * 0.3 + (isSkin ? 55 : 0);
          if (w > 18) {
            sumX += (x / pw) * w;
            sumY += (y / ph) * w;
            totalW += w;
          }
        }
      }
      if (totalW > 0) {
        cx = sumX / totalW;
        cy = sumY / totalW;
      }
    } catch {}
  }

  const barZoom = bars.visibleHeightRatio < 0.94 ? 1 / bars.visibleHeightRatio : 1;
  const faceZoom = faceH > 0 && faceH < 0.19 ? Math.min(1.55, 0.22 / faceH) : 1;
  const portraitBoost = sw / sh < 0.75 && faceH > 0 && faceH < 0.32 ? 1.25 : 1;
  const zoom = Math.round(Math.min(2.0, Math.max(1, barZoom, faceZoom, portraitBoost)) * 20) / 20;

  const W = 540;
  const H = 960;
  const s = Math.max(W / sw, H / sh) * zoom;
  const dw = Math.max(W, sw * s);
  const dh = Math.max(H, sh * s);
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

  const panX = dw > W + 2 ? clamp((2 * cx * dw - dw) / (dw - W), -1, 1) : 0;
  const targetY = facesFound > 0 ? 0.38 : 0.5;
  const panY = dh > H + 2 ? clamp((2 * (cy * dh - targetY * H)) / (dh - H) - 1, -1, 1) : 0;

  const panXPct = Math.round(panX * 100);
  const note =
    facesFound > 0
      ? `Face locked · Zoom ${zoom.toFixed(2).replace(/0$/, "")}× · Pan ${panXPct >= 0 ? "+" : ""}${panXPct}%`
      : `Subject centered · Zoom ${zoom.toFixed(2).replace(/0$/, "")}×`;

  return { zoom, panX, panY, method, facesFound, note, cx, cy };
}

/** The pan (-1..1) that puts a point at `cx` (0..1 of the source width) in the middle of a 9:16 crop. */
function panXForCenter(cx: number, zoom: number, sw: number, sh: number): number {
  const W = 540;
  const H = 960;
  const s = Math.max(W / sw, H / sh) * zoom;
  const dw = Math.max(W, sw * s);
  if (dw <= W + 2) return 0;
  return Math.min(1, Math.max(-1, (2 * cx * dw - dw) / (dw - W)));
}

function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener("seeked", done);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, 2500);
    video.addEventListener("seeked", done);
    video.currentTime = t;
  });
}

/**
 * Auto Frame: finds the speaker's face about every 1–2 s inside [start, end] and returns a pan path that
 * follows it like a camera operator would: it holds still while the speaker stays roughly in place and makes a
 * short, smooth move when they (or the person talking) shift. Seconds without a face keep the last position.
 * Returns [] when no face is seen at all (the clip keeps its fixed frame).
 */
export async function detectSpeakerTrack(
  video: HTMLVideoElement,
  start: number,
  end: number,
  zoom: number,
  opts: { rotate?: 0 | 90 | 180 | 270; cancelled?: () => boolean } = {},
): Promise<{ t: number; x: number }[]> {
  const rotate = opts.rotate ?? 0;
  const vw = video.videoWidth || 1920;
  const vh = video.videoHeight || 1080;
  const sw = rotate % 180 !== 0 ? vh : vw;
  const sh = rotate % 180 !== 0 ? vw : vh;
  const len = Math.max(0, end - start);
  if (len < 1.5 || sw / sh <= 9 / 16 + 0.01) return []; // already vertical: nothing to follow

  const step = Math.min(2, Math.max(1, len / 24));
  const raw: { t: number; x: number | null }[] = [];
  for (let t = start + 0.25; t < end - 0.1; t += step) {
    if (opts.cancelled?.()) return [];
    await seekTo(video, t);
    const r = await detectAutoReframePan(video, rotate);
    raw.push({ t, x: r.facesFound > 0 ? panXForCenter(r.cx, zoom, sw, sh) : null });
  }
  if (!raw.some((p) => p.x !== null)) return [];

  // Fill gaps with the nearest seen position, then a 3-point median to drop one-frame misdetections.
  const firstSeen = raw.find((p) => p.x !== null)!.x!;
  let last = firstSeen;
  const filled = raw.map((p) => (p.x === null ? last : (last = p.x)));
  const median = filled.map((_, i) => {
    const w = filled.slice(Math.max(0, i - 1), i + 2).sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });

  // Camera-operator moves: hold inside a dead zone, glide ~0.6 s to the new spot when the speaker leaves it.
  const DEAD = 0.14;
  const GLIDE = 0.6;
  const path: { t: number; x: number }[] = [{ t: start, x: median[0] }];
  let cur = median[0];
  for (let i = 1; i < median.length; i++) {
    const target = median[i];
    if (Math.abs(target - cur) <= DEAD) continue;
    const t = raw[i].t;
    const from = Math.max(path[path.length - 1].t + 0.05, t - GLIDE);
    path.push({ t: from, x: cur }, { t, x: target });
    cur = target;
  }
  path.push({ t: end, x: cur });
  return path.map((p) => ({ t: Math.round(p.t * 1000) / 1000, x: Math.round(p.x * 1000) / 1000 }));
}
