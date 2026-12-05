/// <reference lib="webworker" />

import { env, pipeline } from "@huggingface/transformers";
import { cleanCaptionText, indicToTamil } from "./indic-text";

// Always fetch models from Hugging Face Hub and cache in browser CacheStorage.
env.allowLocalModels = false;
env.useBrowserCache = true;

let cachedModelId = "";
let cachedPipeline: any = null;
let aborted = false;

export type TranscribeWindow = {
  startSec: number;
  endSec: number;
};

type WorkerRequest =
  | {
      type: "transcribe";
      audio: Float32Array;
      modelId: string;
      language: string;
      task: "transcribe" | "translate";
      baseOffsetSec?: number;
      windows?: TranscribeWindow[];
    }
  | { type: "abort" };

async function isModelCached(modelId: string): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    return keys.some((req) => req.url.includes(modelId) && req.url.includes(".onnx"));
  } catch {
    return false;
  }
}

async function getWebGpuInfo(): Promise<{ available: boolean; fp16: boolean }> {
  try {
    if (typeof navigator === "undefined" || !("gpu" in navigator)) return { available: false, fp16: false };
    const adapter = await (navigator as any).gpu?.requestAdapter?.();
    if (!adapter) return { available: false, fp16: false };
    return { available: true, fp16: Boolean(adapter.features?.has?.("shader-f16")) };
  } catch {
    return { available: false, fp16: false };
  }
}

async function getTranscriber(modelId: string): Promise<{ transcriber: any; activeModelId: string }> {
  if (cachedPipeline && cachedModelId === modelId) return { transcriber: cachedPipeline, activeModelId: cachedModelId };

  env.remoteHost = "https://huggingface.co/";
  const onnxWasm = (env as any)?.backends?.onnx?.wasm;
  if (onnxWasm) {
    // Worker already runs off the main thread; disable nested proxy hops and use max safe SIMD threads.
    onnxWasm.proxy = false;
    const isIsolated = typeof self !== "undefined" && (self as any).crossOriginIsolated === true;
    onnxWasm.numThreads = isIsolated ? Math.min(4, navigator.hardwareConcurrency || 4) : 1;
  }

  const alreadyCached = await isModelCached(modelId);
  // Track per-file byte sizes so loading multi-file ONNX models advances smoothly 0->100% without resetting per file
  const fileSizes = new Map<string, { loaded: number; total: number }>();
  let maxModelPct = 0;
  const progress_callback = (p: any) => {
    const fileKey = String(p?.file || "model");
    const total = typeof p?.total === "number" && p.total > 0 ? p.total : 0;
    const loaded = typeof p?.loaded === "number" && p.loaded >= 0 ? p.loaded : 0;
    if (total > 0) {
      const prev = fileSizes.get(fileKey);
      fileSizes.set(fileKey, {
        loaded: Math.max(prev?.loaded ?? 0, Math.min(total, loaded)),
        total: Math.max(prev?.total ?? 0, total),
      });
    } else if (typeof p?.progress === "number" && p.progress >= 100) {
      const prev = fileSizes.get(fileKey);
      if (prev && prev.total > 0) {
        fileSizes.set(fileKey, { loaded: prev.total, total: prev.total });
      }
    }

    let sumLoaded = 0;
    let sumTotal = 0;
    for (const entry of fileSizes.values()) {
      sumLoaded += entry.loaded;
      sumTotal += entry.total;
    }

    let aggPct = maxModelPct;
    if (sumTotal > 0) {
      aggPct = Math.round((sumLoaded / sumTotal) * 100);
    } else if (typeof p?.progress === "number") {
      aggPct = Math.round(p.progress);
    }
    aggPct = Math.max(maxModelPct, Math.min(100, aggPct));
    maxModelPct = aggPct;

    self.postMessage({
      type: "download",
      file: fileKey,
      progress: aggPct,
      overallProgress: Math.round(aggPct * 0.25),
      cached: alreadyCached,
    });
  };

  const gpu = await getWebGpuInfo();

  const tryLoadModel = async (targetId: string, host: string) => {
    env.remoteHost = host;
    // Fast WebGPU quantized variants for models that provide q4/fp16 ONNX files
    if (gpu.available && targetId === "onnx-community/whisper-large-v3-turbo") {
      try {
        return await pipeline("automatic-speech-recognition", targetId, {
          device: "webgpu",
          dtype: gpu.fp16 ? "q4f16" : "q4",
          progress_callback,
        } as any);
      } catch {
        // Fall through to compact q4 WASM
      }
    }
    if (targetId === "onnx-community/whisper-large-v3-turbo") {
      try {
        return await pipeline("automatic-speech-recognition", targetId, {
          device: "wasm",
          dtype: "q4",
          progress_callback,
        } as any);
      } catch {
        // Fall through to q8
      }
    }
    if (gpu.available && targetId === "santhosh63/whisper-tamil-medium-web") {
      try {
        return await pipeline("automatic-speech-recognition", targetId, {
          device: "webgpu",
          dtype: gpu.fp16 ? { encoder_model: "fp16", decoder_model_merged: "q4" } : { encoder_model: "q8", decoder_model_merged: "q4" },
          progress_callback,
        } as any);
      } catch {
        // Fall through to WASM q8
      }
    }
    return await pipeline("automatic-speech-recognition", targetId, {
      device: "wasm",
      dtype: "q8",
      progress_callback,
    } as any);
  };

  let activeModelId = modelId;
  try {
    cachedPipeline = await tryLoadModel(modelId, "https://huggingface.co/");
  } catch (err: any) {
    const msg = String(err?.message || err || "");
    if (/fetch|network|failed/i.test(msg)) {
      cachedPipeline = await tryLoadModel(modelId, "https://hf-mirror.com/");
    } else if (modelId !== "Xenova/whisper-small") {
      // Graceful fallback if the browser hits WASM memory limits on Medium/Turbo
      activeModelId = "Xenova/whisper-small";
      cachedPipeline = await tryLoadModel(activeModelId, "https://huggingface.co/");
    } else {
      throw err;
    }
  }

  cachedModelId = activeModelId;
  return { transcriber: cachedPipeline, activeModelId };
}

