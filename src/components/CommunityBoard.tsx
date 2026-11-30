"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const PROJECT = "codelove-analytics";
const API_KEY = "AIzaSyDxvgBOnJBPpUNgoYk_8Dpk85ahxMrqv5I";
const BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

export type Category = "feedback" | "suggestion" | "feature" | "bug" | "question";
export type MessageStatus = "open" | "replied" | "planned" | "done";

export interface CommunityReply {
  id: string;
  name: string;
  isAuthor: boolean;
  message: string;
  images: string[];
  ownerHash: string;
  rev: number;
  createdMs: number;
}

export interface CommunityMessage {
  id: string;
  site: string;
  name: string;
  category: Category;
  topic: string;
  message: string;
  images: string[];
  page: string;
  vid: string;
  ownerHash: string;
  rev: number;
  votes: number;
  replyCount: number;
  pinned: boolean;
  status: MessageStatus;
  createdMs: number;
  editedMs: number;
  reply: string;
  replyBy: string;
  repliedMs: number;
}

export interface CommunityBoardProps {
  site: string;
  siteName: string;
  subtitle?: string;
  topics?: string[];
  placeholder?: string;
  theme?: "light" | "dark" | "auto";
  accent?: string;
  accentInk?: string;
}

const CAT_META: Record<Category, { label: string; color: string; bg: string }> = {
  feedback: { label: "Feedback", color: "#6366f1", bg: "rgba(99, 102, 241, 0.14)" },
  suggestion: { label: "Suggestion", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)" },
  feature: { label: "New Feature", color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.14)" },
  bug: { label: "Bug Report", color: "#ef4444", bg: "rgba(239, 68, 68, 0.14)" },
  question: { label: "Question", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" },
};

const STATUS_META: Record<MessageStatus, { label: string; color: string; bg: string }> = {
  open: { label: "Awaiting reply", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" },
  replied: { label: "Replied", color: "#10b981", bg: "rgba(16, 185, 129, 0.15)" },
  planned: { label: "Planned", color: "#6366f1", bg: "rgba(99, 102, 241, 0.15)" },
  done: { label: "Done", color: "#10b981", bg: "rgba(16, 185, 129, 0.17)" },
};

const SORT_OPTIONS: Array<{ value: "newest" | "top" | "discussed"; label: string }> = [
  { value: "newest", label: "Newest first" },
  { value: "top", label: "Most upvoted" },
  { value: "discussed", label: "Most replies" },
];

function genId(prefix = "m"): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
}

function getVid(): string {
  try {
    let v = localStorage.getItem("cl_vid") || "";
    if (!v) {
      v = (Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-z0-9]/g, "").slice(0, 20);
      localStorage.setItem("cl_vid", v);
    }
    return v.slice(0, 40);
  } catch {
    return "";
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    /* ignore */
  }
}

function getAuthorSecret(): string {
  try {
    let s = localStorage.getItem("cl_comm_secret_v1") || "";
    if (!/^[a-f0-9]{32,64}$/.test(s)) {
      const arr = new Uint8Array(24);
      crypto.getRandomValues(arr);
      s = Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("cl_comm_secret_v1", s);
    }
    return s;
  } catch {
    return "fallback-session-key-000000000000";
  }
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return "";
}

async function makeProof(docId: string, rev: number): Promise<string> {
  return sha256Hex(`${getAuthorSecret()}:${docId}:${rev}`);
}

async function makeOwnerHash(docId: string, rev: number): Promise<string> {
  const proof = await makeProof(docId, rev);
  return proof ? sha256Hex(proof) : "";
}

function safeImg(v: unknown): string {
  return typeof v === "string" && /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : "";
}

