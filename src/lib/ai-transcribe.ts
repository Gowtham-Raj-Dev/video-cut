import { getFFmpegInstance } from "@/lib/ffmpeg-processor";
import { SubtitleCue, SubtitleWord, newCueId, rechunkCues, syncWordsTiming } from "@/lib/subtitles";

export type WhisperModelId = "Xenova/whisper-tiny" | "Xenova/whisper-tiny.en" | "Xenova/whisper-base";

export interface TranscribeOptions {
  file: File;
  audioTrack: number;
  language: string; // "auto" | "english" | "tamil" | "hindi" | "telugu" | ...
  task?: "transcribe" | "translate";
  modelId?: WhisperModelId;
  maxWordsPerLine?: number;
  provider?: "local" | "groq" | "openai";
  apiKey?: string;
  /** Optional range in source seconds (fast mode for a single part / clip). */
  startSec?: number;
  endSec?: number;
  onStatus?: (status: string) => void;
  onProgress?: (percent: number) => void;
  onPartial?: (cues: SubtitleCue[]) => void;
}

export interface TranscribeOutput {
  cues: SubtitleCue[];
  audioSamples?: Float32Array;
  aborted?: boolean;
}

export const AI_LANGUAGES = [
  { id: "auto", label: "Auto detect", whisper: "auto", iso: "" },
  { id: "english", label: "English", whisper: "english", iso: "en" },
  { id: "tamil", label: "Tamil (தமிழ்)", whisper: "tamil", iso: "ta" },
  { id: "hindi", label: "Hindi (हिन्दी)", whisper: "hindi", iso: "hi" },
  { id: "telugu", label: "Telugu (తెలుగు)", whisper: "telugu", iso: "te" },
  { id: "malayalam", label: "Malayalam", whisper: "malayalam", iso: "ml" },
  { id: "kannada", label: "Kannada", whisper: "kannada", iso: "kn" },
  { id: "spanish", label: "Spanish", whisper: "spanish", iso: "es" },
  { id: "french", label: "French", whisper: "french", iso: "fr" },
  { id: "japanese", label: "Japanese", whisper: "japanese", iso: "ja" },
  { id: "korean", label: "Korean", whisper: "korean", iso: "ko" },
];

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

