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

async function getTranscriber(modelId: string) {
  if (cachedPipeline && cachedModelId === modelId) return cachedPipeline;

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
      });
    }
  };

  try {
    cachedPipeline = await pipeline("automatic-speech-recognition", modelId, {
      device,
      dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
      progress_callback,
    } as any);
  } catch {
    cachedPipeline = await pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      dtype: "q8",
      progress_callback,
    } as any);
  }

  cachedModelId = modelId;
  return cachedPipeline;
}

function sliceRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < samples.length; i += 8) {
    const s = samples[i];
    sum += s * s;
    count++;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

/**
 * Gently boosts quiet speech slices (e.g., movie dubs / screen recordings) to target RMS
 * so Whisper recognizes Tamil, Hindi, Kannada, Telugu & English cleanly.
 */
function normalizeSlice(samples: Float32Array, rms: number): Float32Array {
  if (rms <= 0.001 || rms >= 0.09) return samples;
  const gain = Math.min(8, 0.11 / rms);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] * gain;
    out[i] = v > 0.96 ? 0.96 : v < -0.96 ? -0.96 : v;
  }
  return out;
}

const SCRIPT_PROMPTS: Record<string, string> = {
  tamil: "வணக்கம், இது தமிழ் பேச்சு. தமிழ் எழுத்துகளில் மட்டும் தெளிவாக எழுதவும்.",
  hindi: "नमस्ते, यह हिंदी बातचीत है। कृपया केवल हिंदी में लिखें।",
  kannada: "ನಮಸ್ಕಾರ, ಇದು ಕನ್ನಡ ಮಾತು. ಕನ್ನಡದಲ್ಲಿ ಮಾತ್ರ ಬರೆಯಿರಿ.",
  telugu: "నమస్కారం, ఇది తెలుగు సంభాషణ. తెలుగులో మాత్రమే రాయండి.",
  malayalam: "നമസ്കാരം, ഇത് മലയാളം സംഭാഷണമാണ്.",
  english: "Hello, this is clear English speech.",
};

const HALLUCINATIONS = [
  "thanks for watching",
  "thank you for watching",
  "subscribe",
  "amara.org",
  "subtitles by",
  "captioned by",
];

function filterByTargetLanguage(raw: string, language: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text || !language || language === "auto") return text;
  const lower = text.toLowerCase();
  if (HALLUCINATIONS.some((h) => lower === h || lower.includes(h))) return "";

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
    const cleaned = text
      .split(/\s+/)
      .filter((tok) => rx.test(tok) || /^[a-zA-Z0-9.,!?'"-]+$/.test(tok))
      .join(" ")
      .trim();
    return cleaned && rx.test(cleaned) ? cleaned : "";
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

    // Build processing windows (either explicit speech-active windows or sequential 22s slices)
    const sliceDurDefault = 22;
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

    self.postMessage({ type: "status", text: `Listening to voice (0 / ${slices.length})…`, progress: 1 });

    for (let i = 0; i < slices.length; i++) {
      if (aborted) break;
      const { startSample, endSample } = slices[i];
      const rawSlice = msg.audio.subarray(startSample, endSample);
      const sliceStartSec = startSample / sampleRate;
      const sliceEndSec = endSample / sampleRate;
      const rms = sliceRms(rawSlice);

      if (rawSlice.length >= 1600 && rms >= 0.0015) {
        const slice = normalizeSlice(rawSlice, rms);
        const activeLang = lockedLang || (msg.language !== "auto" ? msg.language : "");
        const isIndic = ["tamil", "hindi", "telugu", "kannada", "malayalam"].includes(activeLang);

        const opts: Record<string, unknown> = {
          return_timestamps: true,
          max_new_tokens: 160,
          repetition_penalty: isIndic ? 1.05 : 1.12,
        };
        if (!isIndic) {
          opts.no_repeat_ngram_size = 3;
        }
        if (!isEnglishOnly) {
          if (activeLang) {
            opts.language = activeLang;
            const promptText = SCRIPT_PROMPTS[activeLang];
            if (promptText && typeof transcriber?.processor?.get_prompt_ids === "function") {
              try {
                opts.prompt_ids = transcriber.processor.get_prompt_ids(promptText);
              } catch {}
            }
          }
          opts.task = msg.task;
        }

        const res = await transcriber(slice, opts);
        const sliceDur = sliceEndSec - sliceStartSec;
        const rawChunks: Array<{ text: string; timestamp: [number, number | null] }> =
          Array.isArray(res?.chunks) && res.chunks.length
            ? res.chunks
            : res?.text?.trim()
              ? [{ text: String(res.text).trim(), timestamp: [0, sliceDur] }]
              : [];

        let sliceText = "";
        const strictLang = msg.language && msg.language !== "auto" ? msg.language : "";
        for (const ch of rawChunks) {
          const rawText = String(ch.text ?? "").trim();
          const text = strictLang ? filterByTargetLanguage(rawText, strictLang) : rawText;
          if (!text) continue;
          sliceText += ` ${text}`;
          const t0 = Math.max(0, Math.min(sliceDur - 0.1, Number(ch.timestamp?.[0] ?? 0)));
          const t1Raw = ch.timestamp?.[1];
          const t1 =
            typeof t1Raw === "number" && Number.isFinite(t1Raw) && t1Raw > t0
              ? Math.min(sliceDur, t1Raw)
              : Math.min(sliceDur, t0 + Math.max(0.8, text.split(/\s+/).length * 0.42));
          allChunks.push({
            text,
            timestamp: [baseOffset + sliceStartSec + t0, baseOffset + sliceStartSec + t1],
          });
        }

        // Lock detected language once confident script is found in Auto mode
        if (!lockedLang && sliceText.trim()) {
          const guess = detectScriptLanguage(sliceText);
          if (guess) {
            detectedLang = guess;
            if (guess !== "english") {
              lockedLang = guess;
            }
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
