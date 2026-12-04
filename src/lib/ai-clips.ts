/**
 * AI Viral Clip Finder + Continuous Voice-Aware Splitter + Smart Auto-Reframe.
 * Mirrors Klap.app's viral scoring, Tamil/Indic hook analysis, continuous or best-moment cutting,
 * and smart 9:16 speaker framing 100% in the browser.
 */
import { Seg } from "@/lib/editor";
import { SubtitleCue } from "@/lib/subtitles";

export interface ViralClipSuggestion {
  id: string;
  start: number;
  end: number;
  score: number; // 0..100
  title: string;
  reason: string;
  analysis: string;
}

export interface FindClipsOptions {
  /** "best" = top non-overlapping viral moments across the video; "continuous" = sequential voice-snapped cuts. */
  mode?: "best" | "continuous";
  /** Target clip count, or "auto" to estimate from video duration. */
  clipCount?: number | "auto";
  /** Target clip duration in seconds, or "auto" (35s smart sentence-aligned). */
  targetLen?: number | "auto";
  /** Hint for language-appropriate summary text. */
  language?: string;
}

const HOOK_WORDS = [
  // English hooks
  "how", "why", "what", "secret", "truth", "never", "always", "best", "worst", "top",
  "stop", "wait", "actually", "listen", "mistake", "hack", "trick", "money", "fast",
  "free", "amazing", "crazy", "important", "finally", "remember", "first", "reason", "story", "shock",
  // Tanglish / Tamil transliterated hooks
  "epdi", "eppadi", "yen", "enna", "super", "semma", "machi", "nanba", "ippo", "parunga", "unga", "theriyuma", "aana", "athu",
  // Tamil script hooks
  "எப்படி", "ஏன்", "என்ன", "உண்மை", "ரகசியம்", "முடியாது", "பாருங்க", "கேளுங்க", "சொல்லு", "வலி", "சாவு", "வாழ்க்கை",
  "கடைசி", "அதிர்ச்சி", "மறக்காதீங்க", "தெரியுமா", "ஆனால்", "இப்போ", "நம்ம", "இல்ல", "கஷ்டம்", "சந்தோஷம்", "பயம்",
  // Hindi hooks
  "कैसे", "क्यों", "क्या", "सच", "राज़", "सुनो", "देखो", "गलती", "ज़िंदगी", "पैसा", "हमेशा", "कभी",
  // Telugu hooks
  "ఎలా", "ఎందుకు", "ఏంటి", "నిజం", "రహస్యం", "చూడండి", "వినండి", "జీవితం",
  // Kannada hooks
  "ಹೇಗೆ", "ಯಾಕೆ", "ಏನು", "ನಿಜ", "ರಹಸ್ಯ", "ನೋಡಿ", "ಕೇಳಿ", "ಜೀವನ",
];

function buildEnergyProfile(samples: Float32Array | undefined, duration: number, bins = 240): number[] {
  if (!samples?.length || duration <= 0) return Array(bins).fill(0.5);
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

function windowEnergy(profile: number[], start: number, end: number, duration: number): number {
  if (!profile.length || duration <= 0) return 0.5;
  const i0 = Math.max(0, Math.floor((start / duration) * profile.length));
  const i1 = Math.min(profile.length - 1, Math.ceil((end / duration) * profile.length));
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (let i = i0; i <= i1; i++) {
    sum += profile[i];
    if (profile[i] > peak) peak = profile[i];
    count++;
  }
  return count ? (sum / count) * 0.65 + peak * 0.35 : 0.5;
}

function hasTamilScript(text: string): boolean {
  return /[\u0B80-\u0BFF]/.test(text);
}

function generateClipTitle(cues: SubtitleCue[], fallbackIdx: number): string {
  const combined = cues
    .slice(0, 4)
    .map((c) => c.text.trim())
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!combined) return `Viral Highlight #${fallbackIdx}`;
  // Prefer stopping at first sentence boundary if reasonably long
  const sentence = combined.split(/[.!?।]/)[0]?.trim();
  const base = sentence && sentence.length >= 12 ? sentence : combined;
  const words = base.split(/\s+/).slice(0, 8).join(" ");
  return words.length > 56 ? `${words.slice(0, 53)}…` : words;
}

