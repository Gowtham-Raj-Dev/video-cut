/// <reference lib="webworker" />

import { env, pipeline } from "@huggingface/transformers";

// Always fetch models from Hugging Face Hub and cache in browser CacheStorage.
env.allowLocalModels = false;
env.useBrowserCache = true;

let cachedModelId = "";
let cachedPipeline: any = null;

type WorkerRequest =
  | {
      type: "transcribe";
      audio: Float32Array;
      modelId: string;
      language: string;
      task: "transcribe" | "translate";
    };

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
    self.postMessage({
      type: "progress",
      status: p?.status ?? "loading",
      file: p?.file ?? "",
      progress: typeof p?.progress === "number" ? Math.round(p.progress) : undefined,
    });
  };

  try {
    cachedPipeline = await pipeline("automatic-speech-recognition", modelId, {
      device,
      dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
      progress_callback,
    } as any);
  } catch {
    // Fallback to pure WASM q8 if WebGPU fails on some GPUs
    cachedPipeline = await pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      dtype: "q8",
      progress_callback,
    } as any);
  }

  cachedModelId = modelId;
  return cachedPipeline;
}

self.addEventListener("message", async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type !== "transcribe") return;

  try {
    self.postMessage({ type: "status", text: "Loading AI speech model…" });
    const transcriber = await getTranscriber(msg.modelId);

    self.postMessage({ type: "status", text: "Reading audio & syncing word timestamps…" });
    const isEnglishOnly = msg.modelId.endsWith(".en");
    const opts: Record<string, unknown> = {
      return_timestamps: "word",
      chunk_length_s: 30,
      stride_length_s: 5,
    };
    if (!isEnglishOnly) {
      if (msg.language && msg.language !== "auto") opts.language = msg.language;
      opts.task = msg.task;
    }

    const result = await transcriber(msg.audio, opts);
    self.postMessage({ type: "done", result });
  } catch (err: any) {
    self.postMessage({ type: "error", message: err?.message || "Transcription failed." });
  }
});
