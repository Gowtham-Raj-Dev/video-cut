/**
 * AI Viral Clip Finder + Smart Auto-Reframe (speaker/subject centering).
 * Mirrors Klap.app's viral scoring & smart 9:16 speaker framing 100% in the browser.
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
}

const HOOK_WORDS = [
  "how", "why", "what", "secret", "truth", "never", "always", "best", "worst", "top",
  "stop", "wait", "actually", "listen", "mistake", "hack", "trick", "money", "fast",
  "free", "amazing", "crazy", "important", "finally", "remember", "first", "reason",
  // Tanglish / Tamil transliterated common hooks
  "epdi", "yen", "enna", "super", "semma", "machi", "nanba", "ippo", "parunga", "unga",
];

function buildEnergyProfile(samples: Float32Array | undefined, duration: number, bins = 200): number[] {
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

function generateClipTitle(cues: SubtitleCue[], fallbackIdx: number): string {
  const first = cues.slice(0, 3).map((c) => c.text.trim()).join(" ").trim();
  if (!first) return `Viral Highlight #${fallbackIdx}`;
  const words = first.split(/\s+/).slice(0, 7).join(" ");
  return words.length > 52 ? `${words.slice(0, 49)}…` : words;
}

/**
 * Finds the highest-potential viral clips (15s–55s) using transcript hooks, speech pacing,
 * clean sentence boundaries, and audio energy peaks.
 */