function sliceStats(samples: Float32Array): { rms: number; peak: number; activeRatio: number } {
  if (!samples.length) return { rms: 0, peak: 0, activeRatio: 0 };
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (let i = 0; i < samples.length; i += 8) {
    const s = samples[i];
    const abs = s < 0 ? -s : s;
    if (abs > peak) peak = abs;
    sum += s * s;
    count++;
  }
  // Check how many 0.4s sub-frames contain real vocal amplitude (skips pure silence / flat hum quickly)
  const subLen = 6400;
  let activeSub = 0;
  let totalSub = 0;
  for (let k = 0; k + subLen <= samples.length; k += subLen) {
    let subSum = 0;
    for (let j = k; j < k + subLen; j += 16) {
      const v = samples[j];
      subSum += v * v;
    }
    const subRms = Math.sqrt(subSum / (subLen / 16));
    if (subRms >= 0.0032) activeSub++;
    totalSub++;
  }
  return {
    rms: Math.sqrt(sum / Math.max(1, count)),
    peak,
    activeRatio: totalSub > 0 ? activeSub / totalSub : 1,
  };
}

/**
 * Peak-safe normalization: boosts quiet dialogue without clipping loud peaks,
 * preserving Tamil consonants and vocal formants cleanly.
 */
function normalizeSlice(samples: Float32Array, rms: number, peak: number): Float32Array {
  if (rms <= 0.0012 || rms >= 0.08 || peak >= 0.88) return samples;
  const targetByRms = 0.09 / rms;
  const maxSafeByPeak = 0.88 / Math.max(0.01, peak);
  const gain = Math.min(4.0, targetByRms, maxSafeByPeak);
  if (gain <= 1.05) return samples;

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = samples[i] * gain;
  }
  return out;
}

/** Dropped only when the whole line is just this phrase ("channel-a subscribe pannunga" is real speech). */
const HALLUCINATIONS = ["thanks for watching", "thank you for watching", "subscribe", "amara.org", "subtitles by", "captioned by", "mbc"];
/** Tamil news lines the model invents over music: dropped wherever they appear. */
const TAMIL_NEWS_HALLUCINATIONS = ["நரேந்திரமோடி", "குடியுரிமை திருத்த", "இதுதொடர்பாக பிரதமர்", "வாழ்த்துச் செய்தியில்"];

