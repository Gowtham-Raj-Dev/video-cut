/// <reference lib="webworker" />

import { env, pipeline } from "@huggingface/transformers";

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

async function getTranscriber(modelId: string) {
  if (cachedPipeline && cachedModelId === modelId) return cachedPipeline;

  const alreadyCached = await isModelCached(modelId);
  const hasWebGPU = typeof navigator !== "undefined" && "gpu" in navigator;
  let device: "webgpu" | "wasm" = "wasm";
  if (hasWebGPU) {
    try {
      const adapter = await (navigator as any).gpu?.requestAdapter?.();
      if (adapter) device = "webgpu";
    } catch {
      device = "wasm";
    }
  }

  const progress_callback = (p: any) => {
    if (typeof p?.progress === "number") {
      self.postMessage({
        type: "download",
        file: p?.file ?? "",
        progress: Math.round(p.progress),
        cached: alreadyCached,
      });
    }
  };

  // Use consistent q8 weights across WebGPU and WASM so cached files are never downloaded twice.
  const loadWithHost = async (host: string) => {
    env.remoteHost = host;
    try {
      return await pipeline("automatic-speech-recognition", modelId, {
        device,
        dtype: "q8",
        progress_callback,
      } as any);
    } catch {
      return await pipeline("automatic-speech-recognition", modelId, {
        device: "wasm",
        dtype: "q8",
        progress_callback,
      } as any);
    }
  };

  try {
    cachedPipeline = await loadWithHost("https://huggingface.co/");
  } catch (err: any) {
    const msg = String(err?.message || err || "");
    if (/fetch|network|failed/i.test(msg)) {
      // Retry via HuggingFace mirror if primary CDN is blocked or unreachable
      cachedPipeline = await loadWithHost("https://hf-mirror.com/");
    } else {
      throw err;
    }
  }

  cachedModelId = modelId;
  return cachedPipeline;
}

function sliceStats(samples: Float32Array): { rms: number; peak: number } {
  if (!samples.length) return { rms: 0, peak: 0 };
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    const abs = s < 0 ? -s : s;
    if (abs > peak) peak = abs;
    sum += s * s;
    count++;
  }
  return { rms: Math.sqrt(sum / Math.max(1, count)), peak };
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

const HALLUCINATIONS = [
  "thanks for watching",
  "thank you for watching",
  "subscribe",
  "amara.org",
  "subtitles by",
  "captioned by",
  "mbc",
];

/**
 * Strips hallucinations and foreign-script drift when a specific language is selected,
 * while preserving valid target-script + mixed English loanwords (e.g. Tanglish).
 */