function buildAnalysisText(
  cues: SubtitleCue[],
  score: number,
  hasHook: boolean,
  hasQuestion: boolean,
  highEnergy: boolean,
  fastPacing: boolean,
  language?: string,
): { reason: string; analysis: string } {
  const sampleText = cues.map((c) => c.text).join(" ");
  const isTamil = language === "tamil" || hasTamilScript(sampleText);

  if (isTamil) {
    const parts: string[] = [];
    if (hasHook || hasQuestion) {
      parts.push("தொடக்க வரியிலேயே பார்வையாளர்களின் கவனத்தை ஈர்க்கும் வலுவான ஹூக் உள்ளது.");
    } else {
      parts.push("பேச்சின் ஓட்டம் தெளிவாகவும் உணர்வுப்பூர்வமாகவும் உள்ளதால் ரீல்ஸ் மற்றும் ஷார்ட்ஸ்க்கு ஏற்றதாக உள்ளது.");
    }
    if (highEnergy) {
      parts.push("குரலின் ஏற்ற இறக்கமும் உணர்ச்சி அழுத்தமும் பார்வையாளர்களை கடைசி வரை பார்க்க வைக்கும்.");
    }
    if (fastPacing) {
      parts.push("சிறிய வாக்கியங்கள் மற்றும் வேகமான பேச்சு நடை அதிக ரீவாட்ச் மற்றும் ஷேர் பெற உதவும்.");
    } else {
      parts.push("தெளிவான இடைவெளிகளுடன் கூடிய கருத்துப் பகிர்வு எளிதாகப் புரியும் வகையில் உள்ளது.");
    }
    const reason = hasHook || hasQuestion ? "வலுவான ஹூக் · உணர்வுப்பூர்வ பேச்சு" : highEnergy ? "உயர் குரல் ஆற்றல் · தெளிவான நடை" : "தெளிவான பேச்சு ஓட்டம்";
    return { reason, analysis: parts.join(" ") };
  }

  const reasons: string[] = [];
  if (hasHook || hasQuestion) reasons.push("Strong opening hook");
  if (highEnergy) reasons.push("High vocal energy");
  if (fastPacing) reasons.push("Engaging speech pacing");
  if (!reasons.length) reasons.push("Clean narrative flow");

  const lines: string[] = [];
  if (hasHook || hasQuestion) {
    lines.push("Opens with a compelling hook or direct question that stops viewers from scrolling in the first 3 seconds.");
  } else {
    lines.push("Delivers a self-contained thought with clean sentence framing that works well as a standalone Short.");
  }
  if (highEnergy) {
    lines.push("Strong vocal dynamics and emphasis keep retention high through the midpoint.");
  }
  if (fastPacing) {
    lines.push("Brisk conversational cadence boosts completion rate and rewatch value when paired with animated captions.");
  } else if (score >= 80) {
    lines.push("Clear emotional delivery makes it easy to pair with background music and bold captions.");
  }
  return { reason: reasons.slice(0, 2).join(" · "), analysis: lines.join(" ") };
}

function scoreWindow(
  slice: SubtitleCue[],
  start: number,
  end: number,
  duration: number,
  energy: number[],
  language?: string,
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
  const eScore = windowEnergy(energy, start, end, duration);

  let score = 64;
  score += Math.min(15, hookHits * 6 + bodyHooks * 1.5);
  if (hasQuestion) score += 6;
  if (hasExclaim) score += 4;
  if (wps >= 1.6 && wps <= 4.2) score += 8;
  else if (wps >= 0.9) score += 4;
  score += Math.round(eScore * 10);
  if (slice.length && /[.!?।]$/.test(slice[slice.length - 1].text.trim())) score += 3;
  score = Math.max(58, Math.min(99, Math.round(score)));

  const { reason, analysis } = buildAnalysisText(
    slice,
    score,
    hookHits > 0,
    hasQuestion,
    eScore > 0.62,
    wps >= 1.9,
    language,
  );
  return { score, reason, analysis };
}