/** Parses a 16-bit PCM WAV buffer into normalized mono Float32Array [-1, 1]. */
function parseWavPcm16(wavBytes: Uint8Array): Float32Array {
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  let offset = 12;
  while (offset + 8 <= wavBytes.length) {
    const id = String.fromCharCode(wavBytes[offset], wavBytes[offset + 1], wavBytes[offset + 2], wavBytes[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    if (id === "data") {
      const start = offset + 8;
      const count = Math.min(Math.floor(size / 2), Math.floor((wavBytes.length - start) / 2));
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = view.getInt16(start + i * 2, true) / 32768;
      }
      return out;
    }
    offset += 8 + size + (size % 2);
  }
  return new Float32Array(0);
}

/** Encodes a Float32Array (16kHz mono) as a compact 16-bit PCM WAV Blob for cloud Whisper APIs. */
function encodeWavBlob(samples: Float32Array, sampleRate = 16000): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/**
 * Extracts 16kHz mono PCM audio from any video file (optionally bounded to [startSec, endSec]).
 * Fast browser decode for standard MP4/WebM; FFmpeg WASM fallback for MKV, huge files, or multi-audio tracks.
 */
export async function extractMonoAudio16k(
  file: File,
  audioTrack: number,
  onStatus?: (s: string) => void,
  startSec?: number,
  endSec?: number,
): Promise<Float32Array> {
  const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
  const canTryWebAudio = audioTrack < 0 && file.size <= 160 * 1024 * 1024 && ext !== "mkv" && ext !== "avi";

  if (canTryWebAudio && typeof AudioContext !== "undefined") {
    try {
      onStatus?.("Decoding audio stream…");
      const raw = await file.arrayBuffer();
      const ctx = new AudioContext({ sampleRate: 16000 });
      try {
        const decoded = await ctx.decodeAudioData(raw);
        let samples: Float32Array;
        if (decoded.sampleRate === 16000 && decoded.numberOfChannels === 1) {
          samples = new Float32Array(decoded.getChannelData(0));
        } else {
          const len = Math.ceil(decoded.duration * 16000);
          const offline = new OfflineAudioContext(1, len, 16000);
          const src = offline.createBufferSource();
          src.buffer = decoded;
          src.connect(offline.destination);
          src.start(0);
          const rendered = await offline.startRendering();
          samples = new Float32Array(rendered.getChannelData(0));
        }
        if (startSec !== undefined && endSec !== undefined) {
          const a = Math.max(0, Math.floor(startSec * 16000));
          const b = Math.min(samples.length, Math.ceil(endSec * 16000));
          return samples.slice(a, b);
        }
        return samples;
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch {
      // Fall through to FFmpeg WASM extraction
    }
  }

  onStatus?.("Extracting audio track…");
  const ffmpeg = await getFFmpegInstance();
  const stamp = Date.now();
  const inName = `ai_in_${stamp}.${ext}`;
  const outName = `ai_out_${stamp}.wav`;
  await ffmpeg.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
  try {
    const trk = Math.max(0, audioTrack);
    const args = ["-hide_banner", "-y"];
    if (startSec !== undefined && endSec !== undefined && endSec > startSec) {
      args.push("-ss", startSec.toFixed(3), "-t", (endSec - startSec).toFixed(3));
    }
    args.push("-i", inName, "-map", `0:a:${trk}`, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", outName);
    await ffmpeg.exec(args);
    const wavBytes = (await ffmpeg.readFile(outName)) as Uint8Array;
    return parseWavPcm16(wavBytes);
  } finally {
    await ffmpeg.deleteFile(inName).catch(() => {});
    await ffmpeg.deleteFile(outName).catch(() => {});
  }
}

let sharedWorker: Worker | null = null;
let activeCancel: (() => void) | null = null;

export function cancelTranscribe(): void {
  if (activeCancel) activeCancel();
}

function chunksToCues(
  chunks: Array<{ text: string; timestamp: [number, number | null] }> | undefined,
  fullText: string,
  durationSec: number,
  maxWords: number,
  baseOffsetSec = 0,
): SubtitleCue[] {
  if (!chunks?.length) {
    const clean = fullText.trim();
    if (!clean) return [];
    const words = syncWordsTiming(clean, baseOffsetSec, baseOffsetSec + Math.max(1, durationSec));
    return rechunkCues([{ id: newCueId(), start: baseOffsetSec, end: baseOffsetSec + Math.max(1, durationSec), text: clean, words }], maxWords);
  }

  const out: SubtitleCue[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const raw = chunks[i].text.trim();
    if (!raw) continue;
    const t0 = Math.max(0, chunks[i].timestamp?.[0] ?? 0);
    const nextStart = chunks[i + 1]?.timestamp?.[0];
    const t1 = Math.max(
      t0 + 0.2,
      chunks[i].timestamp?.[1] ?? (typeof nextStart === "number" && nextStart > t0 ? nextStart : t0 + Math.max(0.8, raw.split(/\s+/).length * 0.4)),
    );
    const words: SubtitleWord[] = syncWordsTiming(raw, t0, t1);
    if (!words.length) continue;
    out.push({ id: newCueId(), start: t0, end: t1, text: raw, words });
  }
  return rechunkCues(out, maxWords);
}

function runWorkerTranscribe(
  audio: Float32Array,
  modelId: string,
  language: string,
  task: "transcribe" | "translate",
  baseOffsetSec: number,
  maxWords: number,
  onStatus?: (s: string) => void,
  onProgress?: (p: number) => void,
  onPartial?: (cues: SubtitleCue[]) => void,
): Promise<{ chunks: Array<{ text: string; timestamp: [number, number] }>; aborted: boolean }> {
  return new Promise((resolve, reject) => {
    if (!sharedWorker) {
      sharedWorker = new Worker(new URL("./ai-worker.ts", import.meta.url), { type: "module" });
    }
    const w = sharedWorker;
    let settled = false;

    const cleanup = () => {
      activeCancel = null;
      w.removeEventListener("message", onMsg);
      w.removeEventListener("error", onErr);
    };

    activeCancel = () => {
      w.postMessage({ type: "abort" });
      onStatus?.("Stopping after current slice…");
    };

    const onMsg = (ev: MessageEvent) => {
      const d = ev.data;
      if (d?.type === "status") {
        onStatus?.(d.text);
        if (typeof d.progress === "number") onProgress?.(d.progress);
      } else if (d?.type === "download") {
        onProgress?.(d.progress);
        onStatus?.(`Downloading AI model (${d.progress}%)…`);
      } else if (d?.type === "partial") {
        onProgress?.(d.progress);
        onStatus?.(`Reading speech ${fmtClock(d.processedSec)} / ${fmtClock(d.totalSec)}…`);
        if (Array.isArray(d.chunks) && d.chunks.length && onPartial) {
          onPartial(chunksToCues(d.chunks, "", audio.length / 16000, maxWords, baseOffsetSec));
        }
      } else if (d?.type === "done") {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ chunks: d.chunks ?? [], aborted: !!d.aborted });
      } else if (d?.type === "error") {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(d.message || "AI transcription failed."));
      }
    };

    const onErr = (ev: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      sharedWorker?.terminate();
      sharedWorker = null;
      reject(new Error(ev.message || "AI worker crashed."));
    };

    w.addEventListener("message", onMsg);
    w.addEventListener("error", onErr);
    const copy = new Float32Array(audio);
    w.postMessage({ type: "transcribe", audio: copy, modelId, language, task, baseOffsetSec }, [copy.buffer]);
  });
}

async function transcribeCloudApi(
  audio: Float32Array,
  provider: "groq" | "openai",
  apiKey: string,
  language: string,
  maxWords: number,
  baseOffsetSec: number,
  onStatus?: (s: string) => void,
): Promise<SubtitleCue[]> {
  onStatus?.(`Uploading compressed audio to ${provider === "groq" ? "Groq" : "OpenAI"} Whisper…`);
  const wavBlob = encodeWavBlob(audio, 16000);
  const endpoint =
    provider === "groq"
      ? "https://api.groq.com/openai/v1/audio/transcriptions"
      : "https://api.openai.com/v1/audio/transcriptions";

  const form = new FormData();
  form.append("file", new File([wavBlob], "audio.wav", { type: "audio/wav" }));
  form.append("model", provider === "groq" ? "whisper-large-v3-turbo" : "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");

  const langIso = AI_LANGUAGES.find((l) => l.id === language)?.iso;
  if (langIso) form.append("language", langIso);

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey.trim()}` },
    body: form,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`API error (${res.status}): ${errBody.slice(0, 160) || res.statusText}`);
  }

  const data = await res.json();
  const durationSec = audio.length / 16000;
  if (Array.isArray(data.words) && data.words.length) {
    const chunks = data.words.map((w: any) => ({
      text: String(w.word ?? ""),
      timestamp: [baseOffsetSec + Number(w.start ?? 0), baseOffsetSec + Number(w.end ?? 0)] as [number, number],
    }));
    return chunksToCues(chunks, data.text ?? "", durationSec, maxWords, baseOffsetSec);
  }
  if (Array.isArray(data.segments) && data.segments.length) {
    const cues: SubtitleCue[] = data.segments
      .map((s: any) => {
        const text = String(s.text ?? "").trim();
        const start = baseOffsetSec + Number(s.start ?? 0);
        const end = Math.max(start + 0.15, baseOffsetSec + Number(s.end ?? start + 1));
        return { id: newCueId(), start, end, text, words: syncWordsTiming(text, start, end) };
      })
      .filter((c: SubtitleCue) => c.text);
    return rechunkCues(cues, maxWords);
  }
  return chunksToCues(undefined, String(data.text ?? ""), durationSec, maxWords, baseOffsetSec);
}

/** Main entry point: extracts audio and runs either streaming Local AI Whisper or Groq/OpenAI Whisper. */
export async function autoTranscribeVideo(opts: TranscribeOptions): Promise<TranscribeOutput> {
  const maxWords = opts.maxWordsPerLine ?? 3;
  const baseOffset = opts.startSec ?? 0;
  const audio = await extractMonoAudio16k(opts.file, opts.audioTrack, opts.onStatus, opts.startSec, opts.endSec);
  if (!audio.length) throw new Error("No audio stream found in this video.");

  const durationSec = audio.length / 16000;
  if ((opts.provider === "groq" || opts.provider === "openai") && opts.apiKey?.trim()) {
    const cues = await transcribeCloudApi(audio, opts.provider, opts.apiKey, opts.language, maxWords, baseOffset, opts.onStatus);
    return { cues, audioSamples: audio };
  }

  const modelId: WhisperModelId =
    opts.modelId ?? (opts.language === "english" ? "Xenova/whisper-tiny.en" : "Xenova/whisper-tiny");

  const res = await runWorkerTranscribe(
    audio,
    modelId,
    opts.language,
    opts.task ?? "transcribe",
    baseOffset,
    maxWords,
    opts.onStatus,
    opts.onProgress,
    opts.onPartial,
  );
  const cues = chunksToCues(res.chunks, "", durationSec, maxWords, baseOffset);
  return { cues, audioSamples: audio, aborted: res.aborted };
}