function isHallucinated(text: string): boolean {
  const lower = text.toLowerCase();
  if (TAMIL_NEWS_HALLUCINATIONS.some((h) => lower.includes(h))) return true;
  const bare = lower.replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
  return HALLUCINATIONS.some((h) => bare.includes(h) && bare.length <= h.length + 6);
}

/**
 * Normalizes Indic / Tamil Unicode orthography cleanly:
 * composes canonical NFC characters, removes stray spaces before dependent vowel signs/pulli,
 * removes invalid word-leading vowel signs, and collapses accidental duplicate combining marks.
 */
function normalizeIndicText(raw: string): string {
  return cleanCaptionText(raw)
    .replace(/\s+([\u0BBE-\u0BCD\u0BD7\u093E-\u094D\u0C3E-\u0C4D\u0CBE-\u0CCD\u0D3E-\u0D4D])/g, "$1")
    .replace(/([\u0BBE-\u0BCD\u0BD7])\1+/g, "$1")
    .replace(/(^|\s)[\u0B82\u0BBE-\u0BCD\u0BD7]+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Collapses accidental hallucinated word/phrase loops (>=3 repeats) without corrupting UTF-8 BPE syllables. */
function collapseWordLoops(text: string): string {
  const words = text.trim().split(/\s+/);
  if (words.length < 3) return text.trim();
  const out: string[] = [];
  let repeat = 0;
  for (let i = 0; i < words.length; i++) {
    if (i > 0 && words[i] === words[i - 1]) {
      repeat++;
      if (repeat >= 2) continue;
    } else {
      repeat = 0;
    }
    out.push(words[i]);
  }
  return out.join(" ");
}

/**
 * Computes tight acoustic voice onset/offset inside a padded slice using 25ms RMS frames
 * so captions never appear during silent pre-roll/post-roll.
 */
function detectActiveVocalSpan(samples: Float32Array, sampleRate = 16000): { startSec: number; endSec: number } {
  const dur = samples.length / sampleRate;
  const hop = 400; // 25ms
  if (samples.length < hop * 4) return { startSec: 0, endSec: dur };

  const rms: number[] = [];
  let maxRms = 0;
  for (let p = 0; p + hop <= samples.length; p += hop) {
    let s = 0;
    for (let j = p; j < p + hop; j += 2) {
      const v = samples[j];
      s += v * v;
    }
    const r = Math.sqrt(s / (hop / 2));
    rms.push(r);
    if (r > maxRms) maxRms = r;
  }
  if (!rms.length || maxRms < 0.002) return { startSec: 0, endSec: dur };

  const sorted = [...rms].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.15)] ?? 0;
  const gate = Math.max(floor * 1.6, maxRms * 0.14);

  let first = 0;
  while (first < rms.length - 1 && rms[first] < gate) first++;
  let last = rms.length - 1;
  while (last > first && rms[last] < gate) last--;

  const startSec = Math.max(0, (first * hop) / sampleRate - 0.04);
  const endSec = Math.min(dur, Math.max(startSec + 0.25, ((last + 1) * hop) / sampleRate + 0.05));
  return { startSec, endSec };
}

/**
 * Aligns words inside `[localStart, localEnd]` against real 25ms acoustic energy bursts
 * so word highlights accelerate across silent micro-pauses and lock onto spoken/sung syllables.
 */
