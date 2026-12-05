/**
 * Tamil caption text helpers, shared by the main thread and the AI worker (no DOM, no imports):
 *  - cleanCaptionText: removes broken bytes (U+FFFD), zero-width junk and orphan vowel signs.
 *  - indicToTamil: Whisper sometimes writes Tamil speech in Malayalam / Telugu / Kannada / Hindi letters.
 *    These scripts share one layout, so the letters can be moved back to Tamil instead of being thrown away.
 *  - toTanglish: Tamil script → Tanglish (Tamil in English letters, the way people type it: "naan varen").
 */

const TAMIL = /[஀-௿]/;
/** Letters of the other Indian scripts that share the Tamil layout. */
const OTHER_INDIC = /[ऀ-୿ఀ-ൿ]/;

export const hasTamil = (s: string) => TAMIL.test(s);

/** Broken bytes, zero-width marks, control characters and vowel signs with no letter before them. */
export function cleanCaptionText(raw: string): string {
  return String(raw ?? "")
    .normalize("NFC")
    .replace(/�/g, "")
    .replace(/[​-‍⁠﻿]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+([ா-்ௗ])/g, "$1")
    .replace(/(^|\s)[ஂா-்ௗ]+/g, "$1")
    // One vowel sign (or pulli) per letter: a second one in a row is a decoding glitch.
    .replace(/([ா-்])[ா-்ௗ]+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Other Indian scripts → Tamil ----------

const BLOCK_STARTS = [0x0900, 0x0980, 0x0a00, 0x0a80, 0x0b00, 0x0c00, 0x0c80, 0x0d00];
/** Offsets (inside a 128-letter block) that Tamil has. */
const TAMIL_OFFSETS = new Set<number>([
  0x02, 0x03, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0e, 0x0f, 0x10, 0x12, 0x13, 0x14, 0x15, 0x19, 0x1a, 0x1c, 0x1e, 0x1f, 0x23, 0x24,
  0x28, 0x29, 0x2a, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3e, 0x3f, 0x40, 0x41, 0x42, 0x46, 0x47,
  0x48, 0x4a, 0x4b, 0x4c, 0x4d, 0x57, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d, 0x6e, 0x6f,
]);
/** Sounds Tamil writes with a nearby letter (kha, ga, gha → ka; da → ta; ba → pa …). */
const NEAREST: Record<number, number> = {
  0x16: 0x15, 0x17: 0x15, 0x18: 0x15, 0x1b: 0x1a, 0x1d: 0x1c, 0x20: 0x1f, 0x21: 0x1f, 0x22: 0x1f, 0x25: 0x24, 0x26: 0x24, 0x27: 0x24,
  0x2b: 0x2a, 0x2c: 0x2a, 0x2d: 0x2a, 0x0b: 0x30, 0x43: 0x41, 0x44: 0x42, 0x0d: 0x0f, 0x11: 0x13, 0x45: 0x47, 0x49: 0x4b, 0x62: 0x41,
  0x0c: 0x32, 0x60: 0x30,
};
/** Malayalam "chillu" letters: a consonant with no vowel. */
const CHILLU: Record<number, string> = {
  0x0d7a: "ண்", 0x0d7b: "ன்", 0x0d7c: "ர்", 0x0d7d: "ல்", 0x0d7e: "ள்", 0x0d7f: "க்", 0x0d54: "ம்", 0x0d55: "ய்", 0x0d56: "ழ்",
};

/** Moves one word written in another Indian script into Tamil letters (anusvara → ம், nukta dropped). */
function wordToTamil(word: string): string {
  let out = "";
  for (const ch of word) {
    const cp = ch.codePointAt(0)!;
    if (CHILLU[cp]) {
      out += CHILLU[cp];
      continue;
    }
    const block = BLOCK_STARTS.find((b) => cp >= b && cp < b + 0x80);
    if (block === undefined || block === 0x0b80) {
      out += ch;
      continue;
    }
    let off = cp - block;
    if (off === 0x02) {
      out += "ம்"; // anusvara: a nasal, written ம் in Tamil
      continue;
    }
    if (off === 0x01 || off === 0x3c || off === 0x4e || off === 0x3d) continue; // candrabindu, nukta, signs Tamil lacks
    if (off === 0x03) {
      out += "ஃ";
      continue;
    }
    if (!TAMIL_OFFSETS.has(off)) off = NEAREST[off] ?? -1;
    if (off < 0) continue;
    // Hindi/Bengali/Gujarati have one "e" and one "o": they are the long ones in Tamil.
    if ((block === 0x0900 || block === 0x0980 || block === 0x0a00 || block === 0x0a80 || block === 0x0b00) && (off === 0x0e || off === 0x12 || off === 0x46 || off === 0x4a)) off += 1;
    out += String.fromCodePoint(0x0b80 + off);
  }
  // Tamil writes ந only at the start of a word (or before த); elsewhere the same "n" is ன.
  out = out.replace(/ந(?!்த)/g, (m: string, at: number) => (at === 0 ? m : "ன"));
  return cleanCaptionText(out);
}

/** Words in other Indian letters → Tamil letters; Tamil and English words stay as they are. */
export function indicToTamil(text: string): string {
  if (!OTHER_INDIC.test(text)) return text;
  return text
    .split(/(\s+)/)
    .map((w) => (OTHER_INDIC.test(w) && !TAMIL.test(w) ? wordToTamil(w) : w))
    .join("");
}

// ---------- Tamil → Tanglish ----------

const CONSONANTS = new Set([..."கஙசஞடணதநபமயரலவழளறனஜஶஷஸஹ"]);
const INDEPENDENT: Record<string, string> = { "அ": "a", "ஆ": "aa", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo", "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au" };
const SIGNS: Record<string, string> = { "ா": "aa", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e", "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o", "ௌ": "au", "ௗ": "au" };
const BASE: Record<string, string> = {
  "க": "k", "ங": "ng", "ச": "s", "ஞ": "nj", "ட": "d", "ண": "n", "த": "th", "ந": "n", "ப": "p", "ம": "m", "ய": "y", "ர": "r", "ல": "l",
  "வ": "v", "ழ": "zh", "ள": "l", "ற": "r", "ன": "n", "ஜ": "j", "ஶ": "sh", "ஷ": "sh", "ஸ": "s", "ஹ": "h",
};
/** How a doubled consonant is typed: க்க kk, ச்ச ch (pachai), த்த tth, ற்ற tr (kaatru). */
const DOUBLE: Record<string, string> = { "க": "kk", "ச": "ch", "ட": "tt", "த": "tth", "ப": "pp", "ற": "tr", "ங": "ng", "ஞ": "nj", "ழ": "zh" };
const PULLI = "்";
const TAMIL_DIGITS = "௦௧௨௩௪௫௬௭௮௯";

type Unit = { c?: string; v: string; raw?: string };

function unitsOf(word: string): Unit[] {
  const chars = [...word];
  const units: Unit[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (CONSONANTS.has(ch)) {
      const next = chars[i + 1];
      if (next && (SIGNS[next] !== undefined || next === PULLI)) {
        units.push({ c: ch, v: next });
        i++;
      } else {
        units.push({ c: ch, v: "" });
      }
    } else if (INDEPENDENT[ch] !== undefined || ch === "ஃ") {
      units.push({ v: ch });
    } else if (SIGNS[ch] !== undefined || ch === PULLI || ch === "ஂ") {
      // A sign with no letter (broken text): skip it.
    } else {
      const d = TAMIL_DIGITS.indexOf(ch);
      units.push({ v: "", raw: d >= 0 ? String(d) : ch });
    }
  }
  return units;
}

function consonant(u: Unit, p: Unit | undefined, n: Unit | undefined): string {
  const c = u.c!;
  const prevDead = p?.c && p.v === PULLI ? p.c : null;
  if (prevDead) {
    if (prevDead === c) return DOUBLE[c] ?? BASE[c] + BASE[c];
    if (c === "க" && prevDead === "ங") return "g"; // inga, anga
    if (c === "ச" && prevDead === "ஞ") return "j"; // manjal
    if (c === "த" && prevDead === "ந") return "dh"; // vandhaan
    if (c === "ட" && prevDead === "ண") return "d"; // kandu
    if (c === "ப" && (prevDead === "ம" || prevDead === "ண" || prevDead === "ன")) return "b"; // thambi, anbu, nanban
    if (c === "க" && (prevDead === "ன" || prevDead === "ட" || prevDead === "ற" || prevDead === "ண")) return "k"; // enkitta
    if (c === "ற" && prevDead === "ன") return "dr"; // endru
  }
  if (u.v === PULLI && n?.c) {
    if (n.c === c) return ""; // the doubled pair is written by the second letter
    if ((c === "ங" && n.c === "க") || (c === "ஞ" && n.c === "ச")) return "n";
  }
  if (c === "ப" && p && !p.c && p.v === "ஃ") return "f"; // ஃப = f
  const initial = !p || p.raw !== undefined;
  const afterVowel = !initial && !(p!.c && p!.v === PULLI);
  switch (c) {
    case "க":
      return initial ? "k" : "g"; // magan, avargal
    case "த":
      return initial ? "th" : afterVowel ? "dh" : "th"; // thambi, adhu
    case "ப":
      return initial ? "p" : afterVowel ? "b" : "p"; // kobam
    default:
      return BASE[c];
  }
}

function wordToTanglish(word: string): string {
  const units = unitsOf(word);
  const letters = units.filter((u) => u.raw === undefined).length;
  let out = "";
  units.forEach((u, i) => {
    const p = units[i - 1];
    const n = units[i + 1];
    if (u.raw !== undefined) {
      out += u.raw;
      return;
    }
    if (!u.c) {
      if (u.v === "ஃ") out += n?.c === "ப" ? "" : "h";
      else out += INDEPENDENT[u.v] ?? "";
      return;
    }
    out += consonant(u, p, n);
    if (u.v === PULLI) return;
    const lastLetter = !n || n.raw !== undefined;
    // A long "aa" at the end of a longer word is typed short: amma, poda, illaiya (but vaa, paa stay).
    if (u.v === "ா" && lastLetter && letters >= 2) out += "a";
    else out += u.v ? SIGNS[u.v] : "a";
  });
  return out;
}

/** Tamil script → Tanglish. English words, numbers and punctuation stay as they are. */
export function toTanglish(text: string): string {
  const clean = cleanCaptionText(text);
  if (!TAMIL.test(clean)) return clean;
  return clean
    .split(/(\s+)/)
    .map((w) => (TAMIL.test(w) ? wordToTanglish(w) : w))
    .join("");
}
