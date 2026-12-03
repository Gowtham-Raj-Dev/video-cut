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
  onStatus?: (status: string) => void;
  onProgress?: (percent: number) => void;
}

export interface TranscribeOutput {
  cues: SubtitleCue[];
  audioSamples?: Float32Array;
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

/** Parses a 16-bit PCM WAV buffer into normalized mono Float32Array [-1, 1]. */
function parseWavPcm16(wavBytes: Uint8Array): Float32Array {
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  // Find 'data' subchunk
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
 * Extracts 16kHz mono PCM audio from any video file.
 * Fast browser decode for standard MP4/WebM; FFmpeg WASM fallback for MKV, huge files, or multi-audio tracks.
 */
export async function extractMonoAudio16k(
  file: File,
  audioTrack: number,
  onStatus?: (s: string) => void,
): Promise<Float32Array> {
  const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
  const canTryWebAudio = audioTrack < 0 && file.size <= 140 * 1024 * 1024 && ext !== "mkv" && ext !== "avi";

  if (canTryWebAudio && typeof AudioContext !== "undefined") {
    try {
      onStatus?.("Decoding audio stream…");
      const raw = await file.arrayBuffer();
      const ctx = new AudioContext({ sampleRate: 16000 });
      try {
        const decoded = await ctx.decodeAudioData(raw);
        const len = Math.ceil(decoded.duration * 16000);
        if (decoded.sampleRate === 16000 && decoded.numberOfChannels === 1) {
          return new Float32Array(decoded.getChannelData(0));
        }
        const offline = new OfflineAudioContext(1, len, 16000);
        const src = offline.createBufferSource();
        src.buffer = decoded;
        src.connect(offline.destination);
        src.start(0);
        const rendered = await offline.startRendering();
        return new Float32Array(rendered.getChannelData(0));
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch {
      // Fall through to FFmpeg WASM extraction
    }
  }

  onStatus?.("Extracting audio track via FFmpeg…");
  const ffmpeg = await getFFmpegInstance();
  const stamp = Date.now();
  const inName = `ai_in_${stamp}.${ext}`;
  const outName = `ai_out_${stamp}.wav`;
  await ffmpeg.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
  try {
    const trk = Math.max(0, audioTrack);
    await ffmpeg.exec([
      "-hide_banner",
      "-y",
      "-i",
      inName,
      "-map",
      `0:a:${trk}`,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "pcm_s16le",
      "-f",
      "wav",
      outName,
    ]);
    const wavBytes = (await ffmpeg.readFile(outName)) as Uint8Array;
    return parseWavPcm16(wavBytes);
  } finally {
    await ffmpeg.deleteFile(inName).catch(() => {});
    await ffmpeg.deleteFile(outName).catch(() => {});
  }
}

let sharedWorker: Worker | null = null;

function runWorkerTranscribe(
  audio: Float32Array,
  modelId: string,
  language: string,
  task: "transcribe" | "translate",
  onStatus?: (s: string) => void,
  onProgress?: (p: number) => void,
): Promise<{ text: string; chunks?: Array<{ text: string; timestamp: [number, number | null] }> }> {
  return new Promise((resolve, reject) => {
    if (!sharedWorker) {
      sharedWorker = new Worker(new URL("./ai-worker.ts", import.meta.url), { type: "module" });
    }
    const w = sharedWorker;

    const cleanup = () => {
      w.removeEventListener("message", onMsg);
      w.removeEventListener("error", onErr);
    };

    const onMsg = (ev: MessageEvent) => {
      const d = ev.data;
      if (d?.type === "status") onStatus?.(d.text);
      else if (d?.type === "progress" && typeof d.progress === "number") {
        onProgress?.(d.progress);
        onStatus?.(`Downloading AI model (${d.progress}%)…`);
      } else if (d?.type === "done") {
        cleanup();
        resolve(d.result);
      } else if (d?.type === "error") {
        cleanup();
        reject(new Error(d.message || "AI transcription failed."));
      }
    };

    const onErr = (ev: ErrorEvent) => {
      cleanup();
      sharedWorker?.terminate();
      sharedWorker = null;
      reject(new Error(ev.message || "AI worker crashed."));
    };

    w.addEventListener("message", onMsg);
    w.addEventListener("error", onErr);
    const copy = new Float32Array(audio);
    w.postMessage({ type: "transcribe", audio: copy, modelId, language, task }, [copy.buffer]);
  });
}

function chunksToCues(
  chunks: Array<{ text: string; timestamp: [number, number | null] }> | undefined,
  fullText: string,
  durationSec: number,
  maxWords: number,
): SubtitleCue[] {
  if (!chunks?.length) {
    const clean = fullText.trim();
    if (!clean) return [];
    const words = syncWordsTiming(clean, 0, Math.max(1, durationSec));
    return rechunkCues([{ id: newCueId(), start: 0, end: Math.max(1, durationSec), text: clean, words }], maxWords);
  }

  // Merge punctuation-only chunks onto the previous word, and sanitize null end timestamps.
  const words: SubtitleWord[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const raw = chunks[i].text.trim();
    if (!raw) continue;
    const t0 = Math.max(0, chunks[i].timestamp?.[0] ?? (words[words.length - 1]?.end ?? 0));
    const nextStart = chunks[i + 1]?.timestamp?.[0];
    const t1 = Math.max(
      t0 + 0.08,
      chunks[i].timestamp?.[1] ?? (typeof nextStart === "number" ? nextStart : Math.min(durationSec, t0 + 0.45)),
    );

    if (/^[.,!?;:…]+$/.test(raw) && words.length) {
      words[words.length - 1].word += raw;
      words[words.length - 1].end = Math.max(words[words.length - 1].end, t1);
      continue;
    }

    // If a chunk contains multiple words, distribute across [t0, t1]
    const subWords = raw.split(/\s+/).filter(Boolean);
    if (subWords.length > 1) {
      words.push(...syncWordsTiming(raw, t0, t1));
    } else {
      words.push({ word: raw, start: t0, end: t1 });
    }
  }

  if (!words.length) return [];
  const base: SubtitleCue = {
    id: newCueId(),
    start: words[0].start,
    end: words[words.length - 1].end,
    text: words.map((w) => w.word).join(" "),
    words,
  };
  return rechunkCues([base], maxWords);
}

async function transcribeCloudApi(
  audio: Float32Array,
  provider: "groq" | "openai",
  apiKey: string,
  language: string,
  maxWords: number,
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
      timestamp: [Number(w.start ?? 0), Number(w.end ?? 0)] as [number, number],
    }));
    return chunksToCues(chunks, data.text ?? "", durationSec, maxWords);
  }
  if (Array.isArray(data.segments) && data.segments.length) {
    const cues: SubtitleCue[] = data.segments
      .map((s: any) => {
        const text = String(s.text ?? "").trim();
        const start = Number(s.start ?? 0);
        const end = Math.max(start + 0.15, Number(s.end ?? start + 1));
        return { id: newCueId(), start, end, text, words: syncWordsTiming(text, start, end) };
      })
      .filter((c: SubtitleCue) => c.text);
    return rechunkCues(cues, maxWords);
  }
  return chunksToCues(undefined, String(data.text ?? ""), durationSec, maxWords);
}

/** Main entry point: extracts audio and runs either Local AI Whisper or Groq/OpenAI Whisper. */
export async function autoTranscribeVideo(opts: TranscribeOptions): Promise<TranscribeOutput> {
  const maxWords = opts.maxWordsPerLine ?? 3;
  const audio = await extractMonoAudio16k(opts.file, opts.audioTrack, opts.onStatus);
  if (!audio.length) throw new Error("No audio stream found in this video.");

  const durationSec = audio.length / 16000;
  if ((opts.provider === "groq" || opts.provider === "openai") && opts.apiKey?.trim()) {
    const cues = await transcribeCloudApi(audio, opts.provider, opts.apiKey, opts.language, maxWords, opts.onStatus);
    return { cues, audioSamples: audio };
  }

  const modelId: WhisperModelId =
    opts.modelId ?? (opts.language === "english" ? "Xenova/whisper-tiny.en" : "Xenova/whisper-tiny");

  const res = await runWorkerTranscribe(
    audio,
    modelId,
    opts.language,
    opts.task ?? "transcribe",
    opts.onStatus,
    opts.onProgress,
  );
  const cues = chunksToCues(res.chunks, res.text, durationSec, maxWords);
  return { cues, audioSamples: audio };
}