export function findViralClips(
  duration: number,
  cues: SubtitleCue[],
  audioSamples?: Float32Array,
  targetLen = 30,
): ViralClipSuggestion[] {
  if (duration <= 4) {
    return [{ id: `v0`, start: 0, end: duration, score: 88, title: generateClipTitle(cues, 1), reason: "Full clip" }];
  }

  const energy = buildEnergyProfile(audioSamples, duration);
  const minLen = Math.min(duration, Math.max(12, targetLen * 0.65));
  const maxLen = Math.min(duration, Math.max(minLen + 4, targetLen * 1.45));

  // If we have transcript cues, build candidate windows snapped to cue boundaries.
  if (cues.length >= 2) {
    const sorted = [...cues].sort((a, b) => a.start - b.start);
    const candidates: ViralClipSuggestion[] = [];

    for (let i = 0; i < sorted.length; i++) {
      const start = Math.max(0, sorted[i].start - 0.15);
      let j = i;
      while (j + 1 < sorted.length && sorted[j].end - start < targetLen) j++;
      // Extend to sentence end if close
      while (
        j + 1 < sorted.length &&
        sorted[j + 1].end - start <= maxLen &&
        !/[.!?]$/.test(sorted[j].text.trim())
      ) {
        j++;
      }

      const end = Math.min(duration, sorted[j].end + 0.25);
      const len = end - start;
      if (len < minLen && j < sorted.length - 1) continue;

      const slice = sorted.slice(i, j + 1);
      const wordCount = slice.reduce((n, c) => n + c.words.length, 0);
      const wps = wordCount / Math.max(1, len);
      const openText = slice.slice(0, 2).map((c) => c.text.toLowerCase()).join(" ");
      const fullText = slice.map((c) => c.text.toLowerCase()).join(" ");

      const hookHits = HOOK_WORDS.filter((w) => openText.includes(w)).length;
      const bodyHooks = HOOK_WORDS.filter((w) => fullText.includes(w)).length;
      const hasQuestion = openText.includes("?") || fullText.includes("?");
      const hasExclaim = fullText.includes("!");
      const eScore = windowEnergy(energy, start, end, duration);

      let score = 64;
      score += Math.min(14, hookHits * 6 + bodyHooks * 1.5);
      if (hasQuestion) score += 6;
      if (hasExclaim) score += 4;
      if (wps >= 1.8 && wps <= 4.0) score += 8;
      else if (wps >= 1.1) score += 4;
      score += Math.round(eScore * 10);
      if (/[.!?]$/.test(slice[slice.length - 1].text.trim())) score += 3;
      score = Math.max(58, Math.min(99, Math.round(score)));

      const reasons: string[] = [];
      if (hookHits > 0 || hasQuestion) reasons.push("Strong opening hook");
      if (eScore > 0.65) reasons.push("High vocal energy");
      if (wps >= 2.0) reasons.push("Fast pacing");
      if (!reasons.length) reasons.push("Clean speech flow");

      candidates.push({
        id: `v_${i}_${j}`,
        start,
        end,
        score,
        title: generateClipTitle(slice, candidates.length + 1),
        reason: reasons.slice(0, 2).join(" · "),
      });
    }

    // Greedily pick non-overlapping top-scored clips
    candidates.sort((a, b) => b.score - a.score);
    const picked: ViralClipSuggestion[] = [];
    for (const c of candidates) {
      const overlaps = picked.some((p) => Math.min(p.end, c.end) - Math.max(p.start, c.start) > Math.min(4, (c.end - c.start) * 0.2));
      if (!overlaps) picked.push(c);
      if (picked.length >= 12) break;
    }

    if (picked.length) return picked.sort((a, b) => a.start - b.start);
  }

  // Fallback: audio-energy highlight windows when there is no transcript yet
  const count = Math.max(1, Math.min(12, Math.floor(duration / targetLen)));
  const out: ViralClipSuggestion[] = [];
  for (let i = 0; i < count; i++) {
    const start = i * targetLen;
    const end = i === count - 1 ? duration : Math.min(duration, (i + 1) * targetLen);
    if (end - start < 3) continue;
    const e = windowEnergy(energy, start, end, duration);
    const score = Math.max(65, Math.min(96, Math.round(68 + e * 28)));
    out.push({
      id: `a_${i}`,
      start,
      end,
      score,
      title: `Highlight Clip ${i + 1}`,
      reason: e > 0.65 ? "Peak audio energy" : "Balanced segment",
    });
  }
  return out;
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

  // Render the current frame onto an upright probe canvas (fixes off-screen 1px <video> issues)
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

  // 1. MediaPipe BlazeFace (reliable across all browsers)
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
  } catch {
    // Continue to fallbacks
  }

  // 2. Native Chrome FaceDetector fallback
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

  // 3. Skin-tone + edge saliency fallback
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

  // Compute zoom: crop out black letterbox bars, and zoom slightly closer if face is small or video is already portrait
  const barZoom = bars.visibleHeightRatio < 0.94 ? 1 / bars.visibleHeightRatio : 1;
  const faceZoom = faceH > 0 && faceH < 0.19 ? Math.min(1.55, 0.22 / faceH) : 1;
  const portraitBoost = sw / sh < 0.75 && faceH > 0 && faceH < 0.32 ? 1.25 : 1;
  const zoom = Math.round(Math.min(2.0, Math.max(1, barZoom, faceZoom, portraitBoost)) * 20) / 20;

  // Exact inverse of framing() in editor.ts for 9:16 output (W = 540, H = 960)
  const W = 540;
  const H = 960;
  const s = Math.max(W / sw, H / sh) * zoom;
  const dw = Math.max(W, sw * s);
  const dh = Math.max(H, sh * s);
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

  const panX = dw > W + 2 ? clamp((2 * cx * dw - dw) / (dw - W), -1, 1) : 0;
  // Place detected face around 38% from top (leaving lower area open for captions)
  const targetY = facesFound > 0 ? 0.38 : 0.5;
  const panY = dh > H + 2 ? clamp((2 * (cy * dh - targetY * H)) / (dh - H) - 1, -1, 1) : 0;

  const panXPct = Math.round(panX * 100);
  const panYPct = Math.round(panY * 100);
  const note =
    facesFound > 0
      ? `Face locked · Zoom ${zoom.toFixed(2).replace(/0$/, "")}× · Pan ${panXPct >= 0 ? "+" : ""}${panXPct}%`
      : `Subject centered · Zoom ${zoom.toFixed(2).replace(/0$/, "")}×`;

  return { zoom, panX, panY, method, facesFound, note };
}