function alignWordsByEnergy(
  text: string,
  samples: Float32Array,
  localStart: number,
  localEnd: number,
  absBaseSec: number,
  sampleRate = 16000,
): Array<{ word: string; start: number; end: number }> {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];

  const safeEnd = Math.max(localStart + 0.18, localEnd);
  const i0 = Math.max(0, Math.floor(localStart * sampleRate));
  const i1 = Math.min(samples.length, Math.ceil(safeEnd * sampleRate));
  const binSamples = 400; // 25ms bins
  const binDur = binSamples / sampleRate;

  const energies: number[] = [];
  for (let p = i0; p < i1; p += binSamples) {
    const end = Math.min(i1, p + binSamples);
    let sum = 0;
    let cnt = 0;
    for (let j = p; j < end; j += 2) {
      const v = samples[j];
      sum += v * v;
      cnt++;
    }
    energies.push(Math.sqrt(sum / Math.max(1, cnt)));
  }

  if (energies.length < 2) {
    const dur = safeEnd - localStart;
    const step = dur / tokens.length;
    return tokens.map((word, idx) => ({
      word,
      start: absBaseSec + localStart + idx * step,
      end: absBaseSec + localStart + (idx + 1) * step,
    }));
  }

  const maxE = Math.max(0.001, ...energies);
  const floorE = maxE * 0.08;
  // Energy weight favors vocal peaks while keeping small floor progression so timing advances smoothly
  const weights = energies.map((e) => Math.max(0.12, (e - floorE) / maxE + 0.12));
  const cumE: number[] = [0];
  for (let i = 0; i < weights.length; i++) cumE.push(cumE[i] + weights[i]);
  const totalE = cumE[cumE.length - 1] || 1;

  const wordWeights = tokens.map((w) => Math.max(2, w.normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "").length));
  const totalW = wordWeights.reduce((a, b) => a + b, 0) || tokens.length;

  const binTimeAtEnergy = (targetFrac: number): number => {
    const targetE = targetFrac * totalE;
    let lo = 0;
    let hi = cumE.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumE[mid] < targetE) lo = mid + 1;
      else hi = mid;
    }
    const idx = Math.max(1, lo);
    const prevE = cumE[idx - 1];
    const spanE = Math.max(1e-6, cumE[idx] - prevE);
    const sub = (targetE - prevE) / spanE;
    return Math.min(safeEnd, localStart + ((idx - 1 + sub) * binDur));
  };

  let accW = 0;
  let prevTime = localStart;
  return tokens.map((word, i) => {
    accW += wordWeights[i];
    const nextTime = i === tokens.length - 1 ? safeEnd : Math.max(prevTime + 0.06, binTimeAtEnergy(accW / totalW));
    const item = {
      word,
      start: absBaseSec + prevTime,
      end: absBaseSec + Math.min(safeEnd, nextTime),
    };
    prevTime = item.end - absBaseSec;
    return item;
  });
}

/**
 * Splits an audio range [wStart, wEnd] into tight acoustic voice-activity phrase segments (2s-6.5s)
 * separated by natural pauses (>=250ms), with 100ms context padding.
 */