/**
 * Estimates a sensible number of shorts from video duration and target clip length.
 */
export function estimateShortsCount(durationSec: number, targetLen: number | "auto" = "auto"): number {
  if (durationSec <= 0) return 1;
  const len = targetLen === "auto" ? 38 : Math.max(10, targetLen);
  return Math.max(1, Math.min(25, Math.round(durationSec / len)));
}

/**
 * Finds viral clips or continuous voice-aligned shorts from transcript cues and audio energy.
 */
export function findViralClips(
  duration: number,
  cues: SubtitleCue[],
  audioSamples?: Float32Array,
  targetLenOrOpts: number | FindClipsOptions = 30,
): ViralClipSuggestion[] {
  const opts: FindClipsOptions =
    typeof targetLenOrOpts === "number" ? { targetLen: targetLenOrOpts, mode: "best", clipCount: "auto" } : targetLenOrOpts;

  const mode = opts.mode ?? "best";
  const resolvedLen = opts.targetLen === "auto" || !opts.targetLen ? 35 : Math.max(8, Math.min(180, opts.targetLen));
  const maxClips =
    opts.clipCount === "auto" || !opts.clipCount
      ? mode === "continuous"
        ? Math.max(1, Math.min(40, Math.ceil(duration / resolvedLen)))
        : Math.max(1, Math.min(15, Math.round(duration / Math.max(25, resolvedLen * 1.15))))
      : Math.max(1, Math.min(50, opts.clipCount));

  if (duration <= 6) {
    const { reason, analysis } = buildAnalysisText(cues, 88, false, false, true, false, opts.language);
    return [
      {
        id: "v0",
        start: 0,
        end: duration,
        score: 88,
        title: generateClipTitle(cues, 1),
        reason,
        analysis,
      },
    ];
  }

  const energy = buildEnergyProfile(audioSamples, duration);
  const sortedCues = [...cues].sort((a, b) => a.start - b.start);

  // ---------------- CONTINUOUS MODE ----------------
  if (mode === "continuous") {
    const out: ViralClipSuggestion[] = [];
    // If user requested explicit count N in continuous mode, divide duration cleanly if needed, otherwise step by resolvedLen
    const segLen = opts.clipCount && opts.clipCount !== "auto" && opts.targetLen === "auto"
      ? duration / maxClips
      : resolvedLen;

    let cursor = 0;
    let idx = 0;
    while (cursor < duration - 1.5 && idx < maxClips) {
      const idealEnd = idx === maxClips - 1 && opts.clipCount !== "auto" && opts.targetLen === "auto"
        ? duration
        : Math.min(duration, cursor + segLen);

      let end = idealEnd;
      // Snap cut point to nearest natural pause / cue end within ±5s when transcript is available
      if (sortedCues.length >= 2 && idealEnd < duration - 2) {
        const tolerance = Math.min(6, segLen * 0.22);
        let bestCueEnd = idealEnd;
        let bestDist = Infinity;
        for (const c of sortedCues) {
          if (c.end > cursor + Math.max(5, segLen * 0.5) && Math.abs(c.end - idealEnd) <= tolerance) {
            const dist = Math.abs(c.end - idealEnd) - (/[.!?।]$/.test(c.text.trim()) ? 1.5 : 0);
            if (dist < bestDist) {
              bestDist = dist;
              bestCueEnd = Math.min(duration, c.end + 0.12);
            }
          }
        }
        end = bestCueEnd;
      }

      if (duration - end < 3 && idx + 1 >= maxClips) end = duration;
      if (end - cursor < 2) break;

      const slice = sortedCues.filter((c) => c.end > cursor + 0.1 && c.start < end - 0.1);
      const { score, reason, analysis } = scoreWindow(slice, cursor, end, duration, energy, opts.language);
      out.push({
        id: `cont_${idx}`,
        start: cursor,
        end,
        score,
        title: slice.length ? generateClipTitle(slice, idx + 1) : `Part ${idx + 1}`,
        reason,
        analysis,
      });
      cursor = end;
      idx++;
    }
    return out;
  }

  // ---------------- BEST MOMENTS (VIRAL HIGHLIGHTS) MODE ----------------
  const minLen = Math.min(duration, Math.max(10, resolvedLen * 0.65));
  const maxLen = Math.min(duration, Math.max(minLen + 4, resolvedLen * 1.45));

  if (sortedCues.length >= 2) {
    const candidates: ViralClipSuggestion[] = [];

    for (let i = 0; i < sortedCues.length; i++) {
      const start = Math.max(0, sortedCues[i].start - 0.15);
      let j = i;
      while (j + 1 < sortedCues.length && sortedCues[j].end - start < resolvedLen) j++;
      while (
        j + 1 < sortedCues.length &&
        sortedCues[j + 1].end - start <= maxLen &&
        !/[.!?।]$/.test(sortedCues[j].text.trim())
      ) {
        j++;
      }

      const end = Math.min(duration, sortedCues[j].end + 0.25);
      const len = end - start;
      if (len < minLen && j < sortedCues.length - 1) continue;

      const slice = sortedCues.slice(i, j + 1);
      const { score, reason, analysis } = scoreWindow(slice, start, end, duration, energy, opts.language);

      candidates.push({
        id: `v_${i}_${j}`,
        start,
        end,
        score,
        title: generateClipTitle(slice, candidates.length + 1),
        reason,
        analysis,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    const picked: ViralClipSuggestion[] = [];
    for (const c of candidates) {
      const overlaps = picked.some(
        (p) => Math.min(p.end, c.end) - Math.max(p.start, c.start) > Math.min(4, (c.end - c.start) * 0.2),
      );
      if (!overlaps) picked.push(c);
      if (picked.length >= maxClips) break;
    }

    // Keep highest virality clips ranked first or chronological? Klap shows #1 Virality score first!
    if (picked.length) return picked.sort((a, b) => b.score - a.score);
  }

  // Fallback: audio-energy highlight windows when there is no transcript
  const step = Math.max(5, Math.floor(resolvedLen * 0.5));
  const candidates: ViralClipSuggestion[] = [];
  for (let s = 0; s < duration - 4; s += step) {
    const e = Math.min(duration, s + resolvedLen);
    if (e - s < Math.min(8, duration)) continue;
    const en = windowEnergy(energy, s, e, duration);
    const score = Math.max(65, Math.min(96, Math.round(66 + en * 30)));
    const { reason, analysis } = buildAnalysisText([], score, false, false, en > 0.62, false, opts.language);
    candidates.push({
      id: `a_${candidates.length}`,
      start: s,
      end: e,
      score,
      title: `Highlight Clip ${candidates.length + 1}`,
      reason,
      analysis,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked: ViralClipSuggestion[] = [];
  for (const c of candidates) {
    const overlaps = picked.some((p) => Math.min(p.end, c.end) - Math.max(p.start, c.start) > 3);
    if (!overlaps) picked.push(c);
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
    description: `Viral Score: ${c.score}/100 · ${c.reason}`,
    viralScore: c.score,
    viralReason: c.reason,
    viralAnalysis: c.analysis,
  }));
}

/**
 * Smart Auto-Reframe: detects the speaker's face (via MediaPipe BlazeFace, native FaceDetector,
 * or visual saliency fallback) + crops out letterbox black bars, and returns exact
 * zoom / panX / panY for 9:16 Zoom & Crop using the exact inverse of editor.ts framing().
 */
export interface AutoReframeResult {
  zoom: number;
  panX: number;
  panY: number;
  method: "mediapipe" | "face" | "focus";
  facesFound: number;
  note: string;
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
  if (!ctx) return { zoom: 1, panX: 0, panY: 0, method: "focus", facesFound: 0, note: "Centered frame" };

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

  return { zoom, panX, panY, method, facesFound, note };
}
