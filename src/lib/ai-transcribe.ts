import { getFFmpegInstance } from "@/lib/ffmpeg-processor";
import { SubtitleCue, SubtitleWord, newCueId, rechunkCues, syncWordsTiming } from "@/lib/subtitles";

export type WhisperModelId =
  | "santhosh63/whisper-tamil-medium-web"
  | "onnx-community/whisper-large-v3-turbo"
  | "Xenova/whisper-small"
  | "Xenova/whisper-base"
  | "Xenova/whisper-tiny"
  | "Xenova/whisper-tiny.en";

export interface TranscribeWindow {
  startSec: number;
  endSec: number;
}

export interface TranscribeOptions {
  file: File;
  audioTrack: number;
  language: string; // "auto" | "tamil" | "english" | "hindi" | "kannada" | "telugu" | ...
  task?: "transcribe" | "translate";
  modelId?: WhisperModelId;
  maxWordsPerLine?: number;
  provider?: "local" | "groq" | "openai";
  apiKey?: string;
  /** Optional range in source seconds (fast mode for a single part / clip). */
  startSec?: number;
  endSec?: number;
  /** Optional pre-extracted 16kHz mono PCM samples to avoid re-decoding. */
  audioSamples?: Float32Array;
  /** Optional high-activity speech windows to transcribe on long videos. */
  windows?: TranscribeWindow[];
  onStatus?: (status: string) => void;
  onProgress?: (percent: number) => void;
  onPartial?: (cues: SubtitleCue[]) => void;
}

export interface TranscribeOutput {
  cues: SubtitleCue[];
  audioSamples?: Float32Array;
  detectedLanguage?: string;
  aborted?: boolean;
}

/** Prioritized languages: Auto -> Tamil (top priority) -> English -> Hindi -> Kannada -> Telugu -> Malayalam -> Global. */
export const AI_LANGUAGES = [
  { id: "auto", label: "Auto", nativeLabel: "Auto", shortLabel: "Auto", whisper: "auto", iso: "" },
  { id: "tamil", label: "Tamil (தமிழ்)", nativeLabel: "தமிழ்", shortLabel: "Tamil", whisper: "tamil", iso: "ta" },
  { id: "english", label: "English", nativeLabel: "English", shortLabel: "English", whisper: "english", iso: "en" },
  { id: "hindi", label: "Hindi (हिन्दी)", nativeLabel: "हिन्दी", shortLabel: "Hindi", whisper: "hindi", iso: "hi" },
  { id: "kannada", label: "Kannada (ಕನ್ನಡ)", nativeLabel: "ಕನ್ನಡ", shortLabel: "Kannada", whisper: "kannada", iso: "kn" },
  { id: "telugu", label: "Telugu (తెలుగు)", nativeLabel: "తెలుగు", shortLabel: "Telugu", whisper: "telugu", iso: "te" },
  { id: "malayalam", label: "Malayalam (മലയാളം)", nativeLabel: "മലയാളം", shortLabel: "Malayalam", whisper: "malayalam", iso: "ml" },
  { id: "marathi", label: "Marathi (मराठी)", nativeLabel: "मराठी", shortLabel: "Marathi", whisper: "marathi", iso: "mr" },
  { id: "bengali", label: "Bengali (বাংলা)", nativeLabel: "বাংলা", shortLabel: "Bengali", whisper: "bengali", iso: "bn" },
  { id: "spanish", label: "Spanish (Español)", nativeLabel: "Español", shortLabel: "Spanish", whisper: "spanish", iso: "es" },
  { id: "french", label: "French (Français)", nativeLabel: "Français", shortLabel: "French", whisper: "french", iso: "fr" },
  { id: "german", label: "German (Deutsch)", nativeLabel: "Deutsch", shortLabel: "German", whisper: "german", iso: "de" },
  { id: "japanese", label: "Japanese (日本語)", nativeLabel: "日本語", shortLabel: "Japanese", whisper: "japanese", iso: "ja" },
  { id: "korean", label: "Korean (한국어)", nativeLabel: "한국어", shortLabel: "Korean", whisper: "korean", iso: "ko" },
  { id: "arabic", label: "Arabic (العربية)", nativeLabel: "العربية", shortLabel: "Arabic", whisper: "arabic", iso: "ar" },
] as const;

