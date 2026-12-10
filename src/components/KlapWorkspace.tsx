"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { saveAs } from "file-saver";
import JSZip from "jszip";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  Download,
  ExternalLink,
  Film,
  FolderArchive,
  Languages,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  ScanFace,
  Scissors,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { CreateShortsModal } from "@/components/CreateShortsModal";
import { appAlert, appConfirm } from "@/components/CustomDialog";
import { KlapHomePopup } from "@/components/KlapHomePopup";
import { ShortPreviewPlayer } from "@/components/ShortPreviewPlayer";
import { VideoEditor, VideoEditorSeed } from "@/components/VideoEditor";
import { detectAutoReframePan, detectSpeakerTrack, findViralClips, viralClipsToSegs } from "@/lib/ai-clips";
import {
  autoTranscribeVideo,
  cancelTranscribe,
  detectSpeechWindows,
  extractMonoAudio16k,
  getLanguageLabel,
} from "@/lib/ai-transcribe";
import { AudioTrackInfo, parseMediaMetadata } from "@/lib/audio-detector";
import { EditState, Fit, Look, Seg, defaultEdit, exportEdit, sortedSegs } from "@/lib/editor";
import { EmbedClip, UTUBEFLOW_TAB, UTUBEFLOW_URL, isAllowedParent, isEmbedRequested } from "@/lib/embed";
import { extractAudioPreview } from "@/lib/ffmpeg-processor";
import { formatBytes, formatTime } from "@/lib/formatters";
import {
  KlapGenerationConfig,
  SavedVideoProject,
  deleteProject,
  getProject,
  listProjects,
  saveProject,
} from "@/lib/project-store";
import {
  CAPTION_FONTS,
  CAPTION_PRESETS,
  CaptionFontId,
  CaptionStyle,
  SubtitleCue,
  exportSrt,
  newCueId,
  rechunkCues,
  syncWordsTiming,
} from "@/lib/subtitles";
import { KLAP_AFFILIATE_URL } from "@/lib/site";

const SHOW_LOCAL_SAMPLE = process.env.NODE_ENV !== "production";
const LOCAL_SAMPLE = "[Toonworld4all] Jackie Chan Adventures S01E01 Remastered 720p HEVC 10bit WEB-DL Multi Audio.mkv";

function niceName(name: string): string {
  return (
    name
      .replace(/\.[^/.]+$/, "")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/[_.]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Video"
  );
}

function safeSlug(name: string): string {
  return (
    name
      .replace(/\.[^/.]+$/, "")
      .replace(/[^\w-]+/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 50) || "video"
  );
}