function detectVadPhraseSlices(
  audio: Float32Array,
  wStart: number,
  wEnd: number,
  sampleRate = 16000,
): Array<{ startSample: number; endSample: number }> {
  const hop = 800; // 50ms frame
  const span = wEnd - wStart;
  if (span <= sampleRate * 6.5) {
    return [{ startSample: wStart, endSample: wEnd }];
  }

  const rmsFrames: number[] = [];
  for (let p = wStart; p < wEnd; p += hop) {
    const end = Math.min(wEnd, p + hop);
    let sum = 0;
    let cnt = 0;
    for (let j = p; j < end; j += 4) {
      const v = audio[j];
      sum += v * v;
      cnt++;
    }
    rmsFrames.push(Math.sqrt(sum / Math.max(1, cnt)));
  }

  const sortedRms = [...rmsFrames].sort((a, b) => a - b);
  const floor = sortedRms[Math.floor(sortedRms.length * 0.2)] ?? 0.002;
  const median = sortedRms[Math.floor(sortedRms.length * 0.5)] ?? 0.008;
  const thresh = Math.max(0.0032, Math.min(0.032, floor * 1.85 + (median - floor) * 0.25));

  const minSilenceFrames = 7; // 350ms pause splits phrases cleanly while keeping sung notes unbroken
  const padFrames = 2; // 100ms context pad
  const maxFrames = 130; // 6.5s max phrase keeps timestamps tightly synced
  const minSplitFrames = 60; // 3s min before splitting long singing/speech

  const active = rmsFrames.map((r) => r >= thresh);
  let gap = 0;
  for (let i = 0; i < active.length; i++) {
    if (!active[i]) {
      gap++;
    } else {
      if (gap > 0 && gap < minSilenceFrames && i - gap > 0) {
        for (let g = i - gap; g < i; g++) active[g] = true;
      }
      gap = 0;
    }
  }

  const rawRuns: Array<{ f0: number; f1: number }> = [];
  let inRun = false;
  let runStart = 0;
  for (let i = 0; i < active.length; i++) {
    if (active[i] && !inRun) {
      inRun = true;
      runStart = i;
    } else if (!active[i] && inRun) {
      inRun = false;
      if (i - runStart >= 8) rawRuns.push({ f0: runStart, f1: i });
    }
  }
  if (inRun && active.length - runStart >= 8) {
    rawRuns.push({ f0: runStart, f1: active.length });
  }

  if (!rawRuns.length) {
    const fallback: Array<{ startSample: number; endSample: number }> = [];
    const step = 7 * sampleRate;
    for (let s = wStart; s < wEnd; s += step) {
      fallback.push({ startSample: s, endSample: Math.min(wEnd, s + step) });
    }
    return fallback;
  }

  const out: Array<{ startSample: number; endSample: number }> = [];
  for (const r of rawRuns) {
    let curStart = Math.max(0, r.f0 - padFrames);
    const runEnd = Math.min(rmsFrames.length, r.f1 + padFrames);

    while (runEnd - curStart > maxFrames) {
      let bestIdx = curStart + maxFrames;
      let bestVal = Infinity;
      for (let k = curStart + minSplitFrames; k <= Math.min(runEnd - 10, curStart + maxFrames); k++) {
        if (rmsFrames[k] < bestVal) {
          bestVal = rmsFrames[k];
          bestIdx = k;
        }
      }
      out.push({
        startSample: Math.max(wStart, wStart + curStart * hop),
        endSample: Math.min(wEnd, wStart + bestIdx * hop),
      });
      curStart = Math.max(curStart + 15, bestIdx - 1);
    }

    const s0 = Math.max(wStart, wStart + curStart * hop);
    const s1 = Math.min(wEnd, wStart + runEnd * hop);
    if (s1 - s0 >= sampleRate * 0.45) {
      out.push({ startSample: s0, endSample: s1 });
    }
  }
  return out;
}

/**
 * Strips hallucinations, normalizes Tamil/Indic Unicode orthography, and strips stray noise tokens.
 */