export const LANGUAGE_SCRIPT_PROMPTS: Record<string, string> = {
  tamil: "வணக்கம், இது தமிழ் பேச்சு. தமிழ் எழுத்துகளில் மட்டும் தெளிவாக எழுதவும்.",
  hindi: "नमस्ते, यह हिंदी बातचीत है। कृपया केवल हिंदी में लिखें।",
  kannada: "ನಮಸ್ಕಾರ, ಇದು ಕನ್ನಡ ಮಾತು. ಕನ್ನಡದಲ್ಲಿ ಮಾತ್ರ ಬರೆಯಿರಿ.",
  telugu: "నమస్కారం, ఇది తెలుగు సంభాషణ. తెలుగులో మాత్రమే రాయండి.",
  malayalam: "നമസ്കാരം, ഇത് മലയാളം സംഭാഷണമാണ്. മലയാളത്തിൽ മാത്രം എഴുതുക.",
  marathi: "नमस्कार, ही मराठी बातचीत आहे.",
  bengali: "নমস্কার, এটি বাংলা কথোপকথন।",
  english: "Hello, this is clear English speech.",
};

const WHISPER_HALLUCINATIONS = [
  "thanks for watching",
  "thank you for watching",
  "subscribe",
  "amara.org",
  "subtitles by",
  "mbc",
  "captioned by",
];

/**
 * Enforces strict single-language script purity when a specific language is selected.
 * Prevents Whisper from drifting into Malayalam/Hindi/Arabic hallucinations during Tamil speech.
 */