async function probeVideoMeta(
  file: File,
): Promise<{ duration: number; width: number; height: number; thumbnailUrl: string }> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    v.src = url;

    await new Promise<void>((resolve, reject) => {
      const to = setTimeout(() => resolve(), 6000);
      v.onloadeddata = () => {
        clearTimeout(to);
        resolve();
      };
      v.onerror = () => {
        clearTimeout(to);
        reject(new Error("Could not read video metadata"));
      };
    });

    if (!Number.isFinite(v.duration) && v.readyState >= 1) {
      v.currentTime = 1e101;
      await new Promise<void>((r) => setTimeout(r, 800));
    }

    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const width = v.videoWidth || 1920;
    const height = v.videoHeight || 1080;

    // Seek past any opening black frame for a clean thumbnail
    let thumbnailUrl = "";
    if (duration > 0 && v.readyState >= 2) {
      const seekTime = Math.min(duration * 0.12, Math.max(0.5, Math.min(4, duration * 0.05)));
      await new Promise<void>((resolve) => {
        const done = () => {
          v.removeEventListener("seeked", done);
          resolve();
        };
        v.addEventListener("seeked", done);
        v.currentTime = seekTime;
        setTimeout(done, 2500);
      });
      try {
        const c = document.createElement("canvas");
        c.width = 480;
        c.height = Math.max(180, Math.round((480 * height) / width));
        const ctx = c.getContext("2d");
        if (ctx) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          thumbnailUrl = c.toDataURL("image/jpeg", 0.78);
        }
      } catch {}
    }

    return { duration, width, height, thumbnailUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface KlapWorkspaceProps {
  /** Full standalone workspace mode (e.g. /cutter/) vs embedded section inside landing page. */
  fullPage?: boolean;
}

export function KlapWorkspace({ fullPage = false }: KlapWorkspaceProps) {
  // Navigation & view state
  const [view, setView] = useState<"videos" | "results" | "editor">("videos");
  const [projects, setProjects] = useState<SavedVideoProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);

  // Staged file before clicking Generate / opening CreateShortsModal
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedMeta, setStagedMeta] = useState<{
    duration: number;
    width: number;
    height: number;
    thumbnailUrl: string;
    tracks: AudioTrackInfo[];
  } | null>(null);
  const [probing, setProbing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [loadingSample, setLoadingSample] = useState("");

  // Processing state
  const [generating, setGenerating] = useState(false);
  const [genMode, setGenMode] = useState<KlapGenerationConfig["mode"]>("shorts");
  const [genStep, setGenStep] = useState("");
  const [genProgress, setGenProgress] = useState(0);
  const [genError, setGenError] = useState("");
  const [aiNotice, setAiNotice] = useState("");
  const genCancelled = useRef(false);

  // Active project in Results view
  const [activeProject, setActiveProject] = useState<SavedVideoProject | null>(null);
  const [activeFile, setActiveFile] = useState<File | null>(null);
  const [activeVideoUrl, setActiveVideoUrl] = useState("");
  const [langAudioUrl, setLangAudioUrl] = useState("");
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingLyricsId, setEditingLyricsId] = useState<string | null>(null);
  const [lyricsDraft, setLyricsDraft] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [frameEditorSegId, setFrameEditorSegId] = useState<string | null>(null);
  const [proToolsSegId, setProToolsSegId] = useState<string | null>(null);
  const [autoFocusingId, setAutoFocusingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [openMenuId]);

  // Per-clip export / batch export / UTubeFlow state
  const [clipExports, setClipExports] = useState<Record<string, { blob: Blob; name: string }>>({});
  const [exportingClipId, setExportingClipId] = useState<string | null>(null);
  const [exportingClipPct, setExportingClipPct] = useState(0);
  const [batchWorking, setBatchWorking] = useState<"zip" | "utubeflow" | null>(null);
  const [batchPct, setBatchPct] = useState(0);
  const [batchStatus, setBatchStatus] = useState("");
  const [utubeNote, setUtubeNote] = useState("");
  const [utubeSuggestOpen, setUtubeSuggestOpen] = useState(false);
  const [klapBannerClosed, setKlapBannerClosed] = useState(false);

  // UTubeFlow embed / tab link
  const [embedParent, setEmbedParent] = useState<string | null>(null);
  const [embedded, setEmbedded] = useState(false);
  const linkWin = useRef<Window | null>(null);
  const linkOrigin = useRef<string | null>(null);
  const pendingSend = useRef<{ kind: "short" | "video"; clips: EmbedClip[] } | null>(null);

  // Editor handoff seed
  const [editorSeed, setEditorSeed] = useState<VideoEditorSeed | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Load saved projects from IndexedDB on mount
  const refreshProjects = useCallback(async () => {
    const list = await listProjects();
    setProjects(list);
    setLoadingProjects(false);
  }, []);

  useEffect(() => {
    refreshProjects();
    setEmbedded(isEmbedRequested());
  }, [refreshProjects]);

  // UTubeFlow postMessage listeners
  useEffect(() => {
    if (isEmbedRequested()) {
      const hello = () => {
        try {
          window.parent.postMessage({ type: "videocut:ready", view: "studio" }, "*");
        } catch {}
      };
      const onMessage = (ev: MessageEvent) => {
        if (!isAllowedParent(ev.origin) || ev.source !== window.parent) return;
        const data = ev.data as { type?: string; count?: number };
        if (data?.type === "utubeflow:init") setEmbedParent(ev.origin);
        else if (data?.type === "utubeflow:received") {
          setBatchWorking(null);
          setUtubeNote(`${data.count ?? 0} clip${data.count === 1 ? "" : "s"} added to Ready to Post`);
        }
      };
      window.addEventListener("message", onMessage);
      hello();
      const retry = setInterval(hello, 1000);
      const stop = setTimeout(() => clearInterval(retry), 6000);
      return () => {
        window.removeEventListener("message", onMessage);
        clearInterval(retry);
        clearTimeout(stop);
      };
    }

    const onMessage = (ev: MessageEvent) => {
      if (!linkWin.current || ev.source !== linkWin.current || !isAllowedParent(ev.origin)) return;
      const data = ev.data as { type?: string; count?: number };
      if (data?.type === "utubeflow:hello") {
        linkOrigin.current = ev.origin;
        linkWin.current.postMessage({ type: "videocut:linked" }, ev.origin);
        const p = pendingSend.current;
        if (p) {
          pendingSend.current = null;
          linkWin.current.postMessage({ type: "videocut:clips", ...p }, ev.origin);
          setUtubeNote("Sending clips to UTubeFlow…");
        }
      } else if (data?.type === "utubeflow:received") {
        setBatchWorking(null);
        setUtubeNote(`${data.count ?? 0} clip${data.count === 1 ? "" : "s"} added to your UTubeFlow upload queue!`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Manage object URLs cleanly when active project changes
  useEffect(() => {
    if (!activeFile) {
      setActiveVideoUrl("");
      setLangAudioUrl("");
      return;
    }
    const url = URL.createObjectURL(activeFile);
    setActiveVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [activeFile]);

  // Extract multi-audio track preview when project uses non-default track
  useEffect(() => {
    if (!activeFile || !activeProject) return;
    if (activeProject.tracks.length < 2 || activeProject.config.audioTrack < 0) {
      setLangAudioUrl("");
      return;
    }
    let alive = true;
    extractAudioPreview(activeFile, activeProject.config.audioTrack, 360)
      .then((u) => {
        if (alive) setLangAudioUrl(u);
      })
      .catch(() => {
        if (alive) setLangAudioUrl("");
      });
    return () => {
      alive = false;
    };
  }, [activeFile, activeProject]);

  // Handle selecting or dropping a video file
  const handleSelectFile = useCallback(async (f: File) => {
    if (!f.type.startsWith("video/") && !/\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(f.name)) {
      await appAlert("Please choose a video file (MP4, MOV, MKV, WebM…).", { title: "Unsupported file" });
      return;
    }
    setStagedFile(f);
    setGenError("");
    setProbing(true);
    try {
      const [meta, parsed] = await Promise.all([
        probeVideoMeta(f),
        parseMediaMetadata(f).catch(() => ({ duration: 0, width: 0, height: 0, tracks: [] as AudioTrackInfo[] })),
      ]);
      const duration = meta.duration || parsed.duration || 30;
      const width = meta.width || parsed.width || 1920;
      const height = meta.height || parsed.height || 1080;
      setStagedMeta({
        duration,
        width,
        height,
        thumbnailUrl: meta.thumbnailUrl,
        tracks: parsed.tracks ?? [],
      });
      setModalOpen(true);
    } catch {
      await appAlert("Could not open this video file. Please try another MP4, MOV, or MKV.", { title: "Cannot read video" });
    } finally {
      setProbing(false);
    }
  }, []);

  const loadSample = async (which: "mp4" | "multi") => {
    try {
      setLoadingSample(which);
      const path = which === "mp4" ? "/samples/saucer-siege-3min.mp4" : `/${encodeURIComponent(LOCAL_SAMPLE)}`;
      const r = await fetch(path);
      if (!r.ok) throw new Error();
      const blob = await r.blob();
      await handleSelectFile(
        new File([blob], which === "mp4" ? "saucer-siege-gameplay.mp4" : LOCAL_SAMPLE, {
          type: which === "mp4" ? "video/mp4" : "video/x-matroska",
        }),
      );
    } catch {
      await appAlert("Could not load sample video. Please upload your own video file.", { title: "Sample unavailable" });
    } finally {
      setLoadingSample("");
    }
  };

  // Run the Klap generation pipeline (Audio -> Tamil/Multilingual Voice -> Viral/Continuous Cut -> Auto-Reframe -> Save)
  const runGeneration = async (config: KlapGenerationConfig) => {
    const file = stagedFile || activeFile;
    const meta = stagedMeta || (activeProject ? {
      duration: activeProject.duration,
      width: activeProject.width,
      height: activeProject.height,
      thumbnailUrl: activeProject.thumbnailDataUrl,
      tracks: activeProject.tracks,
    } : null);

    if (!file || !meta) return;

    setModalOpen(false);
    setGenerating(true);
    setGenMode(config.mode);
    setGenError("");
    setAiNotice("");
    setGenProgress(3);
    setGenStep("Extracting audio track…");
    genCancelled.current = false;

    // Strictly monotonic progress guard + gentle bounded trickle so the bar never stalls or moves backwards
    let highWater = 3;
    let trickleCeiling = 16;
    const advanceProgress = (pct: number, step?: string) => {
      if (step) setGenStep(step);
      const clamped = Math.min(100, Math.round(pct));
      if (clamped > highWater) {
        highWater = clamped;
        setGenProgress(clamped);
      }
    };
    const trickleTimer = window.setInterval(() => {
      if (genCancelled.current) return;
      if (highWater < trickleCeiling) {
        highWater += 1;
        setGenProgress(highWater);
      }
    }, 900);

    try {
      let cues: SubtitleCue[] = [];
      let audioSamples: Float32Array | undefined;
      let detectedLanguage = config.sourceLanguage !== "auto" ? config.sourceLanguage : undefined;

      const rangeStart = Math.max(0, Math.min(meta.duration - 1, config.rangeStart ?? 0));
      const rangeEnd = Math.min(meta.duration, Math.max(rangeStart + 1, config.rangeEnd ?? meta.duration));
      const isTrimmedRange = rangeStart > 0.5 || rangeEnd < meta.duration - 0.5;

      // 1. Extract mono 16kHz audio ONLY for [rangeStart, rangeEnd] (natural stereo mix for Gemini songs, center vocal isolation for Whisper)
      try {
        audioSamples = await extractMonoAudio16k(
          file,
          config.audioTrack,
          (s) => setGenStep(s),
          isTrimmedRange ? rangeStart : undefined,
          isTrimmedRange ? rangeEnd : undefined,
          config.provider === "gemini",
          (p) => advanceProgress(4 + Math.round(p * 0.14)),
        );
      } catch (audioErr: any) {
        console.warn("Audio extraction fallback:", audioErr);
      }
      if (genCancelled.current) throw new Error("Cancelled");
      trickleCeiling = 26;
      advanceProgress(18);

      // Guard against browser <video> metadata reporting a shortened/0 duration (e.g., 3s preview) on full videos
      const actualDuration =
        !isTrimmedRange && audioSamples && audioSamples.length > 16000
          ? Math.max(meta.duration, audioSamples.length / 16000)
          : meta.duration;
      const resolvedEnd = isTrimmedRange ? rangeEnd : actualDuration;
      const resolvedSpan = Math.max(1, resolvedEnd - rangeStart);

      // 2. Voice transcription ONLY on [rangeStart, resolvedEnd] (skip if pure Reframe or Captions=Off in continuous mode)
      const needsVoiceAi =
        config.mode === "captions" ||
        (config.mode === "shorts" && (config.captionsEnabled || config.moments === "best"));

      if (needsVoiceAi && audioSamples && audioSamples.length > 0) {
        const wantWindows =
          config.mode === "shorts" &&
          config.moments === "best" &&
          config.provider === "local" &&
          resolvedSpan > 110;

        const targetLen = config.shortsLength === "auto" ? 38 : config.shortsLength;
        const targetCount = config.clipCount === "auto" ? 10 : config.clipCount;
        const maxWin = Math.min(18, Math.max(4, Math.min(targetCount + 2, Math.ceil(resolvedSpan / 55))));
        const windows = wantWindows
          ? detectSpeechWindows(audioSamples, resolvedSpan, maxWin, targetLen)
          : undefined;

        setGenStep(
          config.sourceLanguage === "tamil" || config.sourceLanguage === "tanglish"
            ? `Understanding Tamil voice & writing ${config.sourceLanguage === "tanglish" ? "Tanglish" : "Tamil"} captions…`
            : "Detecting language & understanding voice…",
        );

        try {
          trickleCeiling = 81;
          const tr = await autoTranscribeVideo({
            file,
            audioTrack: config.audioTrack,
            language: config.sourceLanguage,
            modelId: config.modelId,
            provider: config.provider,
            apiKey: config.apiKey,
            maxWordsPerLine: config.captionStyle.maxWordsPerLine,
            startSec: isTrimmedRange ? rangeStart : undefined,
            endSec: isTrimmedRange ? resolvedEnd : undefined,
            audioSamples,
            windows,
            onStatus: (s) => setGenStep(s),
            onProgress: (p) => {
              const mapped = 18 + Math.round(p * 0.66);
              trickleCeiling = Math.min(83, Math.max(trickleCeiling, mapped + 4));
              advanceProgress(mapped);
            },
          });
          cues = tr.cues;
          if (tr.detectedLanguage) detectedLanguage = tr.detectedLanguage;
        } catch (aiErr: any) {
          if (genCancelled.current) throw new Error("Cancelled");
          const msg = String(aiErr?.message || "Speech model could not be loaded");
          setAiNotice(
            `Voice AI skipped (${msg}) — Shorts were generated using audio energy & framing. You can still adjust frames, download, post to UTubeFlow, or retry Voice AI.`,
          );
        }
      }

      if (genCancelled.current) throw new Error("Cancelled");
      trickleCeiling = 89;
      advanceProgress(84);

      // 3. Cut shorts inside [rangeStart, resolvedEnd] or keep whole selected range with complete metadata
      let segs: Seg[];
      const effectiveLang = detectedLanguage || config.sourceLanguage;
      if (config.mode === "shorts") {
        setGenStep(
          config.moments === "continuous"
            ? "Cutting selected range into 0s-missed Shorts…"
            : "Scoring viral hooks & filling titles, descriptions & tags…",
        );
        const clips = findViralClips(actualDuration, cues, audioSamples, {
          mode: config.moments,
          remainderMode: config.remainderMode,
          clipCount: config.clipCount,
          targetLen: config.shortsLength,
          rangeStart,
          rangeEnd: resolvedEnd,
          language: effectiveLang,
          sourceTitle: niceName(file.name),
        });
        segs = viralClipsToSegs(clips);
      } else {
        const singleClips = findViralClips(actualDuration, cues, audioSamples, {
          mode: "continuous",
          clipCount: 1,
          rangeStart,
          rangeEnd: resolvedEnd,
          language: effectiveLang,
          sourceTitle: niceName(file.name),
        });
        const first = singleClips[0];
        segs = [
          {
            id: `full_${Date.now().toString(36)}`,
            start: rangeStart,
            end: resolvedEnd,
            title: first?.title || niceName(file.name),
            description:
              first?.description ||
              (config.mode === "captions"
                ? `${niceName(file.name)} — Full captioned video`
                : `${niceName(file.name)} — Framed ${config.aspect}`),
            viralScore: first?.score ?? 90,
            viralReason: config.mode === "captions" ? "Full captioned video" : `Reframed ${config.aspect}`,
            viralAnalysis:
              first?.analysis ||
              (effectiveLang === "tamil"
                ? "தேர்ந்தெடுக்கப்பட்ட பகுதியில் குரலுக்கு ஏற்ப அனிமேஷன் வசனங்கள் மற்றும் சரியான ஃபிரேமிங் இணைக்கப்பட்டுள்ளது."
                : "Selected range formatted with synchronized captions and clean aspect framing."),
            hashtags: first?.hashtags,
            tags: first?.tags,
          },
        ];
      }

      trickleCeiling = 95;
      advanceProgress(90, "Smart auto-reframing speaker…");

      // 4. Smart Auto-Reframe probe
      let reframe = { zoom: 1, panX: 0, panY: 0 };
      if (config.aspect !== "original") {
        try {
          const probeUrl = URL.createObjectURL(file);
          const probeVid = document.createElement("video");
          probeVid.muted = true;
          probeVid.playsInline = true;
          probeVid.src = probeUrl;
          await new Promise<void>((resolve) => {
            const to = setTimeout(resolve, 4000);
            probeVid.onloadeddata = () => {
              clearTimeout(to);
              resolve();
            };
            probeVid.onerror = () => {
              clearTimeout(to);
              resolve();
            };
          });
          if (probeVid.readyState >= 2) {
            const seekTo = segs[0] ? Math.min(segs[0].start + 1.5, segs[0].end) : Math.min(2, actualDuration / 2);
            await new Promise<void>((resolve) => {
              const done = () => {
                probeVid.removeEventListener("seeked", done);
                resolve();
              };
              probeVid.addEventListener("seeked", done);
              probeVid.currentTime = seekTo;
              setTimeout(done, 2000);
            });
            const pan = await detectAutoReframePan(probeVid, 0);
            reframe = { zoom: pan.zoom, panX: pan.panX, panY: pan.panY };

            // Cut + Auto Frame: follow the speaker inside every Short (fill frames only).
            if (config.autoFrame && (config.frameFit ?? "fill") === "fill") {
              let followed = 0;
              for (let i = 0; i < segs.length; i++) {
                if (genCancelled.current) throw new Error("Cancelled");
                setGenStep(`Auto Frame: following the speaker in Short ${i + 1} of ${segs.length}…`);
                advanceProgress(90 + Math.round(((i + 1) / segs.length) * 5));
                const track = await detectSpeakerTrack(probeVid, segs[i].start, segs[i].end, reframe.zoom, {
                  cancelled: () => genCancelled.current,
                });
                if (track.length) {
                  segs[i] = { ...segs[i], track };
                  followed++;
                }
              }
              if (!followed) setAiNotice("Auto Frame found no face to follow — the Shorts use a fixed centred frame instead.");
            }
          }
          URL.revokeObjectURL(probeUrl);
        } catch {}
      }
      if (genCancelled.current) throw new Error("Cancelled");

      // 5. Save project to IndexedDB
      const project: SavedVideoProject = {
        id: activeProject && activeFile === file ? activeProject.id : `proj_${Date.now().toString(36)}`,
        name: niceName(file.name),
        fileName: file.name,
        fileType: file.type || "video/mp4",
        fileSize: file.size,
        createdAt: Date.now(),
        duration: actualDuration,
        width: meta.width,
        height: meta.height,
        thumbnailDataUrl: meta.thumbnailUrl,
        detectedLanguage,
        tracks: meta.tracks,
        config,
        segs,
        cues,
        reframe,
        videoBlob: file,
      };

      trickleCeiling = 99;
      advanceProgress(96, "Saving project…");
      await saveProject(project);
      await refreshProjects();

      setClipExports({});
      setActiveProject(project);
      setActiveFile(file);
      setActiveSegIdx(0);
      setStagedFile(null);
      setStagedMeta(null);
      setUtubeNote("");
      advanceProgress(100);
      setView("results");

      // If user chose Auto post to UTubeFlow, kick off batch send automatically; otherwise show free UTubeFlow upload suggestion popup
      if (config.autoPost !== "off") {
        setTimeout(() => {
          handleBatchAction("utubeflow", project, file);
        }, 300);
      } else if (!embedded) {
        setTimeout(() => setUtubeSuggestOpen(true), 250);
      }
    } catch (err: any) {
      if (err?.message !== "Cancelled") {
        setGenError(err?.message || "Could not generate shorts for this video.");
      }
    } finally {
      window.clearInterval(trickleTimer);
      setGenerating(false);
    }
  };

  // Open a previously generated project from the Videos grid
  const openSavedProject = async (summary: SavedVideoProject) => {
    const full = (await getProject(summary.id)) ?? summary;
    if (!full.videoBlob) {
      await appAlert("The source video file for this older project is no longer stored. Please upload the video again.", {
        title: "Video not stored",
      });
      return;
    }
    const f =
      full.videoBlob instanceof File
        ? full.videoBlob
        : new File([full.videoBlob], full.fileName, { type: full.fileType || "video/mp4" });
    setClipExports({});
    setActiveProject(full);
    setActiveFile(f);
    setActiveSegIdx(0);
    setUtubeNote("");
    setView("results");
  };

  const resolveSegFrame = (project: SavedVideoProject, seg?: Seg) => ({
    fit: seg?.frame?.fit ?? project.config.frameFit ?? "fill",
    bgColor: seg?.frame?.bgColor ?? project.config.bgColor ?? "#000000",
    blur: seg?.frame?.blur ?? project.config.blurStrength ?? 25,
    zoom: seg?.frame?.zoom ?? project.reframe.zoom,
    panX: seg?.frame?.panX ?? project.reframe.panX,
    panY: seg?.frame?.panY ?? project.reframe.panY,
  });

  const buildEditForSegs = (project: SavedVideoProject, segs: Seg[]): EditState => {
    const base = defaultEdit(project.duration);
    const singleSeg = segs.length === 1 ? segs[0] : undefined;
    const frame = resolveSegFrame(project, singleSeg);
    const p = singleSeg?.polish;
    return {
      ...base,
      segs,
      aspect: project.config.aspect,
      fit: project.config.aspect === "original" ? "fill" : frame.fit,
      bgColor: frame.bgColor,
      blur: frame.blur,
      zoom: frame.zoom,
      panX: frame.panX,
      panY: frame.panY,
      // Auto Frame path, until the frame is set by hand for this Short.
      panTrack: singleSeg && !singleSeg.frame && singleSeg.track?.length ? singleSeg.track : undefined,
      speed: p?.speed ?? 1,
      look: p?.look ?? "none",
      brightness: p?.brightness ?? 100,
      contrast: p?.contrast ?? 100,
      saturation: p?.saturation ?? 100,
      fadeIn: p?.fade ? 0.35 : 0,
      fadeOut: p?.fade ? 0.35 : 0,
      volume: p?.volume ?? 100,
      subtitles: project.cues,
      captionStyle: {
        ...project.config.captionStyle,
        enabled: project.config.captionsEnabled,
      },
      audioTrack: project.config.audioTrack,
    };
  };

  const updateSegRange = async (segId: string, start: number, end: number) => {
    if (!activeProject) return;
    const clampedStart = Math.max(0, Math.min(activeProject.duration - 2, start));
    const clampedEnd = Math.min(activeProject.duration, Math.max(clampedStart + 2, end));
    const nextSegs = activeProject.segs.map((s) =>
      s.id === segId ? { ...s, start: clampedStart, end: clampedEnd } : s,
    );
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    setClipExports((prev) => {
      const copy = { ...prev };
      delete copy[segId];
      return copy;
    });
    await saveProject(nextProj);
  };

  const updateSegPolish = async (segId: string, patch: Partial<NonNullable<Seg["polish"]>>) => {
    if (!activeProject) return;
    const nextSegs = activeProject.segs.map((s) =>
      s.id === segId ? { ...s, polish: { ...s.polish, ...patch } } : s,
    );
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    setClipExports((prev) => {
      const copy = { ...prev };
      delete copy[segId];
      return copy;
    });
    await saveProject(nextProj);
  };

  const splitSegInTwo = async (seg: Seg) => {
    if (!activeProject || seg.end - seg.start < 6) return;
    const mid = Math.round(((seg.start + seg.end) / 2) * 10) / 10;
    const idx = activeProject.segs.findIndex((s) => s.id === seg.id);
    if (idx < 0) return;
    const first: Seg = { ...seg, end: mid, title: `${seg.title || "Short"} (Part A)` };
    const second: Seg = {
      ...seg,
      id: `cut_${Date.now().toString(36)}`,
      start: mid,
      title: `${seg.title || "Short"} (Part B)`,
    };
    const nextSegs = [...activeProject.segs];
    nextSegs.splice(idx, 1, first, second);
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    setClipExports({});
    await saveProject(nextProj);
  };

  const duplicateSeg = async (seg: Seg) => {
    if (!activeProject) return;
    const idx = activeProject.segs.findIndex((s) => s.id === seg.id);
    const copy: Seg = {
      ...seg,
      id: `dup_${Date.now().toString(36)}`,
      title: `${seg.title || "Short"} (Copy)`,
    };
    const nextSegs = [...activeProject.segs];
    nextSegs.splice(idx + 1, 0, copy);
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    await saveProject(nextProj);
  };

  const addCustomShortSeg = async () => {
    if (!activeProject) return;
    const dur = Math.max(4, activeProject.duration);
    const lastEnd = activeProject.segs.length ? Math.max(...activeProject.segs.map((s) => s.end)) : 0;
    const start = lastEnd < dur - 5 ? lastEnd : 0;
    const end = Math.min(dur, start + 30);
    const rank = activeProject.segs.length + 1;
    const newSeg: Seg = {
      id: `cut_${Date.now().toString(36)}`,
      start,
      end: Math.max(start + 2, end),
      title: `${activeProject.name} — Custom Short #${rank}`,
      description: `${activeProject.name} (${formatTime(start)} – ${formatTime(end)})\n\n#Shorts #VideoCut`,
      viralScore: 86,
      viralReason: "Custom cut added in Studio",
      hashtags: ["#Shorts", "#Reels", "#Viral"],
      tags: ["Shorts", "Reels", "VideoCut"],
    };
    const nextProj = { ...activeProject, segs: [...activeProject.segs, newSeg] };
    setActiveProject(nextProj);
    setProToolsSegId(newSeg.id);
    await saveProject(nextProj);
  };

  const nudgeSegCues = async (seg: Seg, deltaSec: number) => {
    if (!activeProject) return;
    const nextCues = activeProject.cues.map((c) => {
      if (c.end <= seg.start + 0.05 || c.start >= seg.end - 0.05) return c;
      const start = Math.max(0, c.start + deltaSec);
      const end = Math.max(start + 0.15, c.end + deltaSec);
      return {
        ...c,
        start,
        end,
        words: c.words.map((w) => ({
          ...w,
          start: Math.max(0, w.start + deltaSec),
          end: Math.max(0.05, w.end + deltaSec),
        })),
      };
    });
    const nextProj = { ...activeProject, cues: nextCues };
    setActiveProject(nextProj);
    setClipExports((prev) => {
      const copy = { ...prev };
      delete copy[seg.id];
      return copy;
    });
    await saveProject(nextProj);
  };

  const updateSegFrame = async (
    segId: string,
    patch: Partial<NonNullable<Seg["frame"]>>,
  ) => {
    if (!activeProject) return;
    const nextSegs = activeProject.segs.map((s) => {
      if (s.id !== segId) return s;
      const cur = resolveSegFrame(activeProject, s);
      return { ...s, frame: { ...cur, ...patch } };
    });
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    setClipExports((prev) => {
      const copy = { ...prev };
      delete copy[segId];
      return copy;
    });
    await saveProject(nextProj);
  };

  const applyFrameToAllShorts = async (seg: Seg) => {
    if (!activeProject) return;
    const frame = resolveSegFrame(activeProject, seg);
    const nextSegs = activeProject.segs.map((s) => ({ ...s, frame: { ...frame } }));
    const nextProj: SavedVideoProject = {
      ...activeProject,
      segs: nextSegs,
      reframe: { zoom: frame.zoom, panX: frame.panX, panY: frame.panY },
      config: {
        ...activeProject.config,
        frameFit: frame.fit,
        bgColor: frame.bgColor,
        blurStrength: frame.blur,
      },
    };
    setActiveProject(nextProj);
    setClipExports({});
    await saveProject(nextProj);
  };

  const updateProjectCaptionStyle = async (patch: Partial<CaptionStyle>) => {
    if (!activeProject) return;
    const nextStyle: CaptionStyle = {
      ...activeProject.config.captionStyle,
      ...patch,
    };
    const nextCues =
      typeof patch.maxWordsPerLine === "number" &&
      patch.maxWordsPerLine !== activeProject.config.captionStyle.maxWordsPerLine &&
      activeProject.cues.length
        ? rechunkCues(activeProject.cues, patch.maxWordsPerLine)
        : activeProject.cues;
    const nextProj: SavedVideoProject = {
      ...activeProject,
      cues: nextCues,
      config: {
        ...activeProject.config,
        captionStyle: nextStyle,
      },
    };
    setActiveProject(nextProj);
    setClipExports({});
    await saveProject(nextProj);
  };

  const saveSegLyrics = async (seg: Seg, rawText: string) => {
    if (!activeProject) return;
    const cleaned = rawText.normalize("NFC").replace(/\s+/g, " ").trim();
    const maxWords = activeProject.config.captionStyle.maxWordsPerLine || 3;
    const outsideCues = activeProject.cues.filter((c) => c.end <= seg.start + 0.05 || c.start >= seg.end - 0.05);
    const insideCues = activeProject.cues
      .filter((c) => c.end > seg.start + 0.05 && c.start < seg.end - 0.05)
      .sort((a, b) => a.start - b.start);

    let replacement: SubtitleCue[] = [];
    if (cleaned) {
      if (insideCues.length >= 2) {
        // Map corrected words proportionally across the already-detected vocal slots so timing stays locked to voice
        const words = cleaned.split(/\s+/).filter(Boolean);
        const slotWeights = insideCues.map((c) => Math.max(0.25, c.end - c.start));
        const totalSlotDur = slotWeights.reduce((a, b) => a + b, 0) || 1;
        let wCursor = 0;
        const mapped: SubtitleCue[] = [];
        for (let i = 0; i < insideCues.length; i++) {
          const share =
            i === insideCues.length - 1
              ? words.length - wCursor
              : Math.max(1, Math.round((slotWeights[i] / totalSlotDur) * words.length));
          const sliceWords = words.slice(wCursor, wCursor + share);
          wCursor += sliceWords.length;
          if (!sliceWords.length) continue;
          const text = sliceWords.join(" ");
          const start = Math.max(seg.start, insideCues[i].start);
          const end = Math.min(seg.end, Math.max(start + 0.2, insideCues[i].end));
          mapped.push({
            id: newCueId(),
            start,
            end,
            text,
            words: syncWordsTiming(text, start, end),
          });
        }
        replacement = rechunkCues(mapped, maxWords);
      } else {
        const s0 = insideCues[0]?.start ?? seg.start + 0.15;
        const s1 = insideCues[0]?.end ?? Math.max(s0 + 0.8, seg.end - 0.15);
        replacement = rechunkCues(
          [{ id: newCueId(), start: s0, end: s1, text: cleaned, words: syncWordsTiming(cleaned, s0, s1) }],
          maxWords,
        );
      }
    }

    const nextCues = [...outsideCues, ...replacement].sort((a, b) => a.start - b.start);
    const nextProj: SavedVideoProject = {
      ...activeProject,
      cues: nextCues,
      config: {
        ...activeProject.config,
        captionsEnabled: cleaned ? true : activeProject.config.captionsEnabled,
      },
    };
    setActiveProject(nextProj);
    setEditingLyricsId(null);
    setClipExports((prev) => {
      const copy = { ...prev };
      delete copy[seg.id];
      return copy;
    });
    await saveProject(nextProj);
  };

  const cycleSegFrameFit = async (seg: Seg) => {
    if (!activeProject) return;
    const cur = resolveSegFrame(activeProject, seg);
    if (cur.fit === "fill") {
      await updateSegFrame(seg.id, { fit: "blur" });
    } else if (cur.fit === "blur") {
      await updateSegFrame(seg.id, { fit: "color", bgColor: "#000000" });
    } else if (cur.fit === "color" && cur.bgColor.toLowerCase() === "#000000") {
      await updateSegFrame(seg.id, { fit: "color", bgColor: "#1e293b" });
    } else {
      await updateSegFrame(seg.id, { fit: "fill" });
    }
  };

  const autoCenterSpeakerForSeg = async (seg: Seg) => {
    if (!activeVideoUrl) return;
    setAutoFocusingId(seg.id);
    try {
      const vid = document.createElement("video");
      vid.muted = true;
      vid.playsInline = true;
      vid.src = activeVideoUrl;
      await new Promise<void>((resolve) => {
        const to = setTimeout(resolve, 4000);
        vid.onloadeddata = () => {
          clearTimeout(to);
          resolve();
        };
        vid.onerror = () => {
          clearTimeout(to);
          resolve();
        };
      });
      if (vid.readyState >= 2) {
        const seekAt = Math.min(seg.end, seg.start + Math.min(2, (seg.end - seg.start) * 0.25));
        await new Promise<void>((resolve) => {
          const done = () => {
            vid.removeEventListener("seeked", done);
            resolve();
          };
          vid.addEventListener("seeked", done);
          vid.currentTime = seekAt;
          setTimeout(done, 2000);
        });
        const pan = await detectAutoReframePan(vid, 0);
        await updateSegFrame(seg.id, {
          fit: "fill",
          zoom: pan.zoom,
          panX: pan.panX,
          panY: pan.panY,
        });
      }
    } catch {} finally {
      setAutoFocusingId(null);
    }
  };

  const renderSingleShort = async (
    project: SavedVideoProject,
    file: File,
    seg: Seg,
    partNo: number,
  ): Promise<{ blob: Blob; name: string }> => {
    const cached = clipExports[seg.id];
    if (cached) return cached;

    const edit = buildEditForSegs(project, [seg]);
    if (project.config.introTitle && seg.title?.trim()) {
      edit.texts = [
        {
          id: "intro",
          text: seg.title.trim(),
          x: 0.5,
          y: 0.16,
          size: 4.5,
          color: "#ffffff",
          style: "box",
          bold: true,
          from: 0,
          to: Math.min(3.2, Math.max(1.2, (seg.end - seg.start) * 0.45)),
        },
      ];
    }

    const res = await exportEdit({
      file,
      edit,
      width: project.width,
      height: project.height,
      res: 720,
      crf: 24,
      partNo,
      strict: false,
      onProgress: (p) => setExportingClipPct(p),
    });

    const outName = `${safeSlug(project.fileName)}_Short_${String(partNo).padStart(2, "0")}.mp4`;
    const result = { blob: res.blob, name: outName };
    setClipExports((prev) => ({ ...prev, [seg.id]: result }));
    return result;
  };

  const handleDownloadShort = async (seg: Seg, partNo: number) => {
    if (!activeProject || !activeFile) return;
    setExportingClipId(seg.id);
    setExportingClipPct(0);
    try {
      const r = await renderSingleShort(activeProject, activeFile, seg, partNo);
      saveAs(r.blob, r.name);
    } catch (err: any) {
      await appAlert(err?.message || "Could not export this short.", { title: "Export error" });
    } finally {
      setExportingClipId(null);
    }
  };

  const sendClipsToUTubeFlow = (clips: EmbedClip[], kind: "short" | "video") => {
    if (embedParent) {
      window.parent.postMessage({ type: "videocut:clips", kind, clips }, embedParent);
      setUtubeNote(`Added ${clips.length} clip${clips.length === 1 ? "" : "s"} to UTubeFlow Ready to Post`);
      return;
    }
    if (linkWin.current && !linkWin.current.closed && linkOrigin.current) {
      linkWin.current.postMessage({ type: "videocut:clips", kind, clips }, linkOrigin.current);
      linkWin.current.focus();
      setUtubeNote(`Sent ${clips.length} clip${clips.length === 1 ? "" : "s"} to UTubeFlow!`);
      return;
    }
    const w = window.open(`${UTUBEFLOW_URL}/upload/${kind}?from=videocut`, UTUBEFLOW_TAB);
    if (!w) {
      void appAlert("Your browser blocked the UTubeFlow tab. Please allow pop-ups and try again.", { title: "Pop-up blocked" });
      return;
    }
    linkWin.current = w;
    linkOrigin.current = null;
    pendingSend.current = { kind, clips };
    setUtubeNote("Opening UTubeFlow… your clips will be added automatically.");
  };

  const handlePostShortToYouTube = async (seg: Seg, partNo: number) => {
    if (!activeProject || !activeFile) return;
    setExportingClipId(seg.id);
    setExportingClipPct(0);
    try {
      const r = await renderSingleShort(activeProject, activeFile, seg, partNo);
      const kind: "short" | "video" =
        activeProject.config.aspect === "9:16" || activeProject.config.aspect === "4:5" ? "short" : "video";
      sendClipsToUTubeFlow(
        [
          {
            name: r.name,
            type: "video/mp4",
            blob: r.blob,
            title: (seg.title?.trim() || `${activeProject.name} #${partNo}`).slice(0, 100),
            description:
              seg.description?.trim() ||
              `${seg.viralAnalysis || ""}\n\n${(seg.hashtags?.length ? seg.hashtags : ["#Shorts"]).join(" ")}`.trim(),
            index: partNo,
            duration: seg.end - seg.start,
          },
        ],
        kind,
      );
    } catch (err: any) {
      await appAlert(err?.message || "Could not prepare clip for UTubeFlow.", { title: "Transfer failed" });
    } finally {
      setExportingClipId(null);
    }
  };

  const handleBatchAction = async (
    action: "zip" | "utubeflow",
    projectOverride?: SavedVideoProject,
    fileOverride?: File,
  ) => {
    const project = projectOverride ?? activeProject;
    const file = fileOverride ?? activeFile;
    if (!project || !file) return;

    setBatchWorking(action);
    setBatchPct(0);
    setBatchStatus(`Preparing ${project.segs.length} clips…`);

    try {
      const rendered: Array<{ seg: Seg; partNo: number; blob: Blob; name: string }> = [];
      for (let i = 0; i < project.segs.length; i++) {
        const seg = project.segs[i];
        setBatchStatus(`Rendering Short ${i + 1} of ${project.segs.length}…`);
        const cached = clipExports[seg.id];
        let out = cached;
        if (!out) {
          const edit = buildEditForSegs(project, [seg]);
          if (project.config.introTitle && seg.title?.trim()) {
            edit.texts = [
              {
                id: "intro",
                text: seg.title.trim(),
                x: 0.5,
                y: 0.16,
                size: 4.5,
                color: "#ffffff",
                style: "box",
                bold: true,
                from: 0,
                to: Math.min(3.2, Math.max(1.2, (seg.end - seg.start) * 0.45)),
              },
            ];
          }
          const res = await exportEdit({
            file,
            edit,
            width: project.width,
            height: project.height,
            res: 720,
            crf: 24,
            partNo: i + 1,
            strict: false,
            onProgress: (p) => setBatchPct(Math.round(((i + p / 100) / project.segs.length) * 100)),
          });
          out = {
            blob: res.blob,
            name: `${safeSlug(project.fileName)}_Short_${String(i + 1).padStart(2, "0")}.mp4`,
          };
          setClipExports((prev) => ({ ...prev, [seg.id]: out! }));
        }
        rendered.push({ seg, partNo: i + 1, ...out });
        setBatchPct(Math.round(((i + 1) / project.segs.length) * 100));
      }

      if (action === "zip") {
        setBatchStatus("Creating ZIP archive…");
        const zip = new JSZip();
        for (const r of rendered) zip.file(r.name, r.blob);
        zip.file(
          "shorts_summary.txt",
          rendered
            .map(
              (r) =>
                `${r.name}\nTitle: ${r.seg.title || `Short ${r.partNo}`}\nVirality: ${r.seg.viralScore ?? "-"}/100\nDuration: ${formatTime(r.seg.end - r.seg.start)}\nDescription:\n${r.seg.description || "-"}\nAnalysis: ${r.seg.viralAnalysis || r.seg.viralReason || "-"}\nHashtags: ${(r.seg.hashtags ?? []).join(" ") || "-"}\nTags: ${(r.seg.tags ?? []).join(", ") || "-"}`,
            )
            .join(`\n${"-".repeat(40)}\n`),
        );
        saveAs(await zip.generateAsync({ type: "blob" }), `${safeSlug(project.fileName)}_shorts.zip`);
      } else {
        const kind: "short" | "video" =
          project.config.aspect === "9:16" || project.config.aspect === "4:5" ? "short" : "video";
        sendClipsToUTubeFlow(
          rendered.map((r) => ({
            name: r.name,
            type: "video/mp4",
            blob: r.blob,
            title: (r.seg.title?.trim() || `${project.name} #${r.partNo}`).slice(0, 100),
            description:
              r.seg.description?.trim() ||
              `${r.seg.viralAnalysis || ""}\n\n${(r.seg.hashtags?.length ? r.seg.hashtags : ["#Shorts"]).join(" ")}`.trim(),
            index: r.partNo,
            duration: r.seg.end - r.seg.start,
          })),
          kind,
        );
      }
    } catch (err: any) {
      await appAlert(err?.message || "Batch export failed.", { title: "Batch export failed" });
    } finally {
      setBatchWorking(null);
      setBatchStatus("");
    }
  };

  const updateSegTitle = async (segId: string, title: string) => {
    if (!activeProject) return;
    const nextSegs = activeProject.segs.map((s) => (s.id === segId ? { ...s, title } : s));
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    await saveProject(nextProj);
  };

  const updateSegDescription = async (segId: string, description: string) => {
    if (!activeProject) return;
    const nextSegs = activeProject.segs.map((s) => (s.id === segId ? { ...s, description } : s));
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    await saveProject(nextProj);
  };

  const toggleSegFavorite = async (segId: string) => {
    if (!activeProject) return;
    const nextSegs = activeProject.segs.map((s) => (s.id === segId ? { ...s, favorite: !s.favorite } : s));
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    await saveProject(nextProj);
  };

  const removeShortSeg = async (segId: string) => {
    if (!activeProject || activeProject.segs.length <= 1) return;
    const nextSegs = activeProject.segs.filter((s) => s.id !== segId);
    const nextProj = { ...activeProject, segs: nextSegs };
    setActiveProject(nextProj);
    await saveProject(nextProj);
  };

  const openInStudioEditor = (focusSegId?: string) => {
    if (!activeProject || !activeFile) return;
    const edit = buildEditForSegs(activeProject, sortedSegs(activeProject.segs));
    setEditorSeed({
      file: activeFile,
      edit,
      tracks: activeProject.tracks,
      selectedSegId: focusSegId ?? activeProject.segs[0]?.id,
    });
    setView("editor");
  };

  // If user explicitly opened the full timeline editor
  if (view === "editor" && editorSeed) {
    return (
      <VideoEditor
        app
        initialSeed={editorSeed}
        onBack={() => {
          setView("results");
        }}
      />
    );
  }

  return (
    <div className={`w-full bg-white text-[#111827] ${fullPage ? "min-h-screen flex flex-col" : ""}`}>
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv,.avi,.m4v"
        className="hidden"
        aria-label="Upload video file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleSelectFile(f);
          e.target.value = "";
        }}
      />

      {/* Top Klap-style Pure White Header (when fullPage /cutter/) */}
      {fullPage && !embedded && (
        <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-sm border-b border-[#f1f5f9]">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
            <button
              type="button"
              onClick={() => setView("videos")}
              className="flex items-center gap-2 sm:gap-2.5 text-left shrink-0"
            >
              <span className="w-8 h-8 rounded-lg bg-[#0f172a] text-white flex items-center justify-center shrink-0">
                <Scissors className="w-4 h-4" />
              </span>
              <span className="font-display font-bold text-[16px] sm:text-[18px] tracking-tight text-[#0f172a]">
                VideoCut
              </span>
            </button>

            <nav className="hidden sm:flex items-center gap-6 text-[13.5px] font-medium text-[#64748b]">
              <button
                type="button"
                onClick={() => setView("videos")}
                className={`transition-colors hover:text-[#0f172a] ${
                  view === "videos" ? "text-[#0f172a] font-semibold" : ""
                }`}
              >
                Videos
              </button>
              <a
                href={UTUBEFLOW_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#0f172a] transition-colors"
              >
                UTubeFlow <ExternalLink className="w-3 h-3" />
              </a>
              <a href="/" className="hover:text-[#0f172a] transition-colors">
                Home
              </a>
              {!embedded && (
                <a
                  href={KLAP_AFFILIATE_URL}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#f8fafc] border border-[#e5e7eb] text-[#0f172a] font-semibold text-[12px] hover:bg-[#f1f5f9] transition-colors"
                >
                  Klap Cloud AI <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {!embedded && (
                <a
                  href={KLAP_AFFILIATE_URL}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="sm:hidden inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border border-[#e5e7eb] bg-[#f8fafc] text-[#0f172a] font-semibold text-[11.5px] whitespace-nowrap"
                >
                  Klap AI <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-8 sm:h-9 px-3 sm:px-4 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[12px] sm:text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                New video
              </button>
            </div>
          </div>
        </header>
      )}

      {/* ==================== VIEW 1: VIDEOS HOME (Screenshot 1) ==================== */}
      {view === "videos" && (
        <div className="max-w-5xl mx-auto w-full px-3.5 sm:px-6 py-6 sm:py-14 space-y-8 sm:space-y-10">
          <div className="space-y-4 sm:space-y-6">
            <h1 className="font-display text-2xl sm:text-[34px] font-bold tracking-[-0.02em] text-[#0f172a]">
              Videos
            </h1>

            {/* Upload + Generate Pill Bar (Screenshot 1) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleSelectFile(f);
              }}
              className={`flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 rounded-2xl bg-white p-2.5 sm:p-2 sm:pl-4 border transition-all shadow-[0_8px_30px_-10px_rgba(15,23,42,0.1)] ${
                dragOver ? "border-[#3b82f6] ring-4 ring-[#3b82f6]/10" : "border-[#e5e7eb]"
              }`}
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 min-w-0 flex items-center gap-2.5 sm:gap-3 text-left py-1.5 sm:py-2"
                >
                  <span className="w-8 h-8 rounded-xl bg-[#f8fafc] border border-[#e5e7eb] flex items-center justify-center text-[#374151] shrink-0">
                    {probing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  </span>
                  <span className="truncate text-[13.5px] sm:text-[14.5px] text-[#64748b]">
                    {stagedFile ? (
                      <span className="font-medium text-[#0f172a]">{stagedFile.name}</span>
                    ) : dragOver ? (
                      "Release to upload your video…"
                    ) : (
                      "Drop a video or tap to choose (Tamil, English, Hindi…)"
                    )}
                  </span>
                </button>

                {stagedFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setStagedFile(null);
                      setStagedMeta(null);
                    }}
                    className="w-8 h-8 rounded-lg text-[#94a3b8] hover:text-[#0f172a] flex items-center justify-center shrink-0"
                    aria-label="Clear file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={probing}
                onClick={() => {
                  if (stagedFile && stagedMeta) setModalOpen(true);
                  else fileInputRef.current?.click();
                }}
                className="w-full sm:w-auto h-10 sm:h-11 px-5 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                Generate
              </button>
            </div>

            {/* Quick sample links */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-[#64748b]">
              <span>Quick try:</span>
              <button
                type="button"
                disabled={!!loadingSample}
                onClick={() => loadSample("mp4")}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f8fafc] border border-[#e5e7eb] hover:border-[#cbd5e1] text-[#374151] font-medium transition-colors"
              >
                {loadingSample === "mp4" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Film className="w-3 h-3" />}
                Sample 3-min clip
              </button>
              {SHOW_LOCAL_SAMPLE && (
                <button
                  type="button"
                  disabled={!!loadingSample}
                  onClick={() => loadSample("multi")}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f8fafc] border border-[#e5e7eb] hover:border-[#cbd5e1] text-[#374151] font-medium transition-colors"
                >
                  {loadingSample === "multi" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Languages className="w-3 h-3" />}
                  Multi-audio MKV (Tamil/Hindi/Telugu)
                </button>
              )}
              <span className="w-full sm:w-auto sm:ml-auto text-[11.5px] text-[#94a3b8]">
                100% browser private · No watermark
              </span>
            </div>
          </div>

          {genError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 flex items-center justify-between gap-3">
              <span>{genError}</span>
              <button type="button" onClick={() => setGenError("")} className="text-rose-500 hover:text-rose-700">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Saved Videos Grid (Screenshot 1) */}
          {loadingProjects ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="space-y-2.5 animate-pulse">
                  <div className="aspect-video rounded-2xl bg-[#f1f5f9]" />
                  <div className="h-4 w-2/3 rounded bg-[#f1f5f9]" />
                </div>
              ))}
            </div>
          ) : projects.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {projects.map((p) => (
                <div key={p.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => openSavedProject(p)}
                    className="w-full text-left space-y-2.5 focus:outline-none"
                  >
                    <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-[#0a0a0a] border border-[#e5e7eb] shadow-sm transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md">
                      {p.thumbnailDataUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.thumbnailDataUrl}
                          alt={p.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/50">
                          <Film className="w-8 h-8" />
                        </div>
                      )}
                      <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-black/75 text-white text-[10.5px] font-semibold">
                          {p.segs.length} {p.segs.length === 1 ? "clip" : "shorts"}
                        </span>
                        {p.detectedLanguage && (
                          <span className="px-2 py-0.5 rounded-md bg-white/90 text-[#0f172a] text-[10.5px] font-semibold">
                            {getLanguageLabel(p.detectedLanguage).split(" ")[0]}
                          </span>
                        )}
                      </div>
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/75 text-white font-mono text-[10.5px]">
                        {formatTime(p.duration)}
                      </span>
                    </div>
                    <div className="px-0.5">
                      <div className="text-[14px] font-medium text-[#0f172a] truncate" title={p.fileName}>
                        {p.fileName}
                      </div>
                      <div className="text-[12px] text-[#64748b] mt-0.5">
                        {p.config.aspect} · {p.config.moments === "continuous" ? "Full Video (0s miss)" : "Auto Viral Cuts"}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const ok = await appConfirm("Remove this project from your saved videos list? You can always re-upload the video later.", {
                        title: "Delete saved video?",
                        itemName: p.fileName || p.name,
                        confirmLabel: "Remove",
                        cancelLabel: "Keep it",
                        tone: "danger",
                      });
                      if (!ok) return;
                      await deleteProject(p.id);
                      refreshProjects();
                    }}
                    title="Delete saved project"
                    aria-label="Delete saved project"
                    className="opacity-95 sm:opacity-0 sm:group-hover:opacity-100 absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center transition-all"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {/* Klap promo: shown on the site and inside UTubeFlow alike. */}
          <div className="rounded-2xl border border-[#e5e7eb] bg-[#f8fafc] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0f172a]">
                  <Sparkles className="w-3.5 h-3.5" />
                  Cloud AI Pro Option
                </div>
                <h2 className="font-display text-[15px] font-bold text-[#0f172a]">
                  Need even more accurate AI video cutting &amp; captions?
                </h2>
                <p className="text-[12.5px] text-[#64748b] leading-relaxed">
                  Try <strong className="text-[#0f172a]">Klap.app</strong> for cloud-powered viral Shorts, studio-grade multi-language captions &amp; dynamic speaker tracking.
                </p>
              </div>
              <a
                href={KLAP_AFFILIATE_URL}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="h-10 px-4 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                Try Klap.app <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
        </div>
      )}

      {/* ==================== VIEW 2: SHORTS RESULTS PAGE (Screenshot 6) ==================== */}
      {view === "results" && activeProject && (
        <div className="max-w-5xl mx-auto w-full px-3.5 sm:px-6 py-5 sm:py-10 space-y-5 sm:space-y-6">
          {/* Breadcrumb */}
          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] sm:text-[13px] text-[#64748b]">
            <button
              type="button"
              onClick={() => setView("videos")}
              className="hover:text-[#0f172a] font-medium inline-flex items-center gap-1 shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Videos
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-[#94a3b8] shrink-0" />
            <span className="truncate max-w-[55vw] sm:max-w-[420px] text-[#374151]" title={activeProject.fileName}>
              {activeProject.fileName}
            </span>
            <span className="font-mono text-[#64748b] shrink-0">({formatTime(activeProject.duration)})</span>
            {activeProject.detectedLanguage && (
              <span className="px-2 py-0.5 rounded-full bg-[#f1f5f9] text-[#0f172a] text-[11px] font-semibold">
                {getLanguageLabel(activeProject.detectedLanguage)}
              </span>
            )}
          </div>

          {/* Title + Actions Header (Screenshot 6) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[#0f172a]">
                {activeProject.config.mode === "shorts" ? "Shorts" : "Video"}
              </h1>
              <span className="text-xl sm:text-2xl font-normal text-[#94a3b8] tabular-nums">
                {activeProject.segs.length}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={addCustomShortSeg}
                className="h-9 px-3 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#0f172a] text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add cut
              </button>

              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="h-9 px-3.5 rounded-xl bg-[#f3f4f6] hover:bg-[#e5e7eb] text-[#0f172a] text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Re-generate
              </button>

              <button
                type="button"
                disabled={!!batchWorking}
                onClick={() => handleBatchAction("zip")}
                className="h-9 px-3.5 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#0f172a] text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
              >
                {batchWorking === "zip" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderArchive className="w-3.5 h-3.5" />}
                Download ZIP
              </button>

              <button
                type="button"
                disabled={!!batchWorking}
                onClick={() => handleBatchAction("utubeflow")}
                className="h-9 px-3.5 sm:px-4 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {batchWorking === "utubeflow" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5 shrink-0" />}
                Schedule · UTubeFlow
              </button>
            </div>
          </div>

          {/* Batch progress or UTubeFlow confirmation banner */}
          {batchWorking && (
            <div className="rounded-2xl border border-[#e5e7eb] bg-[#f8fafc] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#0f172a]">
                <span>{batchStatus}</span>
                <span className="font-mono">{batchPct}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#e2e8f0] overflow-hidden">
                <div
                  className="h-full bg-[#0f172a] transition-all duration-300"
                  style={{ width: `${Math.max(4, batchPct)}%` }}
                />
              </div>
            </div>
          )}

          {aiNotice && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>{aiNotice}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100"
                >
                  Retry Voice AI
                </button>
                <a
                  href={KLAP_AFFILIATE_URL}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="px-2.5 py-1 rounded-lg bg-[#0f172a] text-white font-semibold hover:bg-[#1e293b] inline-flex items-center gap-1"
                >
                  Try Klap.app <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {!klapBannerClosed && (
            <div className="rounded-2xl border border-[#e5e7eb] bg-[#f8fafc] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[12.5px] text-[#334155]">
                <strong className="text-[#0f172a]">Want studio cloud AI accuracy?</strong>{" "}
                For ultra-accurate viral AI cuts &amp; animated captions on tough audio, try{" "}
                <strong className="text-[#0f172a]">Klap.app</strong>.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={KLAP_AFFILIATE_URL}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="h-8 px-3 rounded-lg bg-[#0f172a] hover:bg-[#1e293b] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  Try Klap.app <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setKlapBannerClosed(true)}
                  aria-label="Dismiss Klap suggestion"
                  className="w-7 h-7 rounded-lg text-[#64748b] hover:bg-[#e2e8f0] hover:text-[#0f172a] flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {utubeNote && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
              <CircleCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{utubeNote}</span>
            </div>
          )}

          {/* Horizontal Clip Indicator Bar (Screenshot 6) */}
          {activeProject.segs.length > 1 && (
            <div className="grid gap-1 sm:gap-2 py-1" style={{ gridTemplateColumns: `repeat(${activeProject.segs.length}, minmax(0, 1fr))` }}>
              {activeProject.segs.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveSegIdx(idx);
                    cardRefs.current[s.id]?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                  title={`#${idx + 1} ${s.title || ""} (${formatTime(s.end - s.start)})`}
                  className={`h-1.5 rounded-full transition-colors ${
                    activeSegIdx === idx ? "bg-[#0f172a]" : "bg-[#e2e8f0] hover:bg-[#94a3b8]"
                  }`}
                />
              ))}
            </div>
          )}

          {/* Vertical Line of Generated Shorts (Screenshot 6) */}
          <div className="divide-y divide-[#f1f5f9]">
            {activeProject.segs.map((seg, idx) => {
              const rank = idx + 1;
              const clipDur = Math.max(0.5, seg.end - seg.start);
              const clipCues = activeProject.cues.filter(
                (c) => c.end > seg.start + 0.05 && c.start < seg.end - 0.05,
              );
              const transcriptText = clipCues.map((c) => c.text.trim()).join(" ");
              const isExportingThis = exportingClipId === seg.id;
              const cachedExport = clipExports[seg.id];

              return (
                <div
                  key={seg.id}
                  ref={(el) => {
                    cardRefs.current[seg.id] = el;
                  }}
                  onMouseEnter={() => setActiveSegIdx(idx)}
                  className="py-6 sm:py-8 first:pt-2 grid grid-cols-1 md:grid-cols-[265px_1fr] gap-5 lg:gap-10 items-start"
                >
                  {/* Left: 9:16 Live Preview + Frame Style Controls + Direct Download & Post to YouTube */}
                  <div className="w-full max-w-[300px] sm:max-w-[265px] mx-auto md:mx-0 space-y-2.5 min-w-0">
                    {(() => {
                      const segFrame = resolveSegFrame(activeProject, seg);
                      const frameOpen = frameEditorSegId === seg.id;
                      return (
                        <>
                          <ShortPreviewPlayer
                            videoUrl={activeVideoUrl}
                            langAudioUrl={langAudioUrl}
                            videoWidth={activeProject.width}
                            videoHeight={activeProject.height}
                            seg={seg}
                            partNo={rank}
                            cues={activeProject.cues}
                            captionStyle={{
                              ...activeProject.config.captionStyle,
                              enabled: activeProject.config.captionsEnabled,
                            }}
                            aspect={activeProject.config.aspect}
                            frame={segFrame}
                            introTitle={activeProject.config.introTitle}
                            favorite={seg.favorite}
                            onToggleFavorite={() => toggleSegFavorite(seg.id)}
                            onCycleFrameFit={() => cycleSegFrameFit(seg)}
                          />

                          {/* Quick 1-click Frame Style Strip (Auto Fill / Center+Blur / Black Bars / Color / Adjust) */}
                          {activeProject.config.aspect !== "original" && (
                            <div className="space-y-2">
                              <div className="flex items-center gap-1">
                                {(
                                  [
                                    ["fill", "Fill"],
                                    ["blur", "Blur"],
                                    ["black", "Black"],
                                    ["color", "Color"],
                                  ] as const
                                ).map(([key, lbl]) => {
                                  const isActive =
                                    key === "fill"
                                      ? segFrame.fit === "fill"
                                      : key === "blur"
                                        ? segFrame.fit === "blur"
                                        : key === "black"
                                          ? segFrame.fit === "color" && segFrame.bgColor.toLowerCase() === "#000000"
                                          : segFrame.fit === "color" && segFrame.bgColor.toLowerCase() !== "#000000";
                                  return (
                                    <button
                                      key={key}
                                      type="button"
                                      onClick={() => {
                                        if (key === "fill") updateSegFrame(seg.id, { fit: "fill" });
                                        else if (key === "blur") updateSegFrame(seg.id, { fit: "blur" });
                                        else if (key === "black") updateSegFrame(seg.id, { fit: "color", bgColor: "#000000" });
                                        else {
                                          updateSegFrame(seg.id, {
                                            fit: "color",
                                            bgColor: segFrame.bgColor.toLowerCase() === "#000000" ? "#1e293b" : segFrame.bgColor,
                                          });
                                          setFrameEditorSegId(seg.id);
                                        }
                                      }}
                                      className={`flex-1 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                                        isActive
                                          ? "bg-[#0f172a] text-white border-[#0f172a]"
                                          : "bg-[#f8fafc] text-[#475569] border-[#e5e7eb] hover:bg-[#f1f5f9]"
                                      }`}
                                    >
                                      {lbl}
                                    </button>
                                  );
                                })}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setProToolsSegId(null);
                                    setFrameEditorSegId((cur) => (cur === seg.id ? null : seg.id));
                                  }}
                                  title="Adjust frame zoom, pan, blur, or bar color"
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border inline-flex items-center gap-1 transition-colors ${
                                    frameOpen
                                      ? "bg-[#e2e8f0] text-[#0f172a] border-[#cbd5e1]"
                                      : "bg-white text-[#475569] border-[#e5e7eb] hover:bg-[#f8fafc]"
                                  }`}
                                >
                                  <SlidersHorizontal className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFrameEditorSegId(null);
                                    setProToolsSegId((cur) => (cur === seg.id ? null : seg.id));
                                  }}
                                  title="Trim cut times, speed, color look & fade right here"
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border inline-flex items-center gap-1 transition-colors ${
                                    proToolsSegId === seg.id
                                      ? "bg-[#0f172a] text-white border-[#0f172a]"
                                      : "bg-white text-[#0f172a] border-[#e5e7eb] hover:bg-[#f8fafc]"
                                  }`}
                                >
                                  <Scissors className="w-3 h-3" />
                                  Trim/Pro
                                </button>
                              </div>

                              {frameOpen && (
                                <div className="rounded-xl border border-[#e5e7eb] bg-[#f8fafc] p-2.5 space-y-2 text-[11px]">
                                  {segFrame.fit === "fill" && (
                                    <>
                                      <div className="space-y-1">
                                        <div className="flex justify-between text-[#475569]">
                                          <span>Zoom</span>
                                          <span className="font-mono font-semibold text-[#0f172a]">{segFrame.zoom.toFixed(2)}×</span>
                                        </div>
                                        <input
                                          type="range"
                                          min={1}
                                          max={2.5}
                                          step={0.05}
                                          value={segFrame.zoom}
                                          onChange={(e) => updateSegFrame(seg.id, { zoom: Number(e.target.value) })}
                                          className="w-full"
                                        />
                                      </div>

                                      <div className="space-y-1">
                                        <div className="flex justify-between text-[#475569]">
                                          <span>Left / Right</span>
                                          <span className="font-mono font-semibold text-[#0f172a]">{Math.round(segFrame.panX * 100)}%</span>
                                        </div>
                                        <input
                                          type="range"
                                          min={-100}
                                          max={100}
                                          step={5}
                                          value={Math.round(segFrame.panX * 100)}
                                          onChange={(e) => updateSegFrame(seg.id, { panX: Number(e.target.value) / 100 })}
                                          className="w-full"
                                        />
                                      </div>

                                      <div className="space-y-1">
                                        <div className="flex justify-between text-[#475569]">
                                          <span>Up / Down</span>
                                          <span className="font-mono font-semibold text-[#0f172a]">{Math.round(segFrame.panY * 100)}%</span>
                                        </div>
                                        <input
                                          type="range"
                                          min={-100}
                                          max={100}
                                          step={5}
                                          value={Math.round(segFrame.panY * 100)}
                                          onChange={(e) => updateSegFrame(seg.id, { panY: Number(e.target.value) / 100 })}
                                          className="w-full"
                                        />
                                      </div>

                                      <button
                                        type="button"
                                        disabled={autoFocusingId === seg.id}
                                        onClick={() => autoCenterSpeakerForSeg(seg)}
                                        className="w-full h-7 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f1f5f9] text-[#0f172a] font-semibold inline-flex items-center justify-center gap-1.5"
                                      >
                                        {autoFocusingId === seg.id ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <ScanFace className="w-3 h-3" />
                                        )}
                                        Auto-center speaker
                                      </button>
                                    </>
                                  )}

                                  {segFrame.fit === "blur" && (
                                    <div className="space-y-1">
                                      <div className="flex justify-between text-[#475569]">
                                        <span>Top/Bottom Blur</span>
                                        <span className="font-mono font-semibold text-[#0f172a]">{segFrame.blur}px</span>
                                      </div>
                                      <input
                                        type="range"
                                        min={5}
                                        max={60}
                                        step={1}
                                        value={segFrame.blur}
                                        onChange={(e) => updateSegFrame(seg.id, { blur: Number(e.target.value) })}
                                        className="w-full"
                                      />
                                    </div>
                                  )}

                                  {segFrame.fit === "color" && (
                                    <div className="space-y-1.5">
                                      <span className="block text-[#475569] font-medium">Top/Bottom Bar Color</span>
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        {["#000000", "#0f172a", "#1e293b", "#ffffff", "#450a0a", "#172554"].map((col) => (
                                          <button
                                            key={col}
                                            type="button"
                                            onClick={() => updateSegFrame(seg.id, { bgColor: col })}
                                            className={`w-6 h-6 rounded-md border ${
                                              segFrame.bgColor.toLowerCase() === col
                                                ? "ring-2 ring-[#0f172a]"
                                                : "border-[#cbd5e1]"
                                            }`}
                                            style={{ backgroundColor: col }}
                                            aria-label={`Color ${col}`}
                                          />
                                        ))}
                                        <label
                                          title="Pick custom color"
                                          className="relative w-6 h-6 rounded-md border border-[#cbd5e1] overflow-hidden cursor-pointer flex items-center justify-center bg-white text-[10px] font-bold text-[#0f172a]"
                                        >
                                          +
                                          <input
                                            type="color"
                                            value={segFrame.bgColor}
                                            onChange={(e) => updateSegFrame(seg.id, { bgColor: e.target.value })}
                                            className="absolute -inset-2 w-10 h-10 opacity-0 cursor-pointer"
                                          />
                                        </label>
                                      </div>
                                    </div>
                                  )}

                                    {activeProject.segs.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => applyFrameToAllShorts(seg)}
                                        className="w-full h-7 rounded-lg bg-[#0f172a] hover:bg-[#1e293b] text-white font-semibold text-[10.5px]"
                                      >
                                        Apply frame to all {activeProject.segs.length} Shorts
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Pro Inline Cut Trim + Speed + Video Polish (No Editor Needed) */}
                            {proToolsSegId === seg.id && (
                              <div className="rounded-xl border border-[#e5e7eb] bg-[#f8fafc] p-2.5 space-y-2.5 text-[11px]">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-[#0f172a]">Cut Trim ({formatTime(clipDur)})</span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={clipDur < 6}
                                      onClick={() => splitSegInTwo(seg)}
                                      className="px-2 py-0.5 rounded-md border border-[#e5e7eb] bg-white hover:bg-[#f1f5f9] text-[#0f172a] font-semibold text-[10px] disabled:opacity-40"
                                    >
                                      Split in 2
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => duplicateSeg(seg)}
                                      className="px-2 py-0.5 rounded-md border border-[#e5e7eb] bg-white hover:bg-[#f1f5f9] text-[#0f172a] font-semibold text-[10px]"
                                    >
                                      Duplicate
                                    </button>
                                  </div>
                                </div>

                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-[#475569]">
                                    <span>Start: <strong className="font-mono text-[#0f172a]">{formatTime(seg.start)}</strong></span>
                                    <div className="flex items-center gap-1">
                                      <button type="button" onClick={() => updateSegRange(seg.id, seg.start - 0.5, seg.end)} className="px-1.5 py-0.5 rounded border border-[#e5e7eb] bg-white text-[10px]">-0.5s</button>
                                      <button type="button" onClick={() => updateSegRange(seg.id, seg.start + 0.5, seg.end)} className="px-1.5 py-0.5 rounded border border-[#e5e7eb] bg-white text-[10px]">+0.5s</button>
                                    </div>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={Math.max(0.5, seg.end - 2)}
                                    step={0.5}
                                    value={seg.start}
                                    onChange={(e) => updateSegRange(seg.id, Number(e.target.value), seg.end)}
                                    className="w-full accent-[#0f172a]"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-[#475569]">
                                    <span>End: <strong className="font-mono text-[#0f172a]">{formatTime(seg.end)}</strong></span>
                                    <div className="flex items-center gap-1">
                                      <button type="button" onClick={() => updateSegRange(seg.id, seg.start, seg.end - 0.5)} className="px-1.5 py-0.5 rounded border border-[#e5e7eb] bg-white text-[10px]">-0.5s</button>
                                      <button type="button" onClick={() => updateSegRange(seg.id, seg.start, seg.end + 0.5)} className="px-1.5 py-0.5 rounded border border-[#e5e7eb] bg-white text-[10px]">+0.5s</button>
                                    </div>
                                  </div>
                                  <input
                                    type="range"
                                    min={Math.min(activeProject.duration, seg.start + 2)}
                                    max={Math.max(2, activeProject.duration)}
                                    step={0.5}
                                    value={seg.end}
                                    onChange={(e) => updateSegRange(seg.id, seg.start, Number(e.target.value))}
                                    className="w-full accent-[#0f172a]"
                                  />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#e2e8f0]">
                                  <span className="text-[#475569] font-semibold">Speed</span>
                                  <div className="flex items-center gap-1">
                                    {[1, 1.15, 1.25].map((sp) => (
                                      <button
                                        key={sp}
                                        type="button"
                                        onClick={() => updateSegPolish(seg.id, { speed: sp })}
                                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                          (seg.polish?.speed ?? 1) === sp
                                            ? "bg-[#0f172a] text-white border-[#0f172a]"
                                            : "bg-white text-[#475569] border-[#e5e7eb]"
                                        }`}
                                      >
                                        {sp}×
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[#475569] font-semibold">Look</span>
                                  <div className="flex flex-wrap items-center gap-1">
                                    {(
                                      [
                                        ["Clean", { look: "none", contrast: 100, saturation: 100 }],
                                        ["Vivid", { look: "none", contrast: 112, saturation: 122 }],
                                        ["Warm", { look: "sepia", contrast: 105, saturation: 105 }],
                                        ["B&W", { look: "mono", contrast: 110, saturation: 100 }],
                                      ] as Array<[string, { look: Look; contrast: number; saturation: number }]>
                                    ).map(([lbl, cfg]) => {
                                      const active =
                                        (seg.polish?.look ?? "none") === cfg.look &&
                                        (seg.polish?.contrast ?? 100) === cfg.contrast;
                                      return (
                                        <button
                                          key={lbl}
                                          type="button"
                                          onClick={() => updateSegPolish(seg.id, cfg)}
                                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                            active
                                              ? "bg-[#0f172a] text-white border-[#0f172a]"
                                              : "bg-white text-[#475569] border-[#e5e7eb]"
                                          }`}
                                        >
                                          {lbl}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => updateSegPolish(seg.id, { fade: !seg.polish?.fade })}
                                    className={`flex-1 py-1 rounded-lg border text-[10px] font-semibold ${
                                      seg.polish?.fade ? "bg-[#0f172a] text-white border-[#0f172a]" : "bg-white text-[#475569] border-[#e5e7eb]"
                                    }`}
                                  >
                                    {seg.polish?.fade ? "Fade On ✓" : "Smooth Fade"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSegPolish(seg.id, { volume: (seg.polish?.volume ?? 100) > 105 ? 100 : 135 })
                                    }
                                    className={`flex-1 py-1 rounded-lg border text-[10px] font-semibold ${
                                      (seg.polish?.volume ?? 100) > 105
                                        ? "bg-[#0f172a] text-white border-[#0f172a]"
                                        : "bg-white text-[#475569] border-[#e5e7eb]"
                                    }`}
                                  >
                                    {(seg.polish?.volume ?? 100) > 105 ? "Voice Boost ✓" : "Boost Audio"}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Live Pro Caption Studio (Preset, Font, Position, Size, Wrap & Colors) */}
                            {activeProject.config.captionsEnabled && (
                              <div className="rounded-xl border border-[#e5e7eb] bg-[#f8fafc] px-2.5 py-2 space-y-2 text-[10.5px]">
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="font-semibold text-[#475569]">Caption size</span>
                                  <div className="flex items-center gap-0.5 rounded-lg bg-white border border-[#e5e7eb] p-0.5">
                                    {(
                                      [
                                        ["S", 2.8],
                                        ["M", 3.8],
                                        ["L", 4.8],
                                      ] as const
                                    ).map(([lbl, sz]) => {
                                      const active = Math.abs(activeProject.config.captionStyle.size - sz) < 0.35;
                                      return (
                                        <button
                                          key={lbl}
                                          type="button"
                                          onClick={() => updateProjectCaptionStyle({ size: sz })}
                                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold transition-colors ${
                                            active ? "bg-[#0f172a] text-white" : "text-[#475569] hover:bg-[#f1f5f9]"
                                          }`}
                                        >
                                          {lbl}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <span className="font-mono text-[#64748b]">
                                    {activeProject.config.captionStyle.size.toFixed(1)}%
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="range"
                                    min={2.0}
                                    max={6.0}
                                    step={0.2}
                                    value={activeProject.config.captionStyle.size}
                                    aria-label="Caption font size"
                                    onChange={(e) => updateProjectCaptionStyle({ size: Number(e.target.value) })}
                                    className="flex-1 accent-[#0f172a]"
                                  />
                                  <div className="flex items-center gap-0.5 rounded-lg bg-white border border-[#e5e7eb] p-0.5 shrink-0">
                                    {([2, 3, 4] as const).map((w) => (
                                      <button
                                        key={w}
                                        type="button"
                                        title={`Auto-wrap ${w} words per line`}
                                        onClick={() => updateProjectCaptionStyle({ maxWordsPerLine: w })}
                                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold transition-colors ${
                                          activeProject.config.captionStyle.maxWordsPerLine === w
                                            ? "bg-[#0f172a] text-white"
                                            : "text-[#475569] hover:bg-[#f1f5f9]"
                                        }`}
                                      >
                                        {w}w
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                {/* Style + Font + Position row */}
                                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#e2e8f0]">
                                  <select
                                    aria-label="Caption preset style"
                                    value={activeProject.config.captionStyle.preset}
                                    onChange={(e) => {
                                      const found = CAPTION_PRESETS.find((p) => p.id === e.target.value);
                                      if (found) {
                                        updateProjectCaptionStyle({
                                          ...found.patch,
                                          size: activeProject.config.captionStyle.size,
                                          maxWordsPerLine: activeProject.config.captionStyle.maxWordsPerLine,
                                          enabled: true,
                                        });
                                      }
                                    }}
                                    className="w-full rounded-lg border border-[#e5e7eb] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#0f172a] outline-none"
                                  >
                                    {CAPTION_PRESETS.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.label}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    aria-label="Caption font"
                                    value={activeProject.config.captionStyle.font}
                                    onChange={(e) => updateProjectCaptionStyle({ font: e.target.value as CaptionFontId })}
                                    className="w-full rounded-lg border border-[#e5e7eb] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#0f172a] outline-none"
                                  >
                                    {CAPTION_FONTS.map((f) => (
                                      <option key={f.id} value={f.id}>
                                        {f.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-0.5 rounded-lg bg-white border border-[#e5e7eb] p-0.5">
                                    {(
                                      [
                                        ["Top", 0.22],
                                        ["Mid", 0.52],
                                        ["Bot", 0.78],
                                      ] as const
                                    ).map(([lbl, yPos]) => (
                                      <button
                                        key={lbl}
                                        type="button"
                                        onClick={() => updateProjectCaptionStyle({ y: yPos })}
                                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold ${
                                          Math.abs(activeProject.config.captionStyle.y - yPos) < 0.1
                                            ? "bg-[#0f172a] text-white"
                                            : "text-[#475569] hover:bg-[#f1f5f9]"
                                        }`}
                                      >
                                        {lbl}
                                      </button>
                                    ))}
                                  </div>

                                  <div className="flex items-center gap-1">
                                    {["#facc15", "#ffffff", "#34d399", "#fb7185", "#38bdf8"].map((c) => (
                                      <button
                                        key={c}
                                        type="button"
                                        aria-label={`Highlight ${c}`}
                                        onClick={() => updateProjectCaptionStyle({ highlightColor: c })}
                                        className={`w-4 h-4 rounded-full border ${
                                          activeProject.config.captionStyle.highlightColor.toLowerCase() === c
                                            ? "ring-2 ring-[#0f172a]"
                                            : "border-[#cbd5e1]"
                                        }`}
                                        style={{ backgroundColor: c }}
                                      />
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                          </>
                      );
                    })()}

                    {/* Individual Download + Post to YouTube buttons */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isExportingThis}
                        onClick={() => handleDownloadShort(seg, rank)}
                        className="h-9 px-3 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#0f172a] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                      >
                        {isExportingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {isExportingThis ? `${exportingClipPct}%` : cachedExport ? "Download" : "Download"}
                      </button>

                      <button
                        type="button"
                        disabled={isExportingThis}
                        onClick={() => handlePostShortToYouTube(seg, rank)}
                        className="h-9 px-3 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Post YouTube
                      </button>
                    </div>
                  </div>

                  {/* Right: Title + 3-Dot Menu + Virality Score Analysis + Transcript */}
                  <div className="min-w-0 space-y-5">
                    {/* Title + 3-dot action menu */}
                    <div className="flex items-start justify-between gap-3">
                      {editingTitleId === seg.id ? (
                        <input
                          autoFocus
                          value={seg.title ?? ""}
                          onChange={(e) => updateSegTitle(seg.id, e.target.value)}
                          onBlur={() => setEditingTitleId(null)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") setEditingTitleId(null);
                          }}
                          className="w-full font-display text-xl font-bold text-[#0f172a] border-b-2 border-[#0f172a] outline-none pb-1"
                        />
                      ) : (
                        <h2 className="font-display text-[18px] sm:text-[22px] font-bold text-[#0f172a] leading-snug break-words">
                          {seg.title?.trim() || `Short #${rank}`}{" "}
                          <span className="font-normal text-[#64748b] tabular-nums">
                            ({formatTime(clipDur)})
                          </span>
                        </h2>
                      )}

                      {/* 3-Dot Menu per Short */}
                      <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setOpenMenuId((cur) => (cur === seg.id ? null : seg.id))}
                          aria-label={`More actions for Short ${rank}`}
                          className="w-9 h-9 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#475569] hover:text-[#0f172a] flex items-center justify-center transition-colors"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openMenuId === seg.id && (
                          <div className="absolute right-0 top-11 z-40 w-52 rounded-2xl bg-white border border-[#e5e7eb] shadow-[0_16px_40px_-10px_rgba(15,23,42,0.2)] p-1.5 text-left">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                openInStudioEditor(seg.id);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-semibold text-[#0f172a] hover:bg-[#f1f5f9] transition-colors"
                            >
                              <Scissors className="w-3.5 h-3.5 text-[#0f172a]" />
                              Edit this Short
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setEditingTitleId(seg.id);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium text-[#374151] hover:bg-[#f8fafc] transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#64748b]" />
                              Rename title
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                handleDownloadShort(seg, rank);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium text-[#374151] hover:bg-[#f8fafc] transition-colors"
                            >
                              <Download className="w-3.5 h-3.5 text-[#64748b]" />
                              Download MP4
                            </button>
                            {clipCues.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  saveAs(
                                    new Blob([exportSrt(clipCues)], { type: "text/plain;charset=utf-8" }),
                                    `${safeSlug(activeProject.fileName)}_Short_${rank}.srt`,
                                  );
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium text-[#374151] hover:bg-[#f8fafc] transition-colors"
                              >
                                <Download className="w-3.5 h-3.5 text-[#64748b]" />
                                Download .SRT
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                handlePostShortToYouTube(seg, rank);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium text-[#374151] hover:bg-[#f8fafc] transition-colors"
                            >
                              <Send className="w-3.5 h-3.5 text-[#64748b]" />
                              Post to YouTube
                            </button>
                            {activeProject.segs.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  removeShortSeg(seg.id);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remove Short
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Virality Score Card */}
                    <div className="rounded-2xl bg-[#f3f5f9] p-4 sm:p-5 space-y-2">
                      <div className="text-[14px] font-bold text-[#0f172a]">
                        #{rank} Virality score ({seg.viralScore ?? 80}/100)
                      </div>
                      <p className="text-[13.5px] leading-relaxed text-[#475569]">
                        {seg.viralAnalysis || seg.viralReason || "Selected based on vocal energy, clear speech hook, and pacing."}
                      </p>
                      <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#64748b]">
                        <span>
                          {formatTime(seg.start)} → {formatTime(seg.end)}
                        </span>
                        {cachedExport && (
                          <span className="text-emerald-700 font-sans font-semibold">
                            · Rendered MP4 ({formatBytes(cachedExport.blob.size)})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* YouTube Description (Auto-Filled & Editable) */}
                    <div className="rounded-2xl border border-[#e5e7eb] bg-white p-3.5 sm:p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-bold text-[#0f172a]">Description (Ready for YouTube)</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(seg.description ?? "");
                            setCopiedId(`desc_${seg.id}`);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#64748b] hover:text-[#0f172a] hover:bg-[#f3f4f6] inline-flex items-center gap-1"
                        >
                          {copiedId === `desc_${seg.id}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          {copiedId === `desc_${seg.id}` ? "Copied" : "Copy description"}
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={seg.description ?? ""}
                        onChange={(e) => updateSegDescription(seg.id, e.target.value)}
                        className="w-full rounded-xl border border-[#e5e7eb] bg-[#f8fafc] px-3 py-2 text-[12.5px] leading-relaxed text-[#334155] outline-none focus:border-[#0f172a] resize-y"
                        aria-label={`Description for Short ${rank}`}
                      />
                    </div>

                    {/* Transcript / Editable Lyrics Section */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[14px] font-bold text-[#0f172a]">Transcript / Lyrics</h3>
                        <div className="flex flex-wrap items-center gap-1">
                          {clipCues.length > 0 && (
                            <>
                              <button
                                type="button"
                                title="Show captions 0.3s earlier"
                                onClick={() => nudgeSegCues(seg, -0.3)}
                                className="px-2 py-1 rounded-lg text-[10.5px] font-mono font-semibold text-[#475569] bg-[#f8fafc] border border-[#e5e7eb] hover:bg-[#f1f5f9]"
                              >
                                -0.3s
                              </button>
                              <button
                                type="button"
                                title="Show captions 0.3s later"
                                onClick={() => nudgeSegCues(seg, 0.3)}
                                className="px-2 py-1 rounded-lg text-[10.5px] font-mono font-semibold text-[#475569] bg-[#f8fafc] border border-[#e5e7eb] hover:bg-[#f1f5f9]"
                              >
                                +0.3s
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (editingLyricsId === seg.id) {
                                setEditingLyricsId(null);
                              } else {
                                setLyricsDraft(transcriptText);
                                setEditingLyricsId(seg.id);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#0f172a] bg-[#f1f5f9] hover:bg-[#e2e8f0] inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3" />
                            {editingLyricsId === seg.id ? "Cancel" : "Edit lyrics"}
                          </button>
                          {transcriptText && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(transcriptText);
                                setCopiedId(seg.id);
                                setTimeout(() => setCopiedId(null), 1500);
                              }}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#64748b] hover:text-[#0f172a] hover:bg-[#f3f4f6] inline-flex items-center gap-1"
                            >
                              {copiedId === seg.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                              {copiedId === seg.id ? "Copied" : "Copy"}
                            </button>
                          )}
                        </div>
                      </div>

                      {editingLyricsId === seg.id ? (
                        <div className="space-y-2">
                          <textarea
                            rows={4}
                            value={lyricsDraft}
                            onChange={(e) => setLyricsDraft(e.target.value)}
                            placeholder="Type or paste the exact Tamil/English lyrics for this Short…"
                            className="w-full rounded-xl border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 text-[13.5px] leading-relaxed text-[#0f172a] outline-none focus:border-[#0f172a] resize-y"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => saveSegLyrics(seg, lyricsDraft)}
                              className="px-3 py-1.5 rounded-lg bg-[#0f172a] hover:bg-[#1e293b] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save &amp; Sync Captions
                            </button>
                          </div>
                        </div>
                      ) : transcriptText ? (
                        <p className="text-[13.5px] sm:text-[14px] leading-[1.7] text-[#334155] break-words">
                          {transcriptText}
                        </p>
                      ) : (
                        <p className="text-[13px] text-[#94a3b8] italic">
                          No spoken transcript detected in this segment — click Edit lyrics to add manually.
                        </p>
                      )}
                    </div>

                    {/* Auto-Generated Hashtags & Tags */}
                    {((seg.hashtags && seg.hashtags.length > 0) || (seg.tags && seg.tags.length > 0)) && (
                      <div className="rounded-2xl border border-[#e5e7eb] bg-white p-3.5 sm:p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-bold text-[#0f172a]">Auto Tags &amp; Hashtags</span>
                          <button
                            type="button"
                            onClick={() => {
                              const allText = `${(seg.hashtags ?? []).join(" ")}\nTags: ${(seg.tags ?? []).join(", ")}`.trim();
                              navigator.clipboard?.writeText(allText);
                              setCopiedId(`tags_${seg.id}`);
                              setTimeout(() => setCopiedId(null), 1500);
                            }}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#64748b] hover:text-[#0f172a] hover:bg-[#f3f4f6] inline-flex items-center gap-1"
                          >
                            {copiedId === `tags_${seg.id}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            {copiedId === `tags_${seg.id}` ? "Copied" : "Copy tags"}
                          </button>
                        </div>

                        {seg.hashtags && seg.hashtags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {seg.hashtags.map((ht) => (
                              <span
                                key={ht}
                                className="px-2.5 py-1 rounded-full bg-[#f8fafc] border border-[#e5e7eb] text-[11.5px] font-semibold text-[#0f172a]"
                              >
                                {ht}
                              </span>
                            ))}
                          </div>
                        )}

                        {seg.tags && seg.tags.length > 0 && (
                          <div className="text-[11.5px] text-[#64748b] leading-relaxed">
                            <span className="font-semibold text-[#475569]">YouTube tags: </span>
                            {seg.tags.join(", ")}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== CREATE SHORTS MODAL ==================== */}
      {(stagedFile || activeFile) && (stagedMeta || activeProject) && (
        <CreateShortsModal
          open={modalOpen}
          file={(stagedFile || activeFile)!}
          duration={stagedMeta?.duration ?? activeProject?.duration ?? 0}
          thumbnailUrl={stagedMeta?.thumbnailUrl ?? activeProject?.thumbnailDataUrl ?? ""}
          tracks={stagedMeta?.tracks ?? activeProject?.tracks ?? []}
          initialConfig={activeProject?.config}
          onClose={() => setModalOpen(false)}
          onGenerate={runGeneration}
        />
      )}

      {/* ==================== UTUBEFLOW FREE UPLOAD SUGGESTION POPUP ==================== */}
      {utubeSuggestOpen &&
        activeProject &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[96] flex items-center justify-center bg-black/35 backdrop-blur-[3px] p-4 animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-label="Free YouTube upload with UTubeFlow"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setUtubeSuggestOpen(false);
            }}
          >
            <div className="w-full max-w-md rounded-3xl bg-white border border-[#e5e7eb] shadow-[0_28px_70px_-16px_rgba(15,23,42,0.28)] p-6 space-y-4 text-[#0f172a] animate-scale-in">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-10 h-10 rounded-2xl bg-[#0f172a] text-white flex items-center justify-center shrink-0">
                    <CalendarClock className="w-5 h-5" />
                  </span>
                  <div>
                    <span className="inline-block text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
                      Free Upload &amp; Scheduler
                    </span>
                    <h3 className="font-display text-lg font-bold mt-1 leading-snug">
                      Post {activeProject.segs.length} Short{activeProject.segs.length === 1 ? "" : "s"} to YouTube for Free
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUtubeSuggestOpen(false)}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748b] hover:bg-[#f3f4f6]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-[13.5px] leading-relaxed text-[#475569]">
                Your Shorts are ready with clean titles, descriptions, transcripts, tags, and hashtags. Connect{" "}
                <strong className="text-[#0f172a]">UTubeFlow</strong> to bulk-upload and auto-schedule them to your
                YouTube channel for free — no manual uploading needed.
              </p>

              <div className="rounded-2xl bg-[#f8fafc] border border-[#e5e7eb] p-3.5 space-y-1.5 text-xs text-[#334155]">
                <div className="flex items-center gap-2">
                  <CircleCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{activeProject.segs.length} Shorts ready with titles &amp; descriptions</span>
                </div>
                <div className="flex items-center gap-2">
                  <CircleCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Auto-generated tags &amp; hashtags included</span>
                </div>
                <div className="flex items-center gap-2">
                  <CircleCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>100% free YouTube upload &amp; daily schedule</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setUtubeSuggestOpen(false);
                    handleBatchAction("utubeflow");
                  }}
                  className="w-full sm:w-auto sm:flex-1 min-h-[42px] h-10 px-4 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>Send to UTubeFlow (Free)</span>
                </button>
                <a
                  href={UTUBEFLOW_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto min-h-[42px] h-10 px-4 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#0f172a] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                >
                  <span>Open UTubeFlow</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>

              <div className="rounded-2xl border border-[#e5e7eb] bg-[#f8fafc] p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-[#0f172a]">Need higher cloud AI accuracy?</div>
                  <div className="text-[11px] text-[#64748b] leading-snug">
                    Try <strong className="text-[#0f172a]">Klap.app</strong> for studio-grade AI video cutting, songs &amp; viral captions.
                  </div>
                </div>
                <a
                  href={KLAP_AFFILIATE_URL}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="h-8 px-3 rounded-lg border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-[#0f172a] text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                >
                  Try Klap <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <button
                type="button"
                onClick={() => setUtubeSuggestOpen(false)}
                className="w-full text-center text-xs font-medium text-[#64748b] hover:text-[#0f172a] py-1"
              >
                Maybe later — review Shorts first
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* ==================== PROCESSING OVERLAY ==================== */}
      {generating &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[98] flex items-center justify-center bg-black/35 backdrop-blur-[3px] p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Generating shorts"
          >
            <div className="w-full max-w-md rounded-3xl bg-white border border-[#e5e7eb] shadow-2xl p-6 sm:p-7 space-y-5 text-[#0f172a]">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-[#f1f5f9] flex items-center justify-center shrink-0">
                  <Loader2 className="w-5 h-5 animate-spin text-[#0f172a]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-base font-bold">
                    {genMode === "captions"
                      ? "Adding captions to video…"
                      : genMode === "reframe"
                        ? "Reframing your video…"
                        : "Creating your shorts…"}
                  </div>
                  <div className="text-xs text-[#64748b] truncate mt-0.5">{genStep || "Processing…"}</div>
                </div>
                <span className="font-mono text-lg font-bold tabular-nums">{genProgress}%</span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-[#f1f5f9] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0f172a] transition-[width] duration-300 ease-out"
                  style={{ width: `${Math.max(3, genProgress)}%` }}
                />
              </div>

              <div className="rounded-2xl bg-[#f8fafc] border border-[#e5e7eb] p-1.5 grid grid-cols-4 gap-1.5">
                {[
                  { num: 1, label: "Audio", at: 18 },
                  { num: 2, label: "Voice AI", at: 84 },
                  { num: 3, label: genMode === "shorts" ? "Cuts" : "Video", at: 90 },
                  { num: 4, label: "Save", at: 100 },
                ].map((stage, idx, arr) => {
                  const prevAt = idx === 0 ? 0 : arr[idx - 1].at;
                  const done = genProgress >= stage.at;
                  const active = !done && genProgress >= prevAt;
                  return (
                    <div
                      key={stage.label}
                      className={`h-9 rounded-xl px-1.5 flex items-center justify-center gap-1.5 border text-[11px] font-semibold transition-all ${
                        done
                          ? "bg-[#0f172a] text-white border-[#0f172a] shadow-sm"
                          : active
                            ? "bg-white text-[#0f172a] border-[#cbd5e1] shadow-sm ring-1 ring-[#0f172a]/10"
                            : "bg-transparent text-[#94a3b8] border-transparent"
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full text-[9.5px] font-bold flex items-center justify-center shrink-0 ${
                          done
                            ? "bg-emerald-500 text-white"
                            : active
                              ? "bg-[#0f172a] text-white animate-pulse"
                              : "bg-[#e2e8f0] text-[#64748b]"
                        }`}
                      >
                        {done ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : stage.num}
                      </span>
                      <span className="truncate whitespace-nowrap">{stage.label}</span>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-1 text-xs text-[#64748b]">
                <span>Running privately in your browser</span>
                <button
                  type="button"
                  onClick={() => {
                    genCancelled.current = true;
                    cancelTranscribe();
                    setGenerating(false);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[#e5e7eb] text-[#374151] font-semibold hover:bg-[#f8fafc]"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {fullPage && <KlapHomePopup suppressed={embedded || generating || modalOpen || utubeSuggestOpen} />}
    </div>
  );
}