function filterByTargetLanguage(raw: string, language: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return "";
  const lower = text.toLowerCase();
  if (HALLUCINATIONS.some((h) => lower === h || lower.includes(h))) return "";
  if (!language || language === "auto") return text;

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
    // Keep tokens in the target script or clean ASCII words/numbers (drop accidental Hindi/Malayalam/CJK/Arabic tokens)
    const cleaned = text
      .split(/\s+/)
      .filter((tok) => rx.test(tok) || /^[a-zA-Z0-9.,!?'"():;-]+$/.test(tok))
      .join(" ")
      .trim();
    return cleaned;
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
    const transcriber = await getTranscriber(msg.modelId);
    if (aborted) {
      self.postMessage({ type: "done", chunks: [], aborted: true });
      return;
    }

    const sampleRate = 16000;
    const totalSamples = msg.audio.length;
    const totalSec = totalSamples / sampleRate;
    const baseOffset = msg.baseOffsetSec ?? 0;
    const isEnglishOnly = msg.modelId.endsWith(".en");

    // 25s slices stay inside Whisper's native 30s context window with clean timestamps
    const sliceDurDefault = 25;
    const slices: Array<{ startSample: number; endSample: number }> = [];
    if (msg.windows && msg.windows.length > 0) {
      for (const w of msg.windows) {
        const wStart = Math.max(0, Math.floor(w.startSec * sampleRate));
        const wEnd = Math.min(totalSamples, Math.ceil(w.endSec * sampleRate));
        const step = sliceDurDefault * sampleRate;
        for (let s = wStart; s < wEnd; s += step) {
          slices.push({ startSample: s, endSample: Math.min(wEnd, s + step) });
        }
      }
    } else {
      const sliceSamples = sliceDurDefault * sampleRate;
      for (let s = 0; s < totalSamples; s += sliceSamples) {
        slices.push({ startSample: s, endSample: Math.min(totalSamples, s + sliceSamples) });
      }
    }

    const allChunks: Array<{ text: string; timestamp: [number, number] }> = [];
    let lockedLang = msg.language && msg.language !== "auto" ? msg.language : "";
    let detectedLang = lockedLang || "";
    let supportsWordTs = true;

    self.postMessage({ type: "status", text: `Listening to voice (0 / ${slices.length})…`, progress: 1 });

    for (let i = 0; i < slices.length; i++) {
      if (aborted) break;
      const { startSample, endSample } = slices[i];
      const rawSlice = msg.audio.subarray(startSample, endSample);
      const sliceStartSec = startSample / sampleRate;
      const sliceEndSec = endSample / sampleRate;
      const { rms, peak } = sliceStats(rawSlice);

      if (rawSlice.length >= 1600 && rms >= 0.0012) {
        const slice = normalizeSlice(rawSlice, rms, peak);
        const activeLang = lockedLang || (msg.language !== "auto" ? msg.language : "");
        const isIndic = ["tamil", "hindi", "telugu", "kannada", "malayalam"].includes(activeLang);

        const baseOpts: Record<string, unknown> = {
          return_timestamps: supportsWordTs ? "word" : true,
          max_new_tokens: 440,
          condition_on_prev_tokens: false,
        };
        if (!isIndic) {
          baseOpts.no_repeat_ngram_size = 3;
        }
        if (!isEnglishOnly) {
          if (activeLang) baseOpts.language = activeLang;
          baseOpts.task = msg.task;
        }

        let res: any;
        try {
          res = await transcriber(slice, baseOpts);
        } catch {
          // Some Whisper ONNX models lack alignment_heads for word-level timestamps; fall back cleanly.
          supportsWordTs = false;
          res = await transcriber(slice, { ...baseOpts, return_timestamps: true });
        }

        const sliceDur = sliceEndSec - sliceStartSec;
        const rawChunks: Array<{ text: string; timestamp: [number, number | null] }> =
          Array.isArray(res?.chunks) && res.chunks.length
            ? res.chunks
            : res?.text?.trim()
              ? [{ text: String(res.text).trim(), timestamp: [0, sliceDur] }]
              : [];

        let sliceText = "";
        const strictLang = msg.language && msg.language !== "auto" ? msg.language : "";
        for (let k = 0; k < rawChunks.length; k++) {
          const ch = rawChunks[k];
          const rawText = String(ch.text ?? "").trim();
          const text = strictLang ? filterByTargetLanguage(rawText, strictLang) : rawText;
          if (!text) continue;
          sliceText += ` ${text}`;

          const prevEnd = allChunks.length > 0 ? allChunks[allChunks.length - 1].timestamp[1] - (baseOffset + sliceStartSec) : 0;
          const t0Raw = Number(ch.timestamp?.[0]);
          const t0 = Number.isFinite(t0Raw)
            ? Math.max(0, Math.min(sliceDur - 0.1, t0Raw))
            : Math.max(0, Math.min(sliceDur - 0.1, prevEnd));

          const t1Raw = ch.timestamp?.[1];
          const nextT0Raw = Number(rawChunks[k + 1]?.timestamp?.[0]);
          const fallbackEnd =
            Number.isFinite(nextT0Raw) && nextT0Raw > t0
              ? nextT0Raw
              : Math.min(sliceDur, t0 + Math.max(0.35, text.split(/\s+/).length * 0.38));

          const t1 =
            typeof t1Raw === "number" && Number.isFinite(t1Raw) && t1Raw > t0
              ? Math.min(sliceDur, t1Raw)
              : Math.max(t0 + 0.15, Math.min(sliceDur, fallbackEnd));

          allChunks.push({
            text,
            timestamp: [baseOffset + sliceStartSec + t0, baseOffset + sliceStartSec + t1],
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

      const pct = Math.round(((i + 1) / Math.max(1, slices.length)) * 100);
      self.postMessage({
        type: "partial",
        chunks: allChunks,
        progress: pct,
        processedSec: Math.round(sliceEndSec),
        totalSec: Math.round(totalSec),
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