function filterByTargetLanguage(raw: string, language: string): string {
  let text = collapseWordLoops(normalizeIndicText(raw));
  if (!text) return "";
  if (isHallucinated(text)) return "";
  if (!language || language === "auto") return text;
  // Tamil speech that came out in Malayalam / Telugu / Hindi letters: move it back to Tamil instead of losing it.
  if (language === "tamil") text = indicToTamil(text);

  const ranges: Record<string, RegExp> = {
    tamil: /[\u0B80-\u0BFF]/,
    hindi: /[\u0900-\u097F]/,
    marathi: /[\u0900-\u097F]/,
    kannada: /[\u0C80-\u0CFF]/,
    telugu: /[\u0C00-\u0C7F]/,
    malayalam: /[\u0D00-\u0D7F]/,
    bengali: /[\u0980-\u09FF]/,
    arabic: /[\u0600-\u06FF]/,
    japanese: /[\u3040-\u30FF\u4E00-\u9FFF]/,
    korean: /[\uAC00-\uD7AF]/,
  };

  const rx = ranges[language];
  if (rx) {
    // Keep target-script words or clean multi-letter English/number tokens (drop stray 1-letter Latin glitches)
    const cleaned = text
      .split(/\s+/)
      .filter((tok) => rx.test(tok) || /^[a-zA-Z0-9]{2,}[.,!?'"():;-]*$/.test(tok) || /^[0-9]+[.,!?]*$/.test(tok))
      .join(" ")
      .trim();
    return normalizeIndicText(cleaned);
  }

  if (language === "english") {
    const ascii = text.replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
    return /[a-zA-Z0-9]/.test(ascii) ? ascii : "";
  }
  return text;
}

/** Detects spoken language from returned Unicode script when auto-detecting. */
function detectScriptLanguage(text: string): string | null {
  if (!text) return null;
  const tamil = (text.match(/[\u0B80-\u0BFF]/g) || []).length;
  const hindi = (text.match(/[\u0900-\u097F]/g) || []).length;
  const telugu = (text.match(/[\u0C00-\u0C7F]/g) || []).length;
  const kannada = (text.match(/[\u0C80-\u0CFF]/g) || []).length;
  const malayalam = (text.match(/[\u0D00-\u0D7F]/g) || []).length;
  const japanese = (text.match(/[\u3040-\u30FF]/g) || []).length;
  const korean = (text.match(/[\uAC00-\uD7AF]/g) || []).length;
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;

  const counts: [string, number][] = [
    ["tamil", tamil],
    ["hindi", hindi],
    ["telugu", telugu],
    ["kannada", kannada],
    ["malayalam", malayalam],
    ["japanese", japanese],
    ["korean", korean],
    ["arabic", arabic],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  if (counts[0][1] >= 5) return counts[0][0];
  const latin = (text.match(/[a-zA-Z]/g) || []).length;
  if (latin >= 16) return "english";
  return null;
}

self.addEventListener("message", async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === "abort") {
    aborted = true;
    return;
  }
  if (msg.type !== "transcribe") return;

  aborted = false;
  try {
    self.postMessage({ type: "status", text: "Loading AI voice model…", progress: 0 });
    const { transcriber, activeModelId } = await getTranscriber(msg.modelId);
    if (aborted) {
      self.postMessage({ type: "done", chunks: [], aborted: true });
      return;
    }

    const sampleRate = 16000;
    const totalSamples = msg.audio.length;
    const totalSec = totalSamples / sampleRate;
    const baseOffset = msg.baseOffsetSec ?? 0;
    const isEnglishOnly = activeModelId.endsWith(".en");
    const isFineTunedTamil = activeModelId === "santhosh63/whisper-tamil-medium-web";

    // Split by acoustic speech pauses (VAD phrase slices, 2-11s) so captions lock cleanly to vocals & skip BGM breaks
    const slices: Array<{ startSample: number; endSample: number }> = [];
    if (msg.windows && msg.windows.length > 0) {
      for (const w of msg.windows) {
        const wStart = Math.max(0, Math.floor(w.startSec * sampleRate));
        const wEnd = Math.min(totalSamples, Math.ceil(w.endSec * sampleRate));
        slices.push(...detectVadPhraseSlices(msg.audio, wStart, wEnd, sampleRate));
      }
    } else {
      slices.push(...detectVadPhraseSlices(msg.audio, 0, totalSamples, sampleRate));
    }

    const plannedSec = slices.reduce((acc, s) => acc + (s.endSample - s.startSample) / sampleRate, 0) || totalSec;
    let processedPlannedSec = 0;
    const allChunks: Array<{ text: string; timestamp: [number, number]; words?: Array<{ word: string; start: number; end: number }> }> = [];
    let lockedLang = msg.language && msg.language !== "auto" ? msg.language : "";
    let detectedLang = lockedLang || "";

    self.postMessage({ type: "status", text: `Listening to voice (0 / ${slices.length} phrases)…`, progress: 25 });

    for (let i = 0; i < slices.length; i++) {
      if (aborted) break;
      const { startSample, endSample } = slices[i];
      const rawSlice = msg.audio.subarray(startSample, endSample);
      const sliceStartSec = startSample / sampleRate;
      const sliceEndSec = endSample / sampleRate;
      const sliceDur = sliceEndSec - sliceStartSec;
      const { rms, peak, activeRatio } = sliceStats(rawSlice);

      if (rawSlice.length >= 1600 && rms >= 0.002 && (activeRatio >= 0.04 || peak >= 0.015)) {
        const vocalSpan = detectActiveVocalSpan(rawSlice, sampleRate);
        const slice = normalizeSlice(rawSlice, rms, peak);
        const activeLang = lockedLang || (msg.language !== "auto" ? msg.language : "");
        const isIndic = ["tamil", "hindi", "telugu", "kannada", "malayalam"].includes(activeLang);

        // NOTE: Never pass no_repeat_ngram_size for Tamil/Indic (UTF-8 BPE syllables repeat 3-4 byte tokens!),
        // and avoid forcing max_new_tokens when return_timestamps is enabled so _generate_with_seek stays active.
        const baseOpts: Record<string, unknown> = {
          return_timestamps: isFineTunedTamil ? false : true,
          condition_on_prev_tokens: false,
        };
        if (isFineTunedTamil) {
          baseOpts.max_new_tokens = 128;
        }
        if (!isIndic) {
          baseOpts.no_repeat_ngram_size = 3;
        }
        if (!isEnglishOnly) {
          if (activeLang) baseOpts.language = activeLang;
          baseOpts.task = msg.task;
        }

        let res: any;
        const wantBeams = isFineTunedTamil && sliceDur <= 7.5;
        if (wantBeams) {
          try {
            res = await transcriber(slice, { ...baseOpts, num_beams: 2 });
          } catch {
            res = await transcriber(slice, baseOpts);
          }
        } else {
          res = await transcriber(slice, baseOpts);
        }

        const rawChunks: Array<{ text: string; timestamp: [number, number | null] }> =
          !isFineTunedTamil && Array.isArray(res?.chunks) && res.chunks.length
            ? res.chunks
            : res?.text?.trim()
              ? [{ text: String(res.text).trim(), timestamp: [vocalSpan.startSec, vocalSpan.endSec] }]
              : [];

        let sliceText = "";
        const strictLang = msg.language && msg.language !== "auto" ? msg.language : "";
        for (let k = 0; k < rawChunks.length; k++) {
          const ch = rawChunks[k];
          const rawText = String(ch.text ?? "").trim();
          const text = strictLang ? filterByTargetLanguage(rawText, strictLang) : normalizeIndicText(collapseWordLoops(rawText));
          if (!text) continue;
          sliceText += ` ${text}`;

          const prevEnd = allChunks.length > 0 ? allChunks[allChunks.length - 1].timestamp[1] - (baseOffset + sliceStartSec) : 0;
          const t0Raw = Number(ch.timestamp?.[0]);
          const t0 = Number.isFinite(t0Raw)
            ? Math.max(vocalSpan.startSec, Math.min(vocalSpan.endSec - 0.15, t0Raw))
            : Math.max(vocalSpan.startSec, Math.min(vocalSpan.endSec - 0.15, prevEnd));

          const t1Raw = ch.timestamp?.[1];
          const nextT0Raw = Number(rawChunks[k + 1]?.timestamp?.[0]);
          const fallbackEnd =
            Number.isFinite(nextT0Raw) && nextT0Raw > t0
              ? nextT0Raw
              : vocalSpan.endSec;

          const t1 =
            typeof t1Raw === "number" && Number.isFinite(t1Raw) && t1Raw > t0
              ? Math.min(vocalSpan.endSec, t1Raw)
              : Math.max(t0 + 0.18, Math.min(vocalSpan.endSec, fallbackEnd));

          const alignedWords = alignWordsByEnergy(text, rawSlice, t0, t1, baseOffset + sliceStartSec, sampleRate);
          allChunks.push({
            text,
            timestamp: [baseOffset + sliceStartSec + t0, baseOffset + sliceStartSec + t1],
            words: alignedWords,
          });
        }

        if (!lockedLang && sliceText.trim()) {
          const guess = detectScriptLanguage(sliceText);
          if (guess) {
            detectedLang = guess;
            if (guess !== "english") lockedLang = guess;
          }
        }
      }

      processedPlannedSec += sliceDur;
      const phrasePct = Math.round(((i + 1) / Math.max(1, slices.length)) * 100);
      const overallPct = 25 + Math.round(((i + 1) / Math.max(1, slices.length)) * 75);
      self.postMessage({
        type: "partial",
        chunks: allChunks,
        progress: overallPct,
        phraseProgress: phrasePct,
        processedSec: Math.round(processedPlannedSec),
        totalSec: Math.round(plannedSec),
        detectedLanguage: detectedLang || undefined,
      });
    }

    allChunks.sort((a, b) => a.timestamp[0] - b.timestamp[0]);
    self.postMessage({
      type: "done",
      chunks: allChunks,
      aborted,
      detectedLanguage: detectedLang || undefined,
    });
  } catch (err: any) {
    self.postMessage({ type: "error", message: err?.message || "Transcription failed." });
  }
});
