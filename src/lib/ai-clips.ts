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
 * Smart Auto-Reframe: detects the speaker/face or visual focal centroid on the current video frame
 * and returns normalized panX / panY (-1..1) so 9:16 Zoom & Crop keeps the subject centered.
 */
export async function detectAutoReframePan(video: HTMLVideoElement): Promise<{ panX: number; panY: number; method: "face" | "focus" }> {
  const vw = video.videoWidth || 1920;
  const vh = video.videoHeight || 1080;

  // 1. Native Chrome/Edge FaceDetector API
  const FaceDet = (window as any).FaceDetector;
  if (FaceDet) {
    try {
      const detector = new FaceDet({ fastMode: true, maxDetectedFaces: 3 });
      const faces = await detector.detect(video);
      if (Array.isArray(faces) && faces.length > 0) {
        // Pick largest face
        const main = faces.sort((a: any, b: any) => b.boundingBox.width * b.boundingBox.height - a.boundingBox.width * a.boundingBox.height)[0];
        const cx = (main.boundingBox.x + main.boundingBox.width / 2) / vw;
        const cy = (main.boundingBox.y + main.boundingBox.height / 2) / vh;
        return {
          panX: Math.max(-1, Math.min(1, (cx - 0.5) * 2)),
          panY: Math.max(-1, Math.min(1, (cy - 0.45) * 1.4)),
          method: "face",
        };
      }
    } catch {
      // Fall back to visual saliency
    }
  }

  // 2. Lightweight skin-tone + contrast saliency centroid on a 96x54 probe canvas
  const pw = 96;
  const ph = 54;
  const canvas = document.createElement("canvas");
  canvas.width = pw;
  canvas.height = ph;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { panX: 0, panY: 0, method: "focus" };

  try {
    ctx.drawImage(video, 0, 0, pw, ph);
    const data = ctx.getImageData(0, 0, pw, ph).data;
    let sumX = 0;
    let sumY = 0;
    let totalW = 0;

    for (let y = 2; y < ph - 2; y++) {
      for (let x = 2; x < pw - 2; x++) {
        const idx = (y * pw + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        // Edge energy vs left/top neighbor
        const lIdx = (y * pw + (x - 1)) * 4;
        const edge = Math.abs(r - data[lIdx]) + Math.abs(g - data[lIdx + 1]) + Math.abs(b - data[lIdx + 2]);

        // Skin-tone heuristic boost for talking heads
        const isSkin = r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15;
        const w = edge * 0.4 + (isSkin ? 45 : 0);
        if (w > 12) {
          sumX += (x / pw) * w;
          sumY += (y / ph) * w;
          totalW += w;
        }
      }
    }

    if (totalW > 0) {
      const cx = sumX / totalW;
      const cy = sumY / totalW;
      return {
        panX: Math.max(-0.9, Math.min(0.9, (cx - 0.5) * 2)),
        panY: Math.max(-0.6, Math.min(0.6, (cy - 0.45) * 1.4)),
        method: "focus",
      };
    }
  } catch {}

  return { panX: 0, panY: 0, method: "focus" };
}
