import { getFFmpegInstance } from "@/lib/ffmpeg-processor";
import { cleanCaptionText, hasTamil, indicToTamil, toTanglish } from "@/lib/indic-text";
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
  provider?: "local" | "gemini" | "groq" | "openai";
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
  { id: "tanglish", label: "Tanglish (Tamil in English letters)", nativeLabel: "Tanglish", shortLabel: "Tanglish", whisper: "tamil", iso: "ta" },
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

/** Lines Whisper invents over music or silence. Dropped only when the line is just that phrase, so a real
 *  "channel-a subscribe pannunga" stays. */
const WHISPER_HALLUCINATIONS = ["thanks for watching", "thank you for watching", "subscribe", "amara.org", "subtitles by", "mbc", "captioned by"];
/** Tamil news lines the model makes up during music: dropped wherever they appear. */
const TAMIL_NEWS_HALLUCINATIONS = ["நரேந்திரமோடி", "இதுதொடர்பாக பிரதமர்", "வாழ்த்துச் செய்தியில்", "குடியுரிமை திருத்த"];

export function isHallucinatedLine(text: string): boolean {
  const lower = text.toLowerCase();
  if (TAMIL_NEWS_HALLUCINATIONS.some((h) => lower.includes(h))) return true;
  const bare = lower.replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
  return WHISPER_HALLUCINATIONS.some((h) => bare.includes(h) && bare.length <= h.length + 6);
}

/** "tanglish" is Tamil speech: it is heard as Tamil, then written in English letters. */
export const spokenLanguageOf = (language: string) => (language === "tanglish" ? "tamil" : language);

/**
 * Enforces strict single-language script purity when a specific language is selected.
 * Tamil speech written in Malayalam / Telugu / Hindi letters is moved back to Tamil letters, not dropped.
 */