function arrImgs(field: Record<string, unknown> | undefined): string[] {
  const vals = (field?.arrayValue as { values?: Array<{ stringValue?: string }> } | undefined)?.values;
  if (!Array.isArray(vals)) return [];
  return vals.map((x) => safeImg(x?.stringValue)).filter(Boolean).slice(0, 2);
}

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type || !file.type.startsWith("image/")) {
      reject(new Error("Please select an image file (PNG, JPG, WebP)."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const maxDim = 1024;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL("image/webp", 0.78);
        if (!out.startsWith("data:image/webp")) out = canvas.toDataURL("image/jpeg", 0.78);
        let q = 0.65;
        while (out.length > 250_000 && q >= 0.35) {
          out = canvas.toDataURL("image/jpeg", q);
          q -= 0.1;
        }
        if (out.length > 275_000) {
          reject(new Error("Image is too large even after compression. Please pick a smaller image."));
          return;
        }
        resolve(out);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function parseDoc(doc: { name?: string; fields?: Record<string, Record<string, unknown>> }): CommunityMessage | null {
  if (!doc || !doc.name || !doc.fields) return null;
  const f = doc.fields;
  const str = (k: string, def = "") => (typeof f[k]?.stringValue === "string" ? (f[k].stringValue as string) : def);
  const bool = (k: string) => Boolean(f[k]?.booleanValue);
  const int = (k: string) => Number(f[k]?.integerValue ?? 0) || 0;
  const ts = (k: string) => {
    const v = f[k]?.timestampValue;
    return typeof v === "string" ? Date.parse(v) || 0 : 0;
  };
  const id = doc.name.split("/").pop() || "";
  if (!id) return null;
  const rawCat = str("category", "feedback");
  const category: Category =
    rawCat === "suggestion" || rawCat === "feature" || rawCat === "bug" || rawCat === "question" ? rawCat : "feedback";
  const rawStatus = str("status", "open");
  const status: MessageStatus =
    rawStatus === "replied" || rawStatus === "planned" || rawStatus === "done" ? rawStatus : "open";
  return {
    id,
    site: str("site"),
    name: str("name", "Visitor"),
    category,
    topic: str("topic"),
    message: str("message"),
    images: arrImgs(f.images),
    page: str("page"),
    vid: str("vid"),
    ownerHash: str("ownerHash"),
    rev: int("rev"),
    votes: int("votes"),
    replyCount: int("replyCount"),
    pinned: bool("pinned"),
    status,
    createdMs: ts("createdAt"),
    editedMs: ts("editedAt"),
    reply: str("reply"),
    replyBy: str("replyBy", "Gowtham · Author"),
    repliedMs: ts("repliedAt"),
  };
}

function parseReplyDoc(doc: { name?: string; fields?: Record<string, Record<string, unknown>> }): CommunityReply | null {
  if (!doc || !doc.name || !doc.fields) return null;
  const f = doc.fields;
  const str = (k: string, def = "") => (typeof f[k]?.stringValue === "string" ? (f[k].stringValue as string) : def);
  const bool = (k: string) => Boolean(f[k]?.booleanValue);
  const int = (k: string) => Number(f[k]?.integerValue ?? 0) || 0;
  const ts = (k: string) => {
    const v = f[k]?.timestampValue;
    return typeof v === "string" ? Date.parse(v) || 0 : 0;
  };
  const id = doc.name.split("/").pop() || "";
  if (!id) return null;
  return {
    id,
    name: str("name", "Visitor"),
    isAuthor: bool("isAuthor"),
    message: str("message"),
    images: arrImgs(f.images),
    ownerHash: str("ownerHash"),
    rev: int("rev"),
    createdMs: ts("createdAt"),
  };
}

function relTime(ms: number): string {
  if (!ms) return "just now";
  const diff = Date.now() - ms;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function fsImagesField(imgs: string[]) {
  return {
    arrayValue: imgs.length ? { values: imgs.map((s) => ({ stringValue: s })) } : {},
  };
}

export function CommunityBoard({
  site,
  siteName,
  subtitle,
  topics = [],
  placeholder,
  theme = "auto",
  accent = "#5b5bd6",
  accentInk = "#ffffff",
}: CommunityBoardProps) {
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"all" | "replied" | "open" | "mine">("all");
  const [catFilter, setCatFilter] = useState<"all" | Category>("all");
  const [sortBy, setSortBy] = useState<"newest" | "top" | "discussed">("newest");
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");

  // Compose state
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("feedback");
  const [topic, setTopic] = useState("");
  const [text, setText] = useState("");
  const [postImgs, setPostImgs] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Thread / reply state
  const [repliesByMsg, setRepliesByMsg] = useState<Record<string, CommunityReply[]>>({});
  const [loadingReplies, setLoadingReplies] = useState<Record<string, boolean>>({});
  const [openComposerId, setOpenComposerId] = useState<string | null>(null);
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyImgs, setReplyImgs] = useState<Record<string, string[]>>({});
  const [replySending, setReplySending] = useState<Record<string, boolean>>({});
  const [replyErr, setReplyErr] = useState<Record<string, string>>({});

  // Lightbox + localStorage state
  const [zoomImg, setZoomImg] = useState<string>("");
  const [mineIds, setMineIds] = useState<string[]>([]);
  const [votedIds, setVotedIds] = useState<string[]>([]);

  // Cryptographic ownership & edit/delete state (only the creating browser passes Firestore Rules proof)
  const [ownedMsgs, setOwnedMsgs] = useState<Record<string, boolean>>({});
  const [ownedReplies, setOwnedReplies] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCat, setEditCat] = useState<Category>("feedback");
  const [editTopic, setEditTopic] = useState("");
  const [editText, setEditText] = useState("");
  const [editImgs, setEditImgs] = useState<string[]>([]);
  const [editSaving, setEditSaving] = useState(false);
  const [editErr, setEditErr] = useState("");
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelReplyId, setConfirmDelReplyId] = useState<string | null>(null);
  const [deletingReplyId, setDeletingReplyId] = useState<string | null>(null);

  // Always start at the very top of the Community page (overrides smooth scroll / footer link scroll offset)
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    const raf = requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior }));
    return () => cancelAnimationFrame(raf);
  }, [site]);

  useEffect(() => {
    setMineIds(readJson<string[]>(`cl_comm_mine_${site}`, []));
    setVotedIds(readJson<string[]>("cl_comm_votes", []));
    try {
      const savedName = localStorage.getItem("cl_comm_name");
      if (savedName) setName(savedName);
    } catch {
      /* ignore */
    }
  }, [site]);

  useEffect(() => {
    if (!sortOpen) return;
    const onDown = (e: PointerEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) setSortOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [sortOpen]);

  useEffect(() => {
    if (!zoomImg) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomImg("");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zoomImg]);

  const fetchReplies = useCallback(async (msgId: string) => {
    setLoadingReplies((prev) => ({ ...prev, [msgId]: true }));
    try {
      const res = await fetch(`${BASE_URL}/community/${encodeURIComponent(msgId)}:runQuery?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: "replies" }],
            where: {
              fieldFilter: {
                field: { fieldPath: "hidden" },
                op: "EQUAL",
                value: { booleanValue: false },
              },
            },
            orderBy: [{ field: { fieldPath: "createdAt" }, direction: "ASCENDING" }],
            limit: 100,
          },
        }),
      });
      if (!res.ok) return;
      const rows = (await res.json()) as Array<{ document?: { name?: string; fields?: Record<string, Record<string, unknown>> } }>;
      const list = Array.isArray(rows)
        ? rows.map((r) => (r.document ? parseReplyDoc(r.document) : null)).filter((x): x is CommunityReply => !!x)
        : [];
      setRepliesByMsg((prev) => ({ ...prev, [msgId]: list }));
    } catch {
      /* ignore */
    } finally {
      setLoadingReplies((prev) => ({ ...prev, [msgId]: false }));
    }
  }, []);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${BASE_URL}:runQuery?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: "community" }],
            where: {
              compositeFilter: {
                op: "AND",
                filters: [
                  { fieldFilter: { field: { fieldPath: "site" }, op: "EQUAL", value: { stringValue: site } } },
                  { fieldFilter: { field: { fieldPath: "hidden" }, op: "EQUAL", value: { booleanValue: false } } },
                ],
              },
            },
            orderBy: [{ field: { fieldPath: "createdAt" }, direction: "DESCENDING" }],
            limit: 100,
          },
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        if (body.includes("index")) {
          throw new Error("Community index is warming up — please click Refresh in a moment.");
        }
        throw new Error(`Could not load messages (${res.status}).`);
      }
      const rows = (await res.json()) as Array<{ document?: { name?: string; fields?: Record<string, Record<string, unknown>> } }>;
      const list = Array.isArray(rows)
        ? rows.map((r) => (r.document ? parseDoc(r.document) : null)).filter((x): x is CommunityMessage => !!x)
        : [];
      setMessages(list);
      // Auto-load reply threads for messages that have replies so users see Author + community replies immediately
      list.filter((m) => m.replyCount > 0 || Boolean(m.reply)).slice(0, 30).forEach((m) => {
        fetchReplies(m.id);
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load messages.");
    } finally {
      setLoading(false);
    }
  }, [site, fetchReplies]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    let alive = true;
    const mineSet = new Set(mineIds);
    const candidates = messages.filter((m) => m.ownerHash && (mineSet.has(m.id) || ownedMsgs[m.id]));
    if (!candidates.length) {
      setOwnedMsgs({});
      return;
    }
    Promise.all(
      candidates.map(async (m) => [m.id, (await makeOwnerHash(m.id, m.rev)) === m.ownerHash] as const)
    ).then((pairs) => {
      if (!alive) return;
      const map: Record<string, boolean> = {};
      for (const [id, ok] of pairs) if (ok) map[id] = true;
      setOwnedMsgs(map);
    });
    return () => {
      alive = false;
    };
  }, [messages, mineIds]);

  useEffect(() => {
    let alive = true;
    const allReplies = Object.values(repliesByMsg).flat().filter((r) => !r.isAuthor && r.ownerHash);
    if (!allReplies.length) {
      setOwnedReplies({});
      return;
    }
    Promise.all(
      allReplies.map(async (r) => [r.id, (await makeOwnerHash(r.id, r.rev)) === r.ownerHash] as const)
    ).then((pairs) => {
      if (!alive) return;
      const map: Record<string, boolean> = {};
      for (const [id, ok] of pairs) if (ok) map[id] = true;
      setOwnedReplies(map);
    });
    return () => {
      alive = false;
    };
  }, [repliesByMsg]);

  async function addFilesTo(
    files: FileList | File[] | null,
    current: string[],
    setter: (next: string[]) => void,
    onError: (msg: string) => void
  ) {
    if (!files || !files.length) return;
    const slots = 2 - current.length;
    if (slots <= 0) {
      onError("Maximum 2 images per message.");
      return;
    }
    const next = [...current];
    for (const f of Array.from(files).slice(0, slots)) {
      try {
        next.push(await compressImage(f));
      } catch (err) {
        onError(err instanceof Error ? err.message : "Could not process image.");
      }
    }
    setter(next.slice(0, 2));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitMsg(null);
    const cleanName = name.trim();
    const cleanMsg = text.trim();
    if (!cleanName) {
      setSubmitMsg({ kind: "err", text: "Please enter your name." });
      return;
    }
    if (cleanMsg.length < 1 && postImgs.length === 0) {
      setSubmitMsg({ kind: "err", text: "Please write a message or attach an image." });
      return;
    }
    const finalMsg = cleanMsg || "Shared an image";
    if (finalMsg.length > 1500) {
      setSubmitMsg({ kind: "err", text: "Message must be under 1500 characters." });
      return;
    }

    try {
      const last = Number(localStorage.getItem("cl_comm_last") || 0);
      if (Date.now() - last < 8_000) {
        setSubmitMsg({ kind: "err", text: "Please wait a few seconds before posting again." });
        return;
      }
    } catch {
      /* ignore */
    }

    setSubmitting(true);
    const id = genId("m");
    const vid = getVid();
    let pagePath = "/community";
    try {
      const from = new URLSearchParams(window.location.search).get("from");
      pagePath = (from || window.location.pathname || "/community").slice(0, 200);
    } catch {
      /* ignore */
    }

    try {
      const ownerHash = await makeOwnerHash(id, 0);
      if (!ownerHash) throw new Error("Browser encryption unavailable for posting.");
      const res = await fetch(`${BASE_URL}:commit?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/community/${id}`,
                fields: {
                  site: { stringValue: site },
                  name: { stringValue: cleanName.slice(0, 50) },
                  category: { stringValue: category },
                  topic: { stringValue: topic.slice(0, 60) },
                  message: { stringValue: finalMsg.slice(0, 1500) },
                  images: fsImagesField(postImgs),
                  page: { stringValue: pagePath },
                  vid: { stringValue: vid },
                  ownerHash: { stringValue: ownerHash },
                  rev: { integerValue: "0" },
                  votes: { integerValue: "0" },
                  replyCount: { integerValue: "0" },
                  hidden: { booleanValue: false },
                  pinned: { booleanValue: false },
                  status: { stringValue: "open" },
                },
              },
              currentDocument: { exists: false },
              updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
            },
          ],
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(body || `Failed to post (${res.status})`);
      }

      try {
        localStorage.setItem("cl_comm_name", cleanName.slice(0, 50));
        localStorage.setItem("cl_comm_last", String(Date.now()));
      } catch {
        /* ignore */
      }
      const nextMine = [id, ...mineIds.filter((x) => x !== id)].slice(0, 50);
      setMineIds(nextMine);
      writeJson(`cl_comm_mine_${site}`, nextMine);

      setMessages((prev) => [
        {
          id,
          site,
          name: cleanName.slice(0, 50),
          category,
          topic,
          message: finalMsg.slice(0, 1500),
          images: postImgs,
          page: pagePath,
          vid,
          ownerHash,
          rev: 0,
          votes: 0,
          replyCount: 0,
          pinned: false,
          status: "open",
          createdMs: Date.now(),
          editedMs: 0,
          reply: "",
          replyBy: "",
          repliedMs: 0,
        },
        ...prev,
      ]);
      setText("");
      setTopic("");
      setPostImgs([]);
      setSubmitMsg({
        kind: "ok",
        text: `Posted to ${siteName} Community! Replies from Gowtham · Author and community members will appear right under your post.`,
      });
    } catch (e) {
      setSubmitMsg({ kind: "err", text: e instanceof Error ? e.message : "Could not send message. Please try again." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReplySubmit(e: React.FormEvent, msgId: string) {
    e.preventDefault();
    setReplyErr((p) => ({ ...p, [msgId]: "" }));
    const cleanName = name.trim();
    const rawMsg = (replyText[msgId] || "").trim();
    const imgs = replyImgs[msgId] || [];
    if (!cleanName) {
      setReplyErr((p) => ({ ...p, [msgId]: "Please enter your name (in the form or here)." }));
      return;
    }
    if (!rawMsg && imgs.length === 0) {
      setReplyErr((p) => ({ ...p, [msgId]: "Please write a reply or attach an image." }));
      return;
    }
    const finalMsg = rawMsg || "Shared an image";
    if (finalMsg.length > 1500) {
      setReplyErr((p) => ({ ...p, [msgId]: "Reply must be under 1500 characters." }));
      return;
    }

    setReplySending((p) => ({ ...p, [msgId]: true }));
    const rid = genId("r");
    const vid = getVid();
    try {
      const ownerHash = await makeOwnerHash(rid, 0);
      if (!ownerHash) throw new Error("Browser encryption unavailable.");
      const res = await fetch(`${BASE_URL}:commit?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/community/${msgId}/replies/${rid}`,
                fields: {
                  site: { stringValue: site },
                  name: { stringValue: cleanName.slice(0, 50) },
                  isAuthor: { booleanValue: false },
                  message: { stringValue: finalMsg.slice(0, 1500) },
                  images: fsImagesField(imgs),
                  vid: { stringValue: vid },
                  ownerHash: { stringValue: ownerHash },
                  rev: { integerValue: "0" },
                  hidden: { booleanValue: false },
                },
              },
              currentDocument: { exists: false },
              updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
            },
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/community/${msgId}`,
                fields: {},
              },
              currentDocument: { exists: true },
              updateTransforms: [{ fieldPath: "replyCount", increment: { integerValue: "1" } }],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Could not post reply (${res.status}).`);
      try {
        localStorage.setItem("cl_comm_name", cleanName.slice(0, 50));
      } catch {
        /* ignore */
      }
      setRepliesByMsg((prev) => ({
        ...prev,
        [msgId]: [
          ...(prev[msgId] || []),
          { id: rid, name: cleanName.slice(0, 50), isAuthor: false, message: finalMsg, images: imgs, ownerHash, rev: 0, createdMs: Date.now() },
        ],
      }));
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, replyCount: m.replyCount + 1 } : m)));
      setReplyText((p) => ({ ...p, [msgId]: "" }));
      setReplyImgs((p) => ({ ...p, [msgId]: [] }));
      setOpenComposerId(null);
      setExpandedThreads((p) => ({ ...p, [msgId]: true }));
    } catch (err) {
      setReplyErr((p) => ({ ...p, [msgId]: err instanceof Error ? err.message : "Could not send reply." }));
    } finally {
      setReplySending((p) => ({ ...p, [msgId]: false }));
    }
  }

  async function handleUpvote(id: string) {
    if (votedIds.includes(id)) return;
    const nextVotes = [...votedIds, id];
    setVotedIds(nextVotes);
    writeJson("cl_comm_votes", nextVotes);
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, votes: m.votes + 1 } : m)));

    try {
      await fetch(`${BASE_URL}:commit?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/community/${id}`,
                fields: {},
              },
              currentDocument: { exists: true },
              updateTransforms: [{ fieldPath: "votes", increment: { integerValue: "1" } }],
            },
          ],
        }),
      });
    } catch {
      /* keep optimistic ui */
    }
  }

  function startEdit(m: CommunityMessage) {
    setEditingId(m.id);
    setEditCat(m.category);
    setEditTopic(m.topic);
    setEditText(m.message);
    setEditImgs(m.images);
    setEditErr("");
    setConfirmDelId(null);
  }

  async function handleSaveEdit(e: React.FormEvent, m: CommunityMessage) {
    e.preventDefault();
    setEditErr("");
    const cleanMsg = editText.trim() || (editImgs.length > 0 ? "Shared an image" : "");
    if (!cleanMsg) {
      setEditErr("Message cannot be empty.");
      return;
    }
    if (cleanMsg.length > 1500) {
      setEditErr("Message must be under 1500 characters.");
      return;
    }
    setEditSaving(true);
    try {
      const editProof = m.ownerHash ? await makeProof(m.id, m.rev) : getVid();
      const nextRev = m.rev + 1;
      const nextHash = await makeOwnerHash(m.id, nextRev);
      if (!editProof || !nextHash) throw new Error("Browser proof unavailable.");
      const res = await fetch(`${BASE_URL}:commit?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/community/${m.id}`,
                fields: {
                  category: { stringValue: editCat },
                  topic: { stringValue: editTopic.slice(0, 60) },
                  message: { stringValue: cleanMsg.slice(0, 1500) },
                  images: fsImagesField(editImgs),
                  ownerHash: { stringValue: nextHash },
                  rev: { integerValue: String(nextRev) },
                  editProof: { stringValue: editProof },
                },
              },
              updateMask: {
                fieldPaths: ["category", "topic", "message", "images", "ownerHash", "rev", "editProof"],
              },
              currentDocument: { exists: true },
              updateTransforms: [{ fieldPath: "editedAt", setToServerValue: "REQUEST_TIME" }],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Could not save changes (${res.status}).`);
      setMessages((prev) =>
        prev.map((x) =>
          x.id === m.id
            ? {
                ...x,
                category: editCat,
                topic: editTopic.slice(0, 60),
                message: cleanMsg.slice(0, 1500),
                images: editImgs,
                ownerHash: nextHash,
                rev: nextRev,
                editedMs: Date.now(),
              }
            : x
        )
      );
      setEditingId(null);
    } catch (err) {
      setEditErr(err instanceof Error ? err.message : "Could not save changes.");
    } finally {
      setEditSaving(false);
    }
  }

  async function handleOwnerDeleteMessage(m: CommunityMessage) {
    setDeletingId(m.id);
    try {
      const editProof = m.ownerHash ? await makeProof(m.id, m.rev) : getVid();
      if (!editProof) throw new Error("Browser proof unavailable.");
      const res = await fetch(`${BASE_URL}:commit?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/community/${m.id}`,
                fields: {
                  hidden: { booleanValue: true },
                  deletedByOwner: { booleanValue: true },
                  editProof: { stringValue: editProof },
                },
              },
              updateMask: { fieldPaths: ["hidden", "deletedByOwner", "editProof"] },
              currentDocument: { exists: true },
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Could not delete message (${res.status}).`);
      const nextMine = mineIds.filter((x) => x !== m.id);
      setMineIds(nextMine);
      writeJson(`cl_comm_mine_${site}`, nextMine);
      setMessages((prev) => prev.filter((x) => x.id !== m.id));
      setConfirmDelId(null);
      if (editingId === m.id) setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete message.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleOwnerDeleteReply(msgId: string, r: CommunityReply) {
    setDeletingReplyId(r.id);
    try {
      const editProof = await makeProof(r.id, r.rev);
      if (!editProof) throw new Error("Browser proof unavailable.");
      const res = await fetch(`${BASE_URL}:commit?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT}/databases/(default)/documents/community/${msgId}/replies/${r.id}`,
                fields: {
                  hidden: { booleanValue: true },
                  deletedByOwner: { booleanValue: true },
                  editProof: { stringValue: editProof },
                },
              },
              updateMask: { fieldPaths: ["hidden", "deletedByOwner", "editProof"] },
              currentDocument: { exists: true },
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Could not delete reply (${res.status}).`);
      setRepliesByMsg((prev) => ({
        ...prev,
        [msgId]: (prev[msgId] || []).filter((x) => x.id !== r.id),
      }));
      setConfirmDelReplyId(null);
    } catch (err) {
      setReplyErr((p) => ({ ...p, [msgId]: err instanceof Error ? err.message : "Could not delete reply." }));
    } finally {
      setDeletingReplyId(null);
    }
  }

  const stats = useMemo(() => {
    const replied = messages.filter((m) => Boolean(m.reply) || m.replyCount > 0 || m.status !== "open").length;
    return {
      total: messages.length,
      replied,
      open: messages.length - replied,
      mine: messages.filter((m) => mineIds.includes(m.id)).length,
    };
  }, [messages, mineIds]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages
      .filter((m) => {
        const hasRep = Boolean(m.reply) || m.replyCount > 0 || m.status !== "open";
        if (tab === "replied" && !hasRep) return false;
        if (tab === "open" && hasRep) return false;
        if (tab === "mine" && !mineIds.includes(m.id)) return false;
        if (catFilter !== "all" && m.category !== catFilter) return false;
        if (q) {
          const thread = (repliesByMsg[m.id] || []).map((r) => `${r.name} ${r.message}`).join(" ");
          const hay = `${m.name} ${m.topic} ${m.message} ${m.reply} ${thread}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sortBy === "top" && b.votes !== a.votes) return b.votes - a.votes;
        if (sortBy === "discussed") {
          const ac = Math.max(a.replyCount, (repliesByMsg[a.id] || []).length, a.reply ? 1 : 0);
          const bc = Math.max(b.replyCount, (repliesByMsg[b.id] || []).length, b.reply ? 1 : 0);
          if (bc !== ac) return bc - ac;
        }
        return b.createdMs - a.createdMs;
      });
  }, [messages, repliesByMsg, tab, catFilter, sortBy, search, mineIds]);

  const currentSortLabel = SORT_OPTIONS.find((o) => o.value === sortBy)?.label || "Newest first";

  return (
    <div
      className="cl-comm"
      data-theme={theme}
      style={{ "--cb-accent": accent, "--cb-accent-ink": accentInk } as React.CSSProperties}
    >
      <style>{BOARD_CSS}</style>

      <div className="cl-comm-hero">
        <span className="cl-comm-pill">{siteName} Community</span>
        <h1 className="cl-comm-title">Community Messages &amp; Suggestions</h1>
        <p className="cl-comm-sub">
          {subtitle ||
            `Share feedback, feature ideas, screenshots, or questions for ${siteName}. Anyone can reply, and official replies appear from Gowtham · Author.`}
        </p>
        <div className="cl-comm-stats">
          <span><b>{stats.total}</b> messages</span>
          <span><b>{stats.replied}</b> replied</span>
          <span><b>{stats.open}</b> awaiting reply</span>
        </div>
      </div>

      <div className="cl-comm-stack">
        <section className="cl-comm-card cl-comm-compose" aria-label="Post a message">
          <div className="cl-comm-compose-head">
            <div>
              <h2 className="cl-comm-h2">Post feedback or suggestion</h2>
              <p className="cl-comm-note">
                Dedicated to <b>{site}</b>. No account required.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="cl-comm-form">
            <div className="cl-comm-meta-grid">
              <div className="cl-comm-field">
                <span className="cl-comm-label">Message type</span>
                <div className="cl-comm-chips">
                  {(Object.keys(CAT_META) as Category[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`cl-comm-chip${category === k ? " active" : ""}`}
                      onClick={() => setCategory(k)}
                    >
                      {CAT_META[k].label}
                    </button>
                  ))}
                </div>
              </div>

              {topics.length > 0 && (
                <div className="cl-comm-field">
                  <span className="cl-comm-label">Topic (optional)</span>
                  <div className="cl-comm-chips">
                    {topics.map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={`cl-comm-chip sm${topic === t ? " active" : ""}`}
                        onClick={() => setTopic(topic === t ? "" : t)}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <label className="cl-comm-field">
              <span className="cl-comm-label">
                Message <span className="cl-comm-count">{text.length}/1500</span>
              </span>
              <textarea
                rows={3}
                maxLength={1500}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onPaste={(e) => {
                  const files = e.clipboardData?.files;
                  if (files && files.length > 0) {
                    e.preventDefault();
                    addFilesTo(files, postImgs, setPostImgs, (err) => setSubmitMsg({ kind: "err", text: err }));
                  }
                }}
                placeholder={placeholder || `Share feedback, ideas, or paste a screenshot for ${siteName}…`}
                className="cl-comm-textarea"
              />
            </label>

            {postImgs.length > 0 && (
              <div className="cl-comm-previews">
                {postImgs.map((src, i) => (
                  <div key={i} className="cl-comm-preview">
                    <img src={src} alt={`Upload ${i + 1}`} />
                    <button
                      type="button"
                      aria-label="Remove image"
                      onClick={() => setPostImgs((p) => p.filter((_, idx) => idx !== i))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {submitMsg && <div className={`cl-comm-alert ${submitMsg.kind}`}>{submitMsg.text}</div>}

            <div className="cl-comm-submit-bar">
              <div className="cl-comm-submit-left">
                <input
                  type="text"
                  maxLength={50}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name (e.g. Arjun, Priya)"
                  aria-label="Your name"
                  className="cl-comm-input cl-comm-name"
                  required
                />
                <label className="cl-comm-upload-btn" title="Attach up to 2 images (or paste screenshot)">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    hidden
                    onChange={(e) => {
                      addFilesTo(e.target.files, postImgs, setPostImgs, (err) => setSubmitMsg({ kind: "err", text: err }));
                      e.target.value = "";
                    }}
                  />
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <path d="m21 15-5-5L5 21" />
                  </svg>
                  <span>Attach image ({postImgs.length}/2)</span>
                </label>
                <span className="cl-comm-count">or paste screenshot</span>
              </div>
              <button type="submit" disabled={submitting} className="cl-comm-btn">
                {submitting ? "Sending…" : `Post to ${siteName}`}
              </button>
            </div>
          </form>
        </section>

        <section className="cl-comm-feed" aria-label="Community messages">
          <div className="cl-comm-card cl-comm-toolbar">
            <div className="cl-comm-row">
              <div className="cl-comm-chips" role="tablist">
                {(
                  [
                    ["all", `All (${stats.total})`],
                    ["replied", `Replied (${stats.replied})`],
                    ["open", `Open (${stats.open})`],
                    ...(stats.mine > 0 ? [["mine", `My Posts (${stats.mine})`]] : []),
                  ] as Array<["all" | "replied" | "open" | "mine", string]>
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`cl-comm-chip${tab === k ? " active" : ""}`}
                    onClick={() => setTab(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="cl-comm-refresh"
                onClick={loadMessages}
                disabled={loading}
                title="Reload messages and replies"
              >
                {loading ? "Syncing…" : "↻ Refresh"}
              </button>
            </div>

            <div className="cl-comm-row">
              <div className="cl-comm-chips">
                <button
                  type="button"
                  className={`cl-comm-chip sm${catFilter === "all" ? " active" : ""}`}
                  onClick={() => setCatFilter("all")}
                >
                  All types
                </button>
                {(Object.keys(CAT_META) as Category[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`cl-comm-chip sm${catFilter === k ? " active" : ""}`}
                    onClick={() => setCatFilter(k)}
                  >
                    {CAT_META[k].label}
                  </button>
                ))}
              </div>

              <div className="cl-comm-controls">
                <div className="cl-comm-dd" ref={sortRef}>
                  <button
                    type="button"
                    className={`cl-comm-dd-btn${sortOpen ? " open" : ""}`}
                    aria-haspopup="listbox"
                    aria-expanded={sortOpen}
                    onClick={() => setSortOpen((v) => !v)}
                  >
                    <span>{currentSortLabel}</span>
                    <svg className="cl-comm-dd-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                  {sortOpen && (
                    <div className="cl-comm-dd-menu" role="listbox" aria-label="Sort messages">
                      {SORT_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={sortBy === opt.value}
                          className={`cl-comm-dd-item${sortBy === opt.value ? " active" : ""}`}
                          onClick={() => {
                            setSortBy(opt.value);
                            setSortOpen(false);
                          }}
                        >
                          <span>{opt.label}</span>
                          {sortBy === opt.value && <span aria-hidden="true">✓</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search messages…"
                  className="cl-comm-input sm"
                  aria-label="Search community messages"
                />
              </div>
            </div>
          </div>

          {error ? (
            <div className="cl-comm-card cl-comm-empty">
              <p>{error}</p>
              <button type="button" className="cl-comm-btn sm" onClick={loadMessages}>
                Try again
              </button>
            </div>
          ) : loading && messages.length === 0 ? (
            <div className="cl-comm-card cl-comm-empty">Loading {siteName} messages…</div>
          ) : visible.length === 0 ? (
            <div className="cl-comm-card cl-comm-empty">
              No messages here yet. Be the first to share feedback or an idea for {siteName}!
            </div>
          ) : (
            <div className="cl-comm-list">
              {visible.map((m) => {
                const cat = CAT_META[m.category];
                const st = STATUS_META[m.reply && m.status === "open" ? "replied" : m.status];
                const isMine = mineIds.includes(m.id);
                const canManage = Boolean(ownedMsgs[m.id]) || (!m.ownerHash && isMine && (!m.vid || m.vid === getVid()));
                const isEditing = editingId === m.id;
                const isConfirmDel = confirmDelId === m.id;
                const voted = votedIds.includes(m.id);
                const thread = repliesByMsg[m.id] || [];
                const hasLegacyOnly = Boolean(m.reply) && thread.length === 0 && !loadingReplies[m.id];
                const totalReplies = Math.max(m.replyCount, thread.length, hasLegacyOnly ? 1 : 0);
                const showAllReplies = expandedThreads[m.id] ?? true;
                const composerOpen = openComposerId === m.id;
                const rImgs = replyImgs[m.id] || [];

                return (
                  <article key={m.id} className={`cl-comm-card cl-comm-item${m.pinned ? " pinned" : ""}`}>
                    <div className="cl-comm-item-top">
                      <div className="cl-comm-badges">
                        <span className="cl-comm-badge" style={{ color: cat.color, background: cat.bg }}>
                          {cat.label}
                        </span>
                        {m.topic && <span className="cl-comm-badge neutral">{m.topic}</span>}
                        <span className="cl-comm-badge" style={{ color: st.color, background: st.bg }}>
                          {st.label}
                        </span>
                        {m.pinned && <span className="cl-comm-badge pin">Pinned</span>}
                        {isMine && <span className="cl-comm-badge mine">Your post</span>}
                      </div>

                      <button
                        type="button"
                        className={`cl-comm-vote${voted ? " voted" : ""}`}
                        onClick={() => handleUpvote(m.id)}
                        disabled={voted}
                        title={voted ? "Upvoted" : "Upvote this message"}
                      >
                        ▲ <span>{m.votes}</span>
                      </button>
                    </div>

                    <div className="cl-comm-meta">
                      <b>{m.name}</b>
                      <span>·</span>
                      <time title={m.createdMs ? new Date(m.createdMs).toLocaleString("en-IN") : ""}>
                        {relTime(m.createdMs)}
                      </time>
                      {m.editedMs > 0 && <span className="cl-comm-edited">(edited)</span>}
                    </div>

                    {isEditing ? (
                      <form className="cl-comm-edit-box" onSubmit={(e) => handleSaveEdit(e, m)}>
                        <div className="cl-comm-chips">
                          {(Object.keys(CAT_META) as Category[]).map((k) => (
                            <button
                              key={k}
                              type="button"
                              className={`cl-comm-chip sm${editCat === k ? " active" : ""}`}
                              onClick={() => setEditCat(k)}
                            >
                              {CAT_META[k].label}
                            </button>
                          ))}
                        </div>
                        {topics.length > 0 && (
                          <div className="cl-comm-chips">
                            {topics.map((t) => (
                              <button
                                key={t}
                                type="button"
                                className={`cl-comm-chip sm${editTopic === t ? " active" : ""}`}
                                onClick={() => setEditTopic(editTopic === t ? "" : t)}
                              >
                                {t}
                              </button>
                            ))}
                          </div>
                        )}
                        <textarea
                          rows={3}
                          maxLength={1500}
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onPaste={(e) => {
                            const files = e.clipboardData?.files;
                            if (files && files.length > 0) {
                              e.preventDefault();
                              addFilesTo(files, editImgs, setEditImgs, (err) => setEditErr(err));
                            }
                          }}
                          className="cl-comm-textarea sm"
                        />
                        {editImgs.length > 0 && (
                          <div className="cl-comm-previews">
                            {editImgs.map((src, i) => (
                              <div key={i} className="cl-comm-preview">
                                <img src={src} alt={`Edit attachment ${i + 1}`} />
                                <button
                                  type="button"
                                  aria-label="Remove image"
                                  onClick={() => setEditImgs((p) => p.filter((_, idx) => idx !== i))}
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {editErr && <div className="cl-comm-alert err">{editErr}</div>}
                        <div className="cl-comm-rf-foot">
                          <label className="cl-comm-upload-btn">
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              hidden
                              onChange={(e) => {
                                addFilesTo(e.target.files, editImgs, setEditImgs, (err) => setEditErr(err));
                                e.target.value = "";
                              }}
                            />
                            <span>+ Image ({editImgs.length}/2)</span>
                          </label>
                          <div className="cl-comm-edit-acts">
                            <button
                              type="button"
                              className="cl-comm-act-btn muted"
                              onClick={() => setEditingId(null)}
                              disabled={editSaving}
                            >
                              Cancel
                            </button>
                            <button type="submit" className="cl-comm-btn sm" disabled={editSaving}>
                              {editSaving ? "Saving…" : "Save changes"}
                            </button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="cl-comm-msg">{m.message}</div>

                        {m.images.length > 0 && (
                          <div className="cl-comm-imgs">
                            {m.images.map((src, i) => (
                              <button
                                key={i}
                                type="button"
                                className="cl-comm-img-btn"
                                onClick={() => setZoomImg(src)}
                                aria-label="View attached image"
                              >
                                <img src={src} alt={`Attachment ${i + 1}`} />
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}

                    <div className="cl-comm-actions">
                      <button
                        type="button"
                        className="cl-comm-act-btn"
                        onClick={() => {
                          if (composerOpen) {
                            setOpenComposerId(null);
                          } else {
                            setOpenComposerId(m.id);
                            setExpandedThreads((p) => ({ ...p, [m.id]: true }));
                            if (!repliesByMsg[m.id]) fetchReplies(m.id);
                          }
                        }}
                      >
                        {composerOpen ? "Cancel reply" : "↩ Reply"}
                      </button>
                      {totalReplies > 0 && (
                        <button
                          type="button"
                          className="cl-comm-act-btn muted"
                          onClick={() => {
                            const next = !showAllReplies;
                            setExpandedThreads((p) => ({ ...p, [m.id]: next }));
                            if (next && !repliesByMsg[m.id]) fetchReplies(m.id);
                          }}
                        >
                          {showAllReplies ? `Hide replies (${totalReplies})` : `Show replies (${totalReplies})`}
                        </button>
                      )}
                      {canManage && !isEditing && (
                        <div className="cl-comm-own-acts">
                          <button type="button" className="cl-comm-act-btn" onClick={() => startEdit(m)}>
                            ✎ Edit
                          </button>
                          {isConfirmDel ? (
                            <>
                              <button
                                type="button"
                                className="cl-comm-act-btn danger"
                                disabled={deletingId === m.id}
                                onClick={() => handleOwnerDeleteMessage(m)}
                              >
                                {deletingId === m.id ? "Deleting…" : "Confirm delete"}
                              </button>
                              <button
                                type="button"
                                className="cl-comm-act-btn muted"
                                disabled={deletingId === m.id}
                                onClick={() => setConfirmDelId(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="cl-comm-act-btn danger-ghost"
                              onClick={() => setConfirmDelId(m.id)}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {showAllReplies && (thread.length > 0 || hasLegacyOnly || loadingReplies[m.id]) && (
                      <div className="cl-comm-thread">
                        {loadingReplies[m.id] && thread.length === 0 ? (
                          <div className="cl-comm-t-loading">Loading replies…</div>
                        ) : thread.length > 0 ? (
                          thread.map((r) => (
                            <div key={r.id} className={`cl-comm-reply${r.isAuthor ? " author" : ""}`}>
                              <div className="cl-comm-reply-head">
                                <span className="cl-comm-reply-who">
                                  {r.isAuthor && <span className="cl-comm-dot" />}
                                  <b>{r.isAuthor ? "Gowtham" : r.name}</b>
                                  {r.isAuthor && <span className="cl-comm-author-badge">Author</span>}
                                </span>
                                <span className="cl-comm-reply-right">
                                  <span className="cl-comm-reply-time">{relTime(r.createdMs)}</span>
                                  {ownedReplies[r.id] && (
                                    confirmDelReplyId === r.id ? (
                                      <>
                                        <button
                                          type="button"
                                          className="cl-comm-act-btn danger xs"
                                          disabled={deletingReplyId === r.id}
                                          onClick={() => handleOwnerDeleteReply(m.id, r)}
                                        >
                                          {deletingReplyId === r.id ? "Deleting…" : "Confirm"}
                                        </button>
                                        <button
                                          type="button"
                                          className="cl-comm-act-btn muted xs"
                                          onClick={() => setConfirmDelReplyId(null)}
                                        >
                                          Cancel
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        className="cl-comm-act-btn danger-ghost xs"
                                        onClick={() => setConfirmDelReplyId(r.id)}
                                      >
                                        Delete
                                      </button>
                                    )
                                  )}
                                </span>
                              </div>
                              <div className="cl-comm-reply-body">{r.message}</div>
                              {r.images.length > 0 && (
                                <div className="cl-comm-imgs">
                                  {r.images.map((src, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      className="cl-comm-img-btn sm"
                                      onClick={() => setZoomImg(src)}
                                      aria-label="View reply image"
                                    >
                                      <img src={src} alt="Reply attachment" />
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))
                        ) : (
                          <div className="cl-comm-reply author">
                            <div className="cl-comm-reply-head">
                              <span className="cl-comm-reply-who">
                                <span className="cl-comm-dot" />
                                <b>Gowtham</b>
                                <span className="cl-comm-author-badge">Author</span>
                              </span>
                              <span className="cl-comm-reply-time">
                                {m.repliedMs ? relTime(m.repliedMs) : "Official reply"}
                              </span>
                            </div>
                            <div className="cl-comm-reply-body">{m.reply}</div>
                          </div>
                        )}
                      </div>
                    )}

                    {composerOpen && (
                      <form className="cl-comm-reply-form" onSubmit={(e) => handleReplySubmit(e, m.id)}>
                        <div className="cl-comm-rf-row">
                          <input
                            type="text"
                            maxLength={50}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Your name"
                            className="cl-comm-input"
                            required
                          />
                        </div>
                        <textarea
                          rows={2}
                          maxLength={1500}
                          value={replyText[m.id] || ""}
                          onChange={(e) => setReplyText((p) => ({ ...p, [m.id]: e.target.value }))}
                          onPaste={(e) => {
                            const files = e.clipboardData?.files;
                            if (files && files.length > 0) {
                              e.preventDefault();
                              addFilesTo(
                                files,
                                rImgs,
                                (imgs) => setReplyImgs((p) => ({ ...p, [m.id]: imgs })),
                                (err) => setReplyErr((p) => ({ ...p, [m.id]: err }))
                              );
                            }
                          }}
                          placeholder={`Reply to ${m.name}…`}
                          className="cl-comm-textarea sm"
                        />
                        {rImgs.length > 0 && (
                          <div className="cl-comm-previews">
                            {rImgs.map((src, i) => (
                              <div key={i} className="cl-comm-preview">
                                <img src={src} alt={`Reply upload ${i + 1}`} />
                                <button
                                  type="button"
                                  aria-label="Remove image"
                                  onClick={() =>
                                    setReplyImgs((p) => ({
                                      ...p,
                                      [m.id]: (p[m.id] || []).filter((_, idx) => idx !== i),
                                    }))
                                  }
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {replyErr[m.id] && <div className="cl-comm-alert err">{replyErr[m.id]}</div>}
                        <div className="cl-comm-rf-foot">
                          <label className="cl-comm-upload-btn">
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              hidden
                              onChange={(e) => {
                                addFilesTo(
                                  e.target.files,
                                  rImgs,
                                  (imgs) => setReplyImgs((p) => ({ ...p, [m.id]: imgs })),
                                  (err) => setReplyErr((p) => ({ ...p, [m.id]: err }))
                                );
                                e.target.value = "";
                              }}
                            />
                            <span>+ Image ({rImgs.length}/2)</span>
                          </label>
                          <button type="submit" disabled={replySending[m.id]} className="cl-comm-btn sm">
                            {replySending[m.id] ? "Posting…" : "Send Reply"}
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {zoomImg && (
        <div
          className="cl-comm-lightbox"
          role="dialog"
          aria-label="Image preview"
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomImg("");
          }}
        >
          <button type="button" className="cl-comm-lb-close" aria-label="Close" onClick={() => setZoomImg("")}>
            ×
          </button>
          <img src={zoomImg} alt="Uploaded preview" />
        </div>
      )}
    </div>
  );
}

const BOARD_CSS = `
.cl-comm {
  --cb-surface: #ffffff;
  --cb-surface-2: #f5f6f9;
  --cb-border: rgba(15, 23, 42, 0.11);
  --cb-ink: #0f172a;
  --cb-muted: #5b6475;
  --cb-reply-bg: #f3f5f8;
  --cb-reply-border: rgba(15, 23, 42, 0.1);
  --cb-author-bg: rgba(16, 185, 129, 0.09);
  --cb-author-border: rgba(16, 185, 129, 0.28);
  --cb-shadow: 0 12px 32px rgba(15, 23, 42, 0.14);
  max-width: 1120px;
  margin: 0 auto;
  padding: 28px 16px 64px;
  color: var(--cb-ink);
  font-family: inherit;
}
.cl-comm[data-theme="dark"],
:is(html.dark, html[data-theme="dark"], body.dark) .cl-comm[data-theme="auto"] {
  --cb-surface: #14151a;
  --cb-surface-2: #1c1e26;
  --cb-border: rgba(255, 255, 255, 0.11);
  --cb-ink: #f4f4f6;
  --cb-muted: #a1a1aa;
  --cb-reply-bg: #181a21;
  --cb-reply-border: rgba(255, 255, 255, 0.09);
  --cb-author-bg: rgba(16, 185, 129, 0.11);
  --cb-author-border: rgba(16, 185, 129, 0.3);
  --cb-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
}
@media (prefers-color-scheme: dark) {
  :root:not(.light):not([data-theme="light"]) .cl-comm[data-theme="auto"] {
    --cb-surface: #14151a;
    --cb-surface-2: #1c1e26;
    --cb-border: rgba(255, 255, 255, 0.11);
    --cb-ink: #f4f4f6;
    --cb-muted: #a1a1aa;
    --cb-reply-bg: #181a21;
    --cb-reply-border: rgba(255, 255, 255, 0.09);
    --cb-author-bg: rgba(16, 185, 129, 0.11);
    --cb-author-border: rgba(16, 185, 129, 0.3);
    --cb-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
  }
}
.cl-comm * { box-sizing: border-box; }
.cl-comm-hero { text-align: center; max-width: 680px; margin: 0 auto 28px; }
.cl-comm-pill { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; background: color-mix(in srgb, var(--cb-accent) 14%, transparent); color: var(--cb-accent); border: 1px solid color-mix(in srgb, var(--cb-accent) 32%, transparent); }
.cl-comm-title { margin: 12px 0 8px; font-size: clamp(26px, 4vw, 38px); font-weight: 800; letter-spacing: -0.025em; line-height: 1.15; color: var(--cb-ink); }
.cl-comm-sub { margin: 0; font-size: 15px; line-height: 1.6; color: var(--cb-muted); }
.cl-comm-stats { display: inline-flex; flex-wrap: wrap; justify-content: center; gap: 18px; margin-top: 16px; padding: 8px 18px; border-radius: 999px; background: var(--cb-surface); border: 1px solid var(--cb-border); font-size: 13px; color: var(--cb-muted); }
.cl-comm-stats b { color: var(--cb-ink); font-weight: 700; }
.cl-comm-stack { max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
.cl-comm-card { background: var(--cb-surface); border: 1px solid var(--cb-border); border-radius: 16px; padding: 20px; }
.cl-comm-compose { position: static; }
.cl-comm-compose-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 14px; }
.cl-comm-h2 { margin: 0 0 2px; font-size: 18px; font-weight: 700; color: var(--cb-ink); }
.cl-comm-note { margin: 0; font-size: 13px; color: var(--cb-muted); }
.cl-comm-form { display: flex; flex-direction: column; gap: 12px; }
.cl-comm-meta-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px 18px; }
.cl-comm-submit-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-top: 2px; }
.cl-comm-submit-left { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; flex: 1 1 320px; }
.cl-comm-input.cl-comm-name { width: 220px; max-width: 100%; flex: 0 1 220px; }
@media (max-width: 640px) { .cl-comm-input.cl-comm-name { width: 100%; flex: 1 1 100%; } .cl-comm-submit-bar .cl-comm-btn { width: 100%; } }
.cl-comm-field { display: flex; flex-direction: column; gap: 6px; }
.cl-comm-label { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 600; color: var(--cb-ink); }
.cl-comm-count { font-weight: 500; font-size: 12px; color: var(--cb-muted); font-variant-numeric: tabular-nums; }
.cl-comm-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.cl-comm-chip { border: 1px solid var(--cb-border); background: var(--cb-surface-2); color: var(--cb-muted); padding: 6px 11px; border-radius: 999px; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; transition: all .15s; }
.cl-comm-chip.sm { padding: 4px 10px; font-size: 12px; }
.cl-comm-chip:hover { color: var(--cb-ink); border-color: color-mix(in srgb, var(--cb-accent) 50%, var(--cb-border)); }
.cl-comm-chip.active { background: var(--cb-accent); color: var(--cb-accent-ink); border-color: var(--cb-accent); }
.cl-comm-input, .cl-comm-textarea { width: 100%; border: 1px solid var(--cb-border); background: var(--cb-surface-2); color: var(--cb-ink); border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 14px; outline: none; transition: border-color .15s; }
.cl-comm-input.sm { width: 210px; padding: 7px 12px; font-size: 13px; height: 36px; }
.cl-comm-textarea { resize: vertical; min-height: 96px; line-height: 1.5; }
.cl-comm-textarea.sm { min-height: 68px; font-size: 13.5px; }
.cl-comm-input:focus, .cl-comm-textarea:focus { border-color: var(--cb-accent); }
.cl-comm-upload-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.cl-comm-upload-btn { display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px; border-radius: 9px; border: 1px dashed var(--cb-border); background: var(--cb-surface-2); color: var(--cb-ink); font-size: 12.5px; font-weight: 600; cursor: pointer; transition: border-color .15s; }
.cl-comm-upload-btn:hover { border-color: var(--cb-accent); }
.cl-comm-previews { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.cl-comm-preview { position: relative; width: 78px; height: 60px; border-radius: 10px; overflow: hidden; border: 1px solid var(--cb-border); }
.cl-comm-preview img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cl-comm-preview button { position: absolute; top: 3px; right: 3px; width: 20px; height: 20px; border: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.72); color: #fff; font-size: 14px; line-height: 1; cursor: pointer; display: grid; place-items: center; }
.cl-comm-btn { display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 10px; padding: 11px 16px; background: var(--cb-accent); color: var(--cb-accent-ink); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; transition: opacity .15s; }
.cl-comm-btn.sm { padding: 7px 14px; font-size: 13px; border-radius: 9px; }
.cl-comm-btn:hover:not(:disabled) { opacity: 0.92; }
.cl-comm-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.cl-comm-alert { padding: 10px 12px; border-radius: 10px; font-size: 13px; line-height: 1.45; }
.cl-comm-alert.ok { background: rgba(16, 185, 129, 0.14); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3); }
.cl-comm-alert.err { background: rgba(239, 68, 68, 0.14); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.3); }
.cl-comm-feed { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.cl-comm-toolbar { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; }
.cl-comm-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.cl-comm-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.cl-comm-dd { position: relative; }
.cl-comm-dd-btn { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--cb-border); background: var(--cb-surface-2); color: var(--cb-ink); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; transition: border-color .15s; white-space: nowrap; }
.cl-comm-dd-btn:hover, .cl-comm-dd-btn.open { border-color: var(--cb-accent); }
.cl-comm-dd-ic { color: var(--cb-muted); transition: transform .15s; }
.cl-comm-dd-btn.open .cl-comm-dd-ic { transform: rotate(180deg); color: var(--cb-accent); }
.cl-comm-dd-menu { position: absolute; right: 0; top: calc(100% + 6px); min-width: 170px; padding: 6px; border-radius: 12px; border: 1px solid var(--cb-border); background: var(--cb-surface); box-shadow: var(--cb-shadow); z-index: 40; display: flex; flex-direction: column; gap: 2px; }
@media (max-width: 600px) { .cl-comm-dd-menu { left: 0; right: auto; } .cl-comm-input.sm { flex: 1 1 160px; width: auto; } }
.cl-comm-dd-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 8px 10px; border: 0; border-radius: 8px; background: transparent; color: var(--cb-ink); font: inherit; font-size: 13px; font-weight: 500; text-align: left; cursor: pointer; }
.cl-comm-dd-item:hover { background: var(--cb-surface-2); }
.cl-comm-dd-item.active { background: color-mix(in srgb, var(--cb-accent) 14%, transparent); color: var(--cb-accent); font-weight: 700; }
.cl-comm-refresh { border: 1px solid var(--cb-border); background: var(--cb-surface-2); color: var(--cb-ink); border-radius: 999px; padding: 6px 13px; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.cl-comm-refresh:hover:not(:disabled) { border-color: var(--cb-accent); }
.cl-comm-list { display: flex; flex-direction: column; gap: 12px; }
.cl-comm-item { display: flex; flex-direction: column; gap: 10px; }
.cl-comm-item.pinned { border-color: color-mix(in srgb, var(--cb-accent) 55%, var(--cb-border)); }
.cl-comm-item-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.cl-comm-badges { display: flex; flex-wrap: wrap; gap: 6px; }
.cl-comm-badge { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; }
.cl-comm-badge.neutral { background: var(--cb-surface-2); color: var(--cb-muted); }
.cl-comm-badge.pin { background: color-mix(in srgb, var(--cb-accent) 16%, transparent); color: var(--cb-accent); }
.cl-comm-badge.mine { background: rgba(59, 130, 246, 0.14); color: #3b82f6; }
.cl-comm-vote { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--cb-border); background: var(--cb-surface-2); color: var(--cb-ink); font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; flex-shrink: 0; font-variant-numeric: tabular-nums; }
.cl-comm-vote:hover:not(:disabled) { border-color: var(--cb-accent); color: var(--cb-accent); }
.cl-comm-vote.voted { background: color-mix(in srgb, var(--cb-accent) 16%, transparent); border-color: var(--cb-accent); color: var(--cb-accent); cursor: default; }
.cl-comm-meta { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--cb-muted); }
.cl-comm-meta b { color: var(--cb-ink); font-weight: 650; }
.cl-comm-msg { font-size: 14.5px; line-height: 1.6; color: var(--cb-ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.cl-comm-imgs { display: flex; flex-wrap: wrap; gap: 8px; }
.cl-comm-img-btn { padding: 0; border: 1px solid var(--cb-border); border-radius: 10px; overflow: hidden; background: var(--cb-surface-2); width: 132px; height: 96px; cursor: zoom-in; }
.cl-comm-img-btn.sm { width: 104px; height: 76px; }
.cl-comm-img-btn img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cl-comm-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 2px; }
.cl-comm-own-acts { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-left: auto; }
.cl-comm-edited { font-size: 11.5px; color: var(--cb-muted); font-style: italic; }
.cl-comm-act-btn { border: 1px solid var(--cb-border); background: var(--cb-surface-2); color: var(--cb-ink); border-radius: 999px; padding: 4px 11px; font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; }
.cl-comm-act-btn.xs { padding: 2px 8px; font-size: 11px; }
.cl-comm-act-btn.muted { color: var(--cb-muted); background: transparent; }
.cl-comm-act-btn.danger { background: #ef4444; border-color: #ef4444; color: #ffffff; }
.cl-comm-act-btn.danger-ghost { color: #ef4444; border-color: rgba(239, 68, 68, 0.3); background: rgba(239, 68, 68, 0.08); }
.cl-comm-act-btn:hover:not(:disabled) { border-color: var(--cb-accent); color: var(--cb-ink); }
.cl-comm-act-btn.danger:hover:not(:disabled) { opacity: 0.9; color: #ffffff; border-color: #ef4444; }
.cl-comm-act-btn.danger-ghost:hover:not(:disabled) { border-color: #ef4444; color: #ef4444; }
.cl-comm-edit-box { padding: 12px; border-radius: 12px; background: var(--cb-surface-2); border: 1px solid var(--cb-border); display: flex; flex-direction: column; gap: 10px; }
.cl-comm-edit-acts { display: flex; align-items: center; gap: 8px; }
.cl-comm-reply-right { display: inline-flex; align-items: center; gap: 8px; }
.cl-comm-thread { display: flex; flex-direction: column; gap: 8px; margin-top: 2px; }
.cl-comm-t-loading { font-size: 12.5px; color: var(--cb-muted); padding: 6px 2px; }
.cl-comm-reply { padding: 11px 14px; border-radius: 12px; background: var(--cb-reply-bg); border: 1px solid var(--cb-reply-border); display: flex; flex-direction: column; gap: 6px; }
.cl-comm-reply.author { background: var(--cb-author-bg); border-color: var(--cb-author-border); }
.cl-comm-reply-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; }
.cl-comm-reply-who { display: inline-flex; align-items: center; gap: 7px; color: var(--cb-ink); }
.cl-comm-dot { width: 8px; height: 8px; border-radius: 50%; background: #10b981; }
.cl-comm-author-badge { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #10b981; color: #ffffff; }
.cl-comm-reply-time { color: var(--cb-muted); }
.cl-comm-reply-body { font-size: 14px; line-height: 1.55; color: var(--cb-ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.cl-comm-reply-form { margin-top: 4px; padding: 12px; border-radius: 12px; background: var(--cb-surface-2); border: 1px solid var(--cb-border); display: flex; flex-direction: column; gap: 8px; }
.cl-comm-rf-row { display: flex; gap: 8px; }
.cl-comm-rf-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.cl-comm-empty { text-align: center; color: var(--cb-muted); padding: 36px 20px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.cl-comm-lightbox { position: fixed; inset: 0; z-index: 9999; background: rgba(0, 0, 0, 0.86); display: grid; place-items: center; padding: 20px; }
.cl-comm-lightbox img { max-width: 94vw; max-height: 88vh; border-radius: 12px; object-fit: contain; }
.cl-comm-lb-close { position: fixed; top: 16px; right: 20px; width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(0, 0, 0, 0.65); color: #fff; font-size: 24px; line-height: 1; cursor: pointer; display: grid; place-items: center; }
`;

export default CommunityBoard;
