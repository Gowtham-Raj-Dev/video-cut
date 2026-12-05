import { Aspect, Fit, Seg } from "@/lib/editor";
import { WhisperModelId } from "@/lib/ai-transcribe";
import { CaptionStyle, SubtitleCue } from "@/lib/subtitles";
import { AudioTrackInfo } from "@/lib/audio-detector";

export type KlapMode = "shorts" | "captions" | "reframe";
export type MomentsMode = "best" | "continuous";
export type RemainderMode = "auto" | "mix" | "separate";
export type AutoPostMode = "off" | "utubeflow-ready" | "utubeflow-schedule";

export interface KlapGenerationConfig {
  mode: KlapMode;
  sourceLanguage: string; // "auto" | "tamil" | "english" | "hindi" | "kannada" | "telugu" | ...
  moments: MomentsMode;
  remainderMode?: RemainderMode;
  clipCount: number | "auto";
  shortsLength: number | "auto";
  rangeStart?: number;
  rangeEnd?: number;
  aspect: Aspect;
  frameFit?: Fit;
  /** "Cut + Auto Frame": each Short's crop follows the speaker over time (fill frames only). */
  autoFrame?: boolean;
  bgColor?: string;
  blurStrength?: number;
  captionsEnabled: boolean;
  introTitle: boolean;
  autoPost: AutoPostMode;
  captionStyle: CaptionStyle;
  audioTrack: number;
  provider: "local" | "gemini" | "groq" | "openai";
  modelId: WhisperModelId;
  apiKey: string;
}

export interface SavedVideoProject {
  id: string;
  name: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  createdAt: number;
  duration: number;
  width: number;
  height: number;
  thumbnailDataUrl: string;
  detectedLanguage?: string;
  tracks: AudioTrackInfo[];
  config: KlapGenerationConfig;
  segs: Seg[];
  cues: SubtitleCue[];
  reframe: { zoom: number; panX: number; panY: number };
  /** Stored video File/Blob so returning to a video plays & exports immediately. */
  videoBlob?: Blob;
}

const DB_NAME = "videocut_projects_v1";
const STORE_NAME = "projects";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listProjects(): Promise<SavedVideoProject[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as SavedVideoProject[]) ?? [];
        rows.sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getProject(id: string): Promise<SavedVideoProject | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as SavedVideoProject) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveProject(project: SavedVideoProject): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(project);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("Could not persist project to IndexedDB:", err);
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export interface CustomCaptionTemplate {
  id: string;
  label: string;
  style: CaptionStyle;
}

const TEMPLATES_KEY = "videocut_my_caption_templates_v1";

export function loadCustomTemplates(): CustomCaptionTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomTemplate(tpl: CustomCaptionTemplate): CustomCaptionTemplate[] {
  const existing = loadCustomTemplates().filter((t) => t.id !== tpl.id);
  const next = [tpl, ...existing].slice(0, 12);
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function deleteCustomTemplate(id: string): CustomCaptionTemplate[] {
  const next = loadCustomTemplates().filter((t) => t.id !== id);
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(next));
  } catch {}
  return next;
}
