/// <reference lib="webworker" />

import { env, pipeline } from "@huggingface/transformers";

// Always fetch models from Hugging Face Hub and cache in browser CacheStorage.
env.allowLocalModels = false;
env.useBrowserCache = true;

let cachedModelId = "";
let cachedPipeline: any = null;
let aborted = false;

type WorkerRequest =
  | {
      type: "transcribe";
      audio: Float32Array;
      modelId: string;
      language: string;
      task: "transcribe" | "translate";
      baseOffsetSec?: number;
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
  // Subsample stride 8 for speed
  let count = 0;
  for (let i = 0; i < samples.length; i += 8) {
    const s = samples[i];
    sum += s * s;
    count++;
  }
  return Math.sqrt(sum / Math.max(1, count));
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
    self.postMessage({ type: "status", text: "Loading AI speech model…", progress: 0 });
    const transcriber = await getTranscriber(msg.modelId);
    if (aborted) {
      self.postMessage({ type: "done", chunks: [], aborted: true });
      return;
    }

    const sampleRate = 16000;
    const sliceSamples = 20 * sampleRate; // 20-second slices stream fast & never hang
    const totalSamples = msg.audio.length;
    const totalSec = totalSamples / sampleRate;
    const baseOffset = msg.baseOffsetSec ?? 0;
    const totalSlices = Math.max(1, Math.ceil(totalSamples / sliceSamples));
    const isEnglishOnly = msg.modelId.endsWith(".en");

    const allChunks: Array<{ text: string; timestamp: [number, number] }> = [];
    self.postMessage({ type: "status", text: `Reading speech (0 / ${totalSlices})…`, progress: 1 });

    for (let i = 0; i < totalSlices; i++) {
      if (aborted) break;
      const startSample = i * sliceSamples;
      const endSample = Math.min(totalSamples, startSample + sliceSamples);
      const slice = msg.audio.subarray(startSample, endSample);
      const sliceStartSec = startSample / sampleRate;
      const sliceEndSec = endSample / sampleRate;

      // Skip near-silent segments to avoid Whisper repetition hallucinations
      if (slice.length >= 1600 && sliceRms(slice) >= 0.0025) {
        const opts: Record<string, unknown> = {
          return_timestamps: true,
          max_new_tokens: 120,
          no_repeat_ngram_size: 3,
          repetition_penalty: 1.15,
        };
        if (!isEnglishOnly) {
          if (msg.language && msg.language !== "auto") opts.language = msg.language;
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

        for (const ch of rawChunks) {
          const text = String(ch.text ?? "").trim();
          if (!text) continue;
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
      }

      const pct = Math.round(((i + 1) / totalSlices) * 100);
      self.postMessage({
        type: "partial",
        chunks: allChunks,
        progress: pct,
        processedSec: Math.round(sliceEndSec),
        totalSec: Math.round(totalSec),
      });
    }

    self.postMessage({ type: "done", chunks: allChunks, aborted });
  } catch (err: any) {
    self.postMessage({ type: "error", message: err?.message || "Transcription failed." });
  }
});