export function filterChunkByLanguage(raw: string, language: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text || !language || language === "auto") return text;

  const lower = text.toLowerCase();
  if (WHISPER_HALLUCINATIONS.some((h) => lower === h || lower.includes(h))) {
    return "";
  }

  const scriptRanges: Record<string, RegExp> = {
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

  const rx = scriptRanges[language];
  if (rx) {
    const stripped = text
      .split(/\s+/)
      .filter((tok) => rx.test(tok) || /^[a-zA-Z0-9.,!?'"():;-]+$/.test(tok))
      .join(" ")
      .trim();
    return stripped;
  }

  if (language === "english") {
    const cleaned = text.replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
    return /[a-zA-Z0-9]/.test(cleaned) ? cleaned : "";
  }

  return text;
}

export function getLanguageLabel(id?: string): string {
  if (!id || id === "auto") return "Auto";
  const found = AI_LANGUAGES.find((l) => l.id === id.toLowerCase() || l.iso === id.toLowerCase());
  return found ? found.label : id;
}

export function pickDefaultWhisperModel(language: string): WhisperModelId {
  if (language === "english") return "Xenova/whisper-tiny.en";
  // Dedicated Tamil fine-tuned Whisper (vasista22/whisper-tamil-medium ONNX, cached once in browser)
  if (language === "tamil") return "santhosh63/whisper-tamil-medium-web";
  return "Xenova/whisper-small";
}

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
 * Scans 16kHz mono PCM samples for the top voice-active windows across a long video.
 * Useful when generating Best Shorts from a 20–60 minute video locally so we don't waste minutes on silence/music.
 */
export function detectSpeechWindows(
  samples: Float32Array,
  durationSec: number,
  windowCount: number,
  targetLenSec: number,
): TranscribeWindow[] {
  if (!samples.length || durationSec <= targetLenSec * 1.5) {
    return [{ startSec: 0, endSec: durationSec }];
  }

  const sampleRate = 16000;
  const winSec = Math.max(20, Math.min(75, Math.round(targetLenSec * 1.25)));
  const stepSec = Math.max(10, Math.floor(winSec * 0.6));
  const candidates: Array<{ startSec: number; endSec: number; score: number }> = [];

  for (let s = 0; s < durationSec - 8; s += stepSec) {
    const e = Math.min(durationSec, s + winSec);
    const i0 = Math.floor(s * sampleRate);
    const i1 = Math.min(samples.length, Math.floor(e * sampleRate));
    if (i1 - i0 < sampleRate * 4) continue;

    // Compute speech-band variance (changes in 0.5s sub-frames indicate spoken dialogue rather than flat drone/music)
    const subLen = Math.floor(sampleRate * 0.5);
    const subRms: number[] = [];
    for (let k = i0; k + subLen <= i1; k += subLen) {
      let sum = 0;
      for (let j = k; j < k + subLen; j += 8) {
        const v = samples[j];
        sum += v * v;
      }
      subRms.push(Math.sqrt(sum / (subLen / 8)));
    }
    if (!subRms.length) continue;

    const mean = subRms.reduce((a, b) => a + b, 0) / subRms.length;
    const activeFrames = subRms.filter((r) => r > 0.008).length / subRms.length;
    let deltaSum = 0;
    for (let idx = 1; idx < subRms.length; idx++) {
      deltaSum += Math.abs(subRms[idx] - subRms[idx - 1]);
    }
    const cadence = deltaSum / Math.max(1, subRms.length - 1);
    const score = activeFrames * 0.45 + Math.min(1, mean * 6) * 0.3 + Math.min(1, cadence * 12) * 0.25;
    candidates.push({ startSec: s, endSec: e, score });
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked: TranscribeWindow[] = [];
  for (const c of candidates) {
    const overlaps = picked.some((p) => Math.min(p.endSec, c.endSec) - Math.max(p.startSec, c.startSec) > 6);
    if (!overlaps) picked.push({ startSec: c.startSec, endSec: c.endSec });
    if (picked.length >= windowCount) break;
  }

  return picked.sort((a, b) => a.startSec - b.startSec);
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
  // AudioContext decodes track 0 natively in ~1s (vs 15-40s copying & decoding in FFmpeg WASM)
  const canTryWebAudio = audioTrack <= 0 && file.size <= 350 * 1024 * 1024 && ext !== "mkv" && ext !== "avi";

  if (canTryWebAudio && typeof AudioContext !== "undefined") {
    try {
      onStatus?.("Decoding audio stream…");
      const raw = await file.arrayBuffer();
      const ctx = new AudioContext({ sampleRate: 16000 });
      try {
        const decoded = await ctx.decodeAudioData(raw);
        const clipStart = startSec !== undefined ? Math.max(0, Math.min(decoded.duration, startSec)) : 0;
        const clipEnd =
          endSec !== undefined ? Math.min(decoded.duration, Math.max(clipStart + 0.1, endSec)) : decoded.duration;
        const clipDur = Math.max(0.1, clipEnd - clipStart);

        if (decoded.sampleRate === 16000 && decoded.numberOfChannels === 1) {
          const rawChan = decoded.getChannelData(0);
          if (clipStart > 0.05 || clipEnd < decoded.duration - 0.05) {
            const a = Math.max(0, Math.floor(clipStart * 16000));
            const b = Math.min(rawChan.length, Math.ceil(clipEnd * 16000));
            return new Float32Array(rawChan.subarray(a, b));
          }
          return new Float32Array(rawChan);
        }

        // Resample ONLY [clipStart, clipEnd] with vocal-clarity EQ (cuts heavy bass/hiss, lifts speech formants)
        const len = Math.ceil(clipDur * 16000);
        const offline = new OfflineAudioContext(1, len, 16000);
        const src = offline.createBufferSource();
        src.buffer = decoded;

        const hp = offline.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 85;
        hp.Q.value = 0.7;

        const presence = offline.createBiquadFilter();
        presence.type = "peaking";
        presence.frequency.value = 2200;
        presence.Q.value = 0.7;
        presence.gain.value = 3.0;

        const lp = offline.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 7800;
        lp.Q.value = 0.7;

        src.connect(hp);
        hp.connect(presence);
        presence.connect(lp);
        lp.connect(offline.destination);

        src.start(0, clipStart, clipDur);
        const rendered = await offline.startRendering();
        return new Float32Array(rendered.getChannelData(0));
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch {
      // Fall through to FFmpeg WASM extraction
    }
  }

  onStatus?.("Extracting selected audio track…");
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
    args.push(
      "-i",
      inName,
      "-map",
      `0:a:${trk}`,
      "-vn",
      "-af",
      "highpass=f=85,equalizer=f=2200:width_type=o:width=1.4:g=3,lowpass=f=7800",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "pcm_s16le",
      "-f",
      "wav",
      outName,
    );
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
  chunks: Array<{ text: string; timestamp: [number, number | null]; words?: SubtitleWord[] }> | undefined,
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
    const words: SubtitleWord[] =
      Array.isArray(chunks[i].words) && chunks[i].words!.length
        ? chunks[i].words!
        : syncWordsTiming(raw, t0, t1);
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
  windows?: TranscribeWindow[],
  onStatus?: (s: string) => void,
  onProgress?: (p: number) => void,
  onPartial?: (cues: SubtitleCue[]) => void,
): Promise<{ chunks: Array<{ text: string; timestamp: [number, number]; words?: SubtitleWord[] }>; aborted: boolean; detectedLanguage?: string }> {
  return new Promise((resolve, reject) => {
    if (!sharedWorker) {
      sharedWorker = new Worker(new URL("./ai-worker.ts", import.meta.url), { type: "module" });
    }
    const w = sharedWorker;
    let settled = false;
    let inferStartedAt = 0;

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
        onStatus?.(
          d.cached
            ? `Loading cached speech model (${d.progress}%)…`
            : `Downloading speech model (${d.progress}% · one-time)…`,
        );
      } else if (d?.type === "partial") {
        if (!inferStartedAt) inferStartedAt = Date.now();
        onProgress?.(d.progress);
        const langHint = d.detectedLanguage ? ` · ${getLanguageLabel(d.detectedLanguage)}` : "";
        let etaHint = "";
        if (d.progress >= 8 && d.progress < 100 && inferStartedAt > 0) {
          const elapsed = (Date.now() - inferStartedAt) / 1000;
          const remain = Math.max(2, Math.round((elapsed / d.progress) * (100 - d.progress)));
          etaHint = remain >= 60 ? ` · ~${Math.ceil(remain / 60)}m left` : ` · ~${remain}s left`;
        }
        onStatus?.(`Understanding voice ${fmtClock(d.processedSec)} / ${fmtClock(d.totalSec)}${langHint}${etaHint}…`);
        if (Array.isArray(d.chunks) && d.chunks.length && onPartial) {
          onPartial(chunksToCues(d.chunks, "", audio.length / 16000, maxWords, baseOffsetSec));
        }
      } else if (d?.type === "done") {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ chunks: d.chunks ?? [], aborted: !!d.aborted, detectedLanguage: d.detectedLanguage });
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
    w.postMessage({ type: "transcribe", audio: copy, modelId, language, task, baseOffsetSec, windows }, [copy.buffer]);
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
): Promise<{ cues: SubtitleCue[]; detectedLanguage?: string }> {
  onStatus?.(`Uploading compressed audio to ${provider === "groq" ? "Groq" : "OpenAI"} Whisper…`);
  const wavBlob = encodeWavBlob(audio, 16000);
  const endpoint =
    provider === "groq"
      ? "https://api.groq.com/openai/v1/audio/transcriptions"
      : "https://api.openai.com/v1/audio/transcriptions";

  const form = new FormData();
  form.append("file", new File([wavBlob], "audio.wav", { type: "audio/wav" }));
  const isIndic = ["tamil", "hindi", "kannada", "telugu", "malayalam", "marathi", "bengali"].includes(language);
  form.append("model", provider === "groq" ? (isIndic ? "whisper-large-v3" : "whisper-large-v3-turbo") : "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");

  const langIso = AI_LANGUAGES.find((l) => l.id === language)?.iso;
  if (langIso) form.append("language", langIso);
  const prompt = LANGUAGE_SCRIPT_PROMPTS[language];
  if (prompt) form.append("prompt", prompt);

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
  const detectedLanguage = typeof data.language === "string" ? data.language.toLowerCase() : undefined;

  if (Array.isArray(data.words) && data.words.length) {
    const chunks = data.words
      .map((w: any) => ({
        text: filterChunkByLanguage(String(w.word ?? ""), language),
        timestamp: [baseOffsetSec + Number(w.start ?? 0), baseOffsetSec + Number(w.end ?? 0)] as [number, number],
      }))
      .filter((c: { text: string }) => c.text);
    return { cues: chunksToCues(chunks, data.text ?? "", durationSec, maxWords, baseOffsetSec), detectedLanguage };
  }
  if (Array.isArray(data.segments) && data.segments.length) {
    const cues: SubtitleCue[] = data.segments
      .map((s: any) => {
        const text = filterChunkByLanguage(String(s.text ?? ""), language);
        const start = baseOffsetSec + Number(s.start ?? 0);
        const end = Math.max(start + 0.15, baseOffsetSec + Number(s.end ?? start + 1));
        return { id: newCueId(), start, end, text, words: syncWordsTiming(text, start, end) };
      })
      .filter((c: SubtitleCue) => c.text);
    return { cues: rechunkCues(cues, maxWords), detectedLanguage };
  }
  return { cues: chunksToCues(undefined, String(data.text ?? ""), durationSec, maxWords, baseOffsetSec), detectedLanguage };
}

/** Main entry point: extracts audio and runs either streaming Local AI Whisper or Groq/OpenAI Whisper. */
export async function autoTranscribeVideo(opts: TranscribeOptions): Promise<TranscribeOutput> {
  const maxWords = opts.maxWordsPerLine ?? 3;
  const baseOffset = opts.startSec ?? 0;
  const audio =
    opts.audioSamples ??
    (await extractMonoAudio16k(opts.file, opts.audioTrack, opts.onStatus, opts.startSec, opts.endSec));
  if (!audio.length) throw new Error("No audio stream found in this video.");

  const durationSec = audio.length / 16000;
  if ((opts.provider === "groq" || opts.provider === "openai") && opts.apiKey?.trim()) {
    const cloud = await transcribeCloudApi(audio, opts.provider, opts.apiKey, opts.language, maxWords, baseOffset, opts.onStatus);
    return { cues: cloud.cues, audioSamples: audio, detectedLanguage: cloud.detectedLanguage };
  }

  const modelId: WhisperModelId = opts.modelId ?? pickDefaultWhisperModel(opts.language);

  const res = await runWorkerTranscribe(
    audio,
    modelId,
    opts.language,
    opts.task ?? "transcribe",
    baseOffset,
    maxWords,
    opts.windows,
    opts.onStatus,
    opts.onProgress,
    opts.onPartial,
  );
  const cues = chunksToCues(res.chunks, "", durationSec, maxWords, baseOffset);
  return { cues, audioSamples: audio, detectedLanguage: res.detectedLanguage, aborted: res.aborted };
}
