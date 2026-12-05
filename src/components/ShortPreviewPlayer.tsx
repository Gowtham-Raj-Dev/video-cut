"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Heart, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { Aspect, EditState, Fit, Seg, defaultEdit, drawFrame, outputDims, srcToOut } from "@/lib/editor";
import { CaptionStyle, SubtitleCue } from "@/lib/subtitles";
import { formatTime } from "@/lib/formatters";

export interface ShortPreviewPlayerProps {
  videoUrl: string;
  langAudioUrl?: string;
  videoWidth: number;
  videoHeight: number;
  seg: Seg;
  partNo: number;
  cues: SubtitleCue[];
  captionStyle: CaptionStyle;
  aspect: Aspect;
  frame: {
    fit: Fit;
    bgColor: string;
    blur: number;
    zoom: number;
    panX: number;
    panY: number;
  };
  introTitle: boolean;
  favorite?: boolean;
  onToggleFavorite?: () => void;
  onCycleFrameFit?: () => void;
}

export function ShortPreviewPlayer({
  videoUrl,
  langAudioUrl,
  videoWidth,
  videoHeight,
  seg,
  partNo,
  cues,
  captionStyle,
  aspect,
  frame,
  introTitle,
  favorite,
  onToggleFavorite,
  onCycleFrameFit,
}: ShortPreviewPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const langRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);

  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [relTime, setRelTime] = useState(0);

  const clipDur = Math.max(0.5, seg.end - seg.start);

  const buildPreviewEdit = useCallback((): EditState => {
    const base = defaultEdit(seg.end);
    const p = seg.polish;
    return {
      ...base,
      segs: [seg],
      aspect,
      fit: aspect === "original" ? "fill" : frame.fit,
      bgColor: frame.bgColor,
      blur: frame.blur,
      zoom: frame.zoom,
      panX: frame.panX,
      panY: frame.panY,
      speed: p?.speed ?? 1,
      look: p?.look ?? "none",
      brightness: p?.brightness ?? 100,
      contrast: p?.contrast ?? 100,
      saturation: p?.saturation ?? 100,
      fadeIn: p?.fade ? 0.35 : 0,
      fadeOut: p?.fade ? 0.35 : 0,
      volume: p?.volume ?? 100,
      subtitles: cues,
      captionStyle,
      texts:
        introTitle && seg.title?.trim()
          ? [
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
                to: Math.min(3.2, clipDur * 0.45),
              },
            ]
          : [],
    };
  }, [seg, aspect, frame, cues, captionStyle, introTitle, clipDur]);

  const drawCurrent = useCallback(() => {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c || v.readyState < 2) return;
    const edit = buildPreviewEdit();
    const { W, H } = outputDims(edit, videoWidth || v.videoWidth || 1920, videoHeight || v.videoHeight || 1080, 420);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const tOut = srcToOut(edit, v.currentTime);
    drawFrame(ctx, v, videoWidth || v.videoWidth || 1920, videoHeight || v.videoHeight || 1080, W, H, edit, tOut, partNo);
    setReady(true);
  }, [buildPreviewEdit, videoWidth, videoHeight, partNo]);

  const stopLoop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const pause = useCallback(() => {
    videoRef.current?.pause();
    langRef.current?.pause();
    stopLoop();
    setPlaying(false);
    drawCurrent();
  }, [stopLoop, drawCurrent]);

  const tick = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.currentTime >= seg.end - 0.04) {
      v.currentTime = seg.start;
      if (langRef.current && langRef.current.src) langRef.current.currentTime = seg.start;
      pause();
      setRelTime(0);
      return;
    }
    setRelTime(Math.max(0, v.currentTime - seg.start));
    drawCurrent();
    if (!v.paused) {
      rafRef.current = requestAnimationFrame(tick);
    }
  }, [seg.start, seg.end, pause, drawCurrent]);

  const play = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.currentTime < seg.start || v.currentTime >= seg.end - 0.08) {
      v.currentTime = seg.start;
    }
    const rate = seg.polish?.speed ?? 1;
    v.playbackRate = rate;
    v.muted = muted || !!langAudioUrl;
    v.play()
      .then(() => {
        setPlaying(true);
        if (langRef.current && langRef.current.src) {
          langRef.current.currentTime = v.currentTime;
          langRef.current.playbackRate = rate;
          langRef.current.muted = muted;
          langRef.current.play().catch(() => {});
        }
        stopLoop();
        rafRef.current = requestAnimationFrame(tick);
      })
      .catch(() => {});
  }, [seg.start, seg.end, muted, langAudioUrl, stopLoop, tick]);

  const togglePlay = () => {
    if (playing) pause();
    else play();
  };

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    setReady(false);
    const seekInitial = () => {
      try {
        v.currentTime = Math.min(seg.start + 0.15, seg.end);
      } catch {}
    };
    if (v.readyState >= 1) seekInitial();
    else v.addEventListener("loadedmetadata", seekInitial, { once: true });
    return () => stopLoop();
  }, [videoUrl, seg.start, seg.end, stopLoop]);

  useEffect(() => {
    if (!playing) drawCurrent();
  }, [drawCurrent, playing]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted || !!langAudioUrl;
    if (langRef.current) langRef.current.muted = muted;
  }, [muted, langAudioUrl]);

  const aspectClass =
    aspect === "9:16"
      ? "aspect-[9/16]"
      : aspect === "1:1"
        ? "aspect-square"
        : aspect === "4:5"
          ? "aspect-[4/5]"
          : "aspect-video";

  const fitLabel =
    frame.fit === "blur"
      ? "Blur"
      : frame.fit === "color"
        ? frame.bgColor.toLowerCase() === "#000000"
          ? "Black"
          : "Color"
        : "Fill";

  return (
    <div className={`relative w-full ${aspectClass} rounded-2xl overflow-hidden bg-[#0a0a0a] border border-[#e5e7eb] shadow-sm select-none group`}>
      {videoUrl && (
        <video
          ref={videoRef}
          src={videoUrl}
          preload="auto"
          playsInline
          onLoadedData={drawCurrent}
          onCanPlay={drawCurrent}
          onSeeked={drawCurrent}
          className="fixed top-0 -left-[9999px] w-px h-px opacity-0 pointer-events-none"
          aria-hidden
        />
      )}
      {langAudioUrl && <audio ref={langRef} src={langAudioUrl} preload="auto" />}

      <canvas
        ref={canvasRef}
        onClick={togglePlay}
        className="w-full h-full object-contain cursor-pointer block"
      />

      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0f172a]/90">
          <div className="w-6 h-6 rounded-full border-2 border-white/25 border-t-white animate-spin" />
        </div>
      )}

      {/* Top overlay controls */}
      <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between pointer-events-none">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite?.();
          }}
          aria-label="Favorite short"
          className="pointer-events-auto w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-sm text-white flex items-center justify-center transition-colors"
        >
          <Heart className={`w-4 h-4 ${favorite ? "fill-rose-500 text-rose-500" : ""}`} />
        </button>

        {aspect !== "original" && onCycleFrameFit ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCycleFrameFit();
            }}
            title="Click to switch frame style (Auto Fill → Blur → Black → Color)"
            className="pointer-events-auto px-2.5 py-0.5 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-sm text-white font-mono text-[10px] font-medium transition-colors"
          >
            {aspect} · {fitLabel} · {formatTime(clipDur)}
          </button>
        ) : (
          <span className="px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-white font-mono text-[10px] font-medium">
            {aspect === "original" ? "Original" : aspect} · {formatTime(clipDur)}
          </span>
        )}
      </div>

      {/* Center play icon when paused */}
      {ready && !playing && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="Play clip"
          className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm text-white flex items-center justify-center transition-transform hover:scale-105"
        >
          <Play className="w-5 h-5 fill-white ml-0.5" />
        </button>
      )}

      {/* Bottom scrub + mute bar */}
      <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 pb-2 pt-6 flex items-center gap-2 opacity-95">
        <button
          type="button"
          onClick={togglePlay}
          className="text-white hover:opacity-80 p-0.5"
          aria-label={playing ? "Pause" : "Play"}
        >
          {playing ? <Pause className="w-3.5 h-3.5 fill-white" /> : <Play className="w-3.5 h-3.5 fill-white" />}
        </button>

        <input
          type="range"
          min={0}
          max={clipDur}
          step={0.05}
          value={Math.min(clipDur, relTime)}
          onChange={(e) => {
            const val = Number(e.target.value);
            setRelTime(val);
            if (videoRef.current) videoRef.current.currentTime = seg.start + val;
            if (langRef.current && langRef.current.src) langRef.current.currentTime = seg.start + val;
            drawCurrent();
          }}
          className="flex-1 h-1 accent-white cursor-pointer"
          aria-label="Scrub short"
        />

        <span className="font-mono text-[10px] text-white/90 tabular-nums">
          {formatTime(relTime)}
        </span>

        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          className="text-white hover:opacity-80 p-0.5"
          aria-label={muted ? "Unmute" : "Mute"}
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