export function filterChunkByLanguage(raw: string, languageIn: string): string {
  const language = spokenLanguageOf(languageIn);
  let text = cleanCaptionText(raw);
  if (!text || !language || language === "auto") return text;
  if (isHallucinatedLine(text)) return "";
  if (language === "tamil") text = indicToTamil(text);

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

export function pickDefaultWhisperModel(languageIn: string): WhisperModelId {
  const language = spokenLanguageOf(languageIn);
  if (language === "english") return "Xenova/whisper-tiny.en";
  // Whisper Large-v3 Turbo: 4-layer fast decoder + full Large-v3 Tamil song/speech accuracy without news-dataset hallucinations
  if (language === "tamil") return "onnx-community/whisper-large-v3-turbo";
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

/** Builds a center-focused mono AudioBuffer from stereo L/R channels, attenuating wide stereo instruments. */
function buildCenterVocalBuffer(
  ctx: AudioContext,
  spanLen: number,
  sr: number,
  chL: Float32Array,
  chR: Float32Array,
  i0: number,
  hop: number,
): AudioBuffer {
  const buf = ctx.createBuffer(1, spanLen, sr);
  const out = buf.getChannelData(0);
  let prevGain = 1.0;
  for (let off = 0; off < spanLen; off += hop) {
    const end = Math.min(spanLen, off + hop);
    let m2 = 0;
    let s2 = 0;
    let cnt = 0;
    for (let j = off; j < end; j++) {
      const m = (chL[i0 + j] + chR[i0 + j]) * 0.5;
      const s = (chL[i0 + j] - chR[i0 + j]) * 0.5;
      m2 += m * m;
      s2 += s * s;
      cnt++;
    }
    const midRms = Math.sqrt(m2 / Math.max(1, cnt));
    const sideRms = Math.sqrt(s2 / Math.max(1, cnt));
    const rawGain = midRms + sideRms > 1e-5 ? midRms / (midRms + 0.75 * sideRms) : 1.0;
    const targetGain = Math.max(0.38, Math.min(1.0, rawGain));
    for (let j = off; j < end; j++) {
      const t = (j - off) / Math.max(1, end - off);
      const g = prevGain + (targetGain - prevGain) * t;
      out[j] = ((chL[i0 + j] + chR[i0 + j]) * 0.5) * g;
    }
    prevGain = targetGain;
  }
  return buf;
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
  skipCenterFilter = false,
  onProgress?: (percent: number) => void,
): Promise<Float32Array> {
  const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
  // AudioContext decodes track 0 natively in ~1s (vs 15-40s copying & decoding in FFmpeg WASM)
  const canTryWebAudio = audioTrack <= 0 && file.size <= 350 * 1024 * 1024 && ext !== "mkv" && ext !== "avi";

  if (canTryWebAudio && typeof AudioContext !== "undefined") {
    try {
      onStatus?.("Decoding audio stream…");
      onProgress?.(18);
      const raw = await file.arrayBuffer();
      onProgress?.(46);
      const ctx = new AudioContext({ sampleRate: 16000 });
      try {
        const decoded = await ctx.decodeAudioData(raw);
        onProgress?.(72);
        const clipStart = startSec !== undefined ? Math.max(0, Math.min(decoded.duration, startSec)) : 0;
        const clipEnd =
          endSec !== undefined ? Math.min(decoded.duration, Math.max(clipStart + 0.1, endSec)) : decoded.duration;
        const clipDur = Math.max(0.1, clipEnd - clipStart);

        if (decoded.sampleRate === 16000 && decoded.numberOfChannels === 1) {
          const rawChan = decoded.getChannelData(0);
          if (clipStart > 0.05 || clipEnd < decoded.duration - 0.05) {
            const a = Math.max(0, Math.floor(clipStart * 16000));
            const b = Math.min(rawChan.length, Math.ceil(clipEnd * 16000));
            onProgress?.(100);
            return new Float32Array(rawChan.subarray(a, b));
          }
          onProgress?.(100);
          return new Float32Array(rawChan);
        }

        // Attenuate stereo-panned background music/reverb for local Whisper while keeping natural audio for cloud AI
        let resampleSourceBuffer: AudioBuffer = decoded;
        if (!skipCenterFilter && decoded.numberOfChannels >= 2) {
          try {
            const sr = decoded.sampleRate;
            const i0 = Math.max(0, Math.floor(clipStart * sr));
            const i1 = Math.min(decoded.length, Math.ceil(clipEnd * sr));
            const spanLen = Math.max(1, i1 - i0);
            const chL = decoded.getChannelData(0);
            const chR = decoded.getChannelData(1);

            const hop = Math.max(128, Math.floor(sr * 0.02));
            let sumMid = 0;
            let sumSide = 0;
            let frames = 0;
            for (let p = i0; p + hop <= i1; p += hop) {
              let m2 = 0;
              let s2 = 0;
              for (let j = p; j < p + hop; j += 4) {
                const m = (chL[j] + chR[j]) * 0.5;
                const s = (chL[j] - chR[j]) * 0.5;
                m2 += m * m;
                s2 += s * s;
              }
              sumMid += Math.sqrt(m2 / (hop / 4));
              sumSide += Math.sqrt(s2 / (hop / 4));
              frames++;
            }

            // Only engage stereo-center isolation when wide stereo instruments exist (leave mono dialogue untouched)
            if (frames > 0 && sumSide > sumMid * 0.22) {
              resampleSourceBuffer = buildCenterVocalBuffer(ctx, spanLen, sr, chL, chR, i0, hop);
            }
          } catch {}
        }

        // Resample ONLY [clipStart, clipEnd] with vocal-clarity EQ (cuts heavy bass/hiss, lifts speech formants)
        const len = Math.ceil(clipDur * 16000);
        const offline = new OfflineAudioContext(1, len, 16000);
        const src = offline.createBufferSource();
        src.buffer = resampleSourceBuffer;
        const offsetArg = resampleSourceBuffer === decoded ? clipStart : 0;

        const hp = offline.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = skipCenterFilter ? 40 : 85;
        hp.Q.value = 0.7;

        const presence = offline.createBiquadFilter();
        presence.type = "peaking";
        presence.frequency.value = 2200;
        presence.Q.value = 0.7;
        presence.gain.value = skipCenterFilter ? 0.5 : 3.0;

        const lp = offline.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 7800;
        lp.Q.value = 0.7;

        src.connect(hp);
        hp.connect(presence);
        presence.connect(lp);
        lp.connect(offline.destination);

        src.start(0, offsetArg, clipDur);
        const rendered = await offline.startRendering();
        onProgress?.(100);
        return new Float32Array(rendered.getChannelData(0));
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch {
      // Fall through to FFmpeg WASM extraction
    }
  }

  onStatus?.("Extracting selected audio track…");
  onProgress?.(35);
  const ffmpeg = await getFFmpegInstance();
  onProgress?.(60);
  const stamp = Date.now();
  const inName = `ai_in_${stamp}.${ext}`;
  const outName = `ai_out_${stamp}.wav`;
  await ffmpeg.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
  onProgress?.(78);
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
    onProgress?.(100);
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
        const mapped = typeof d.overallProgress === "number" ? d.overallProgress : Math.round((d.progress ?? 0) * 0.25);
        onProgress?.(mapped);
        onStatus?.(
          d.cached
            ? `Loading cached speech model (${d.progress}%)…`
            : `Downloading speech model (${d.progress}% · one-time)…`,
        );
      } else if (d?.type === "partial") {
        if (!inferStartedAt) inferStartedAt = Date.now();
        onProgress?.(d.progress);
        const langHint = d.detectedLanguage ? ` · ${getLanguageLabel(d.detectedLanguage)}` : "";
        const etaPct = typeof d.phraseProgress === "number" ? d.phraseProgress : d.progress;
        let etaHint = "";
        if (etaPct >= 8 && etaPct < 100 && inferStartedAt > 0) {
          const elapsed = (Date.now() - inferStartedAt) / 1000;
          const remain = Math.max(2, Math.round((elapsed / etaPct) * (100 - etaPct)));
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

function blobToBase64(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((ab) => {
    const bytes = new Uint8Array(ab);
    const chunk = 0x8000;
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += chunk) {
      parts.push(String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk))));
    }
    return btoa(parts.join(""));
  });
}

async function transcribeGeminiAudio(
  audio: Float32Array,
  apiKey: string,
  language: string,
  task: "transcribe" | "translate",
  maxWords: number,
  baseOffsetSec: number,
  onStatus?: (s: string) => void,
  onProgress?: (p: number) => void,
): Promise<{ cues: SubtitleCue[]; detectedLanguage?: string }> {
  const sampleRate = 16000;
  // 55s slices give Gemini razor-accurate word/line timestamps (~1.7MB WAV each) and fast parallel execution
  const chunkSamples = 55 * sampleRate;
  const slices: Array<{ startSample: number; endSample: number }> = [];
  for (let s = 0; s < audio.length; s += chunkSamples) {
    if (audio.length - s < sampleRate * 1.5 && slices.length > 0) {
      slices[slices.length - 1].endSample = audio.length;
      break;
    }
    slices.push({ startSample: s, endSample: Math.min(audio.length, s + chunkSamples) });
  }

  const targetLabel =
    language && language !== "auto"
      ? AI_LANGUAGES.find((l) => l.id === language)?.label || language
      : "the primary spoken/sung language";
  const actionNote =
    task === "translate"
      ? "Translate all spoken dialogue and sung song lyrics accurately into concise natural English."
      : language === "tanglish"
        ? "The speech is Tamil. Transcribe ALL spoken words and sung lyrics in TANGLISH: Tamil words written in plain English letters the way people type them on WhatsApp (e.g. \"naan unna paakka varen\", \"enna panra\", \"romba nalla irukku\"). Never use Tamil script. Keep English words as normal English spelling."
        : `Transcribe ALL spoken words and sung song lyrics accurately in ${targetLabel}. For Tamil (speech or film songs), write crisp natural Tamil Unicode script (தமிழ்) matching exact sung/spoken syllables cleanly — preserve English loanwords naturally if clearly sung/spoken.`;

  const key = apiKey.trim();
  const perSliceCues: SubtitleCue[][] = Array(slices.length).fill([]);
  const perSliceLang: (string | undefined)[] = Array(slices.length).fill(undefined);
  let completed = 0;

  onProgress?.(8);
  onStatus?.(`Gemini AI listening to song & speech (${slices.length} clip${slices.length === 1 ? "" : "s"})…`);

  const runSlice = async (i: number) => {
    const { startSample, endSample } = slices[i];
    const slice = audio.subarray(startSample, endSample);
    const chunkStartSec = startSample / sampleRate;
    const chunkDur = slice.length / sampleRate;

    const wavBlob = encodeWavBlob(slice, sampleRate);
    const b64 = await blobToBase64(wavBlob);

    const prompt = [
      `Listen carefully to this ${chunkDur.toFixed(1)}s audio clip (it may be a film song with melody/music, fast Tamil speech, or dialogue).`,
      actionNote,
      `Provide exact timestamped phrases (startSec, endSec as decimal seconds from 0.0 to ${chunkDur.toFixed(1)}) synced tightly to the voice/vocals.`,
      "Break singing lines cleanly at musical bars/breaths into readable 1.5s–4.5s phrases.",
      "Do NOT hallucinate words during purely instrumental sections — leave instrument-only gaps empty.",
    ].join(" ");

    const makeBody = (withThinkingBudget: boolean) => {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.05,
        maxOutputTokens: 4096,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            detectedLanguage: { type: "STRING" },
            segments: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  startSec: { type: "NUMBER" },
                  endSec: { type: "NUMBER" },
                  text: { type: "STRING" },
                },
                required: ["startSec", "endSec", "text"],
              },
            },
          },
          required: ["segments"],
        },
      };
      if (withThinkingBudget) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
      return JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType: "audio/wav", data: b64 } },
            ],
          },
        ],
        generationConfig,
      });
    };

    const callModel = async (modelName: string, bodyStr: string) =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyStr,
      });

    let res = await callModel("gemini-2.5-flash", makeBody(true));
    if (res.status === 400) {
      res = await callModel("gemini-2.5-flash", makeBody(false));
    }
    if (res.status === 404 || res.status === 429) {
      res = await callModel("gemini-2.0-flash", makeBody(false));
    }
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      let friendly = errBody.slice(0, 180) || res.statusText;
      try {
        const parsedErr = JSON.parse(errBody);
        if (parsedErr?.error?.message) friendly = parsedErr.error.message;
      } catch {}
      throw new Error(`Gemini API error (${res.status}): ${friendly}`);
    }

    const payload = await res.json();
    const rawJson = payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    let parsed: { detectedLanguage?: string; segments?: Array<{ startSec?: number; endSec?: number; text?: string }> } = {};
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      const cleanedJson = String(rawJson).replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
      try {
        parsed = JSON.parse(cleanedJson);
      } catch {}
    }

    if (typeof parsed.detectedLanguage === "string" && parsed.detectedLanguage.trim()) {
      perSliceLang[i] = parsed.detectedLanguage.trim().toLowerCase();
    }

    const segs = Array.isArray(parsed.segments) ? parsed.segments : [];
    const localCues: SubtitleCue[] = [];
    for (const s of segs) {
      const cleaned = filterChunkByLanguage(String(s.text ?? ""), language)
        .normalize("NFC")
        .replace(/\s+([\u0BBE-\u0BCD\u0BD7])/g, "$1")
        .trim();
      if (!cleaned) continue;
      const t0Local = Math.max(0, Math.min(chunkDur - 0.15, Number(s.startSec ?? 0) || 0));
      const t1Local = Math.min(chunkDur, Math.max(t0Local + 0.25, Number(s.endSec ?? t0Local + 1.5) || t0Local + 1.5));
      const start = baseOffsetSec + chunkStartSec + t0Local;
      const end = baseOffsetSec + chunkStartSec + t1Local;
      localCues.push({
        id: newCueId(),
        start,
        end,
        text: cleaned,
        words: syncWordsTiming(cleaned, start, end),
      });
    }
    perSliceCues[i] = localCues;

    completed++;
    const pct = 12 + Math.round((completed / Math.max(1, slices.length)) * 88);
    onProgress?.(pct);
    onStatus?.(`Gemini AI transcribed ${completed} / ${slices.length} segment${slices.length === 1 ? "" : "s"}…`);
  };

  // Run up to 3 chunks concurrently so a 5-min Tamil song completes in ~4-7 seconds
  const concurrency = 3;
  for (let idx = 0; idx < slices.length; idx += concurrency) {
    await Promise.all(slices.slice(idx, idx + concurrency).map((_, j) => runSlice(idx + j)));
  }

  const allCues = perSliceCues.flat().sort((a, b) => a.start - b.start);
  const detectedLanguage = perSliceLang.find(Boolean);
  return { cues: rechunkCues(allCues, maxWords), detectedLanguage };
}

async function transcribeCloudApi(
  audio: Float32Array,
  provider: "groq" | "openai",
  apiKey: string,
  language: string,
  maxWords: number,
  baseOffsetSec: number,
  onStatus?: (s: string) => void,
  onProgress?: (p: number) => void,
): Promise<{ cues: SubtitleCue[]; detectedLanguage?: string }> {
  onStatus?.(`Uploading compressed audio to ${provider === "groq" ? "Groq" : "OpenAI"} Whisper…`);
  onProgress?.(20);
  const wavBlob = encodeWavBlob(audio, 16000);
  onProgress?.(45);
  const endpoint =
    provider === "groq"
      ? "https://api.groq.com/openai/v1/audio/transcriptions"
      : "https://api.openai.com/v1/audio/transcriptions";

  const form = new FormData();
  form.append("file", new File([wavBlob], "audio.wav", { type: "audio/wav" }));
  language = spokenLanguageOf(language);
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

  onProgress?.(85);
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

/**
 * Final pass over every cue: broken bytes and stray marks out, Tamil-from-other-letters fixed, and for
 * Tanglish every Tamil word written in English letters. Cues left empty are dropped.
 */
export function finishCaptionCues(cues: SubtitleCue[], language: string): SubtitleCue[] {
  const tanglish = language === "tanglish";
  const tamil = spokenLanguageOf(language) === "tamil";
  const fix = (s: string) => {
    let t = cleanCaptionText(s);
    if (tamil) t = indicToTamil(t);
    if (tanglish && hasTamil(t)) t = toTanglish(t);
    return t;
  };
  const out: SubtitleCue[] = [];
  for (const cue of cues) {
    const words = (cue.words ?? []).map((w) => ({ ...w, word: fix(w.word) })).filter((w) => w.word);
    const text = words.length ? words.map((w) => w.word).join(" ") : fix(cue.text);
    if (!text) continue;
    out.push({ ...cue, text, words: words.length ? words : syncWordsTiming(text, cue.start, cue.end) });
  }
  return out;
}

/** Main entry point: extracts audio and runs either streaming Local AI Whisper or Groq/OpenAI Whisper. */
export async function autoTranscribeVideo(opts: TranscribeOptions): Promise<TranscribeOutput> {
  const res = await autoTranscribeRaw({
    ...opts,
    onPartial: opts.onPartial ? (cues) => opts.onPartial!(finishCaptionCues(cues, opts.language)) : undefined,
  });
  return { ...res, cues: finishCaptionCues(res.cues, opts.language) };
}

async function autoTranscribeRaw(opts: TranscribeOptions): Promise<TranscribeOutput> {
  const maxWords = opts.maxWordsPerLine ?? 3;
  const baseOffset = opts.startSec ?? 0;
  let highWaterPct = 0;
  const reportMonotonic = (raw: number) => {
    if (!opts.onProgress) return;
    const clamped = Math.max(highWaterPct, Math.min(100, Math.round(raw)));
    highWaterPct = clamped;
    opts.onProgress(clamped);
  };

  const audio =
    opts.audioSamples ??
    (await extractMonoAudio16k(
      opts.file,
      opts.audioTrack,
      opts.onStatus,
      opts.startSec,
      opts.endSec,
      opts.provider === "gemini",
      (p) => reportMonotonic(Math.round(p * 0.12)),
    ));
  if (!audio.length) throw new Error("No audio stream found in this video.");

  const durationSec = audio.length / 16000;
  if (opts.provider === "gemini" && opts.apiKey?.trim()) {
    const gem = await transcribeGeminiAudio(
      audio,
      opts.apiKey,
      opts.language,
      opts.task ?? "transcribe",
      maxWords,
      baseOffset,
      opts.onStatus,
      reportMonotonic,
    );
    reportMonotonic(100);
    return { cues: gem.cues, audioSamples: audio, detectedLanguage: gem.detectedLanguage };
  }
  if ((opts.provider === "groq" || opts.provider === "openai") && opts.apiKey?.trim()) {
    const cloud = await transcribeCloudApi(
      audio,
      opts.provider,
      opts.apiKey,
      opts.language,
      maxWords,
      baseOffset,
      opts.onStatus,
      reportMonotonic,
    );
    reportMonotonic(100);
    return { cues: cloud.cues, audioSamples: audio, detectedLanguage: cloud.detectedLanguage };
  }

  const modelId: WhisperModelId = opts.modelId ?? pickDefaultWhisperModel(opts.language);

  const res = await runWorkerTranscribe(
    audio,
    modelId,
    spokenLanguageOf(opts.language),
    opts.task ?? "transcribe",
    baseOffset,
    maxWords,
    opts.windows,
    opts.onStatus,
    reportMonotonic,
    opts.onPartial,
  );
  const cues = chunksToCues(res.chunks, "", durationSec, maxWords, baseOffset);
  reportMonotonic(100);
  return { cues, audioSamples: audio, detectedLanguage: res.detectedLanguage, aborted: res.aborted };
}
