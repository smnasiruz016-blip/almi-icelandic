// RR-446 · the list of listening clips to pre-render ONCE (scripts/audio/render-edge.py reads it). Built in TypeScript
// because a clip is named by the item's stableItemId (src/lib/is/items.ts; the mock pack's ids via src/lib/is/mocks.ts).
//
//   npx tsx scripts/audio/build-audio-jobs.mts      → scripts/audio/audio-jobs.json
//
// Voices (free Edge, edge-tts, no key): is-IS-GunnarNeural (male) and is-IS-GudrunNeural (female), the only two
// Icelandic voices Edge offers. A third speaker in a scene reuses a voice at a lower pitch to stay distinguishable.
//
// Speaker labels are NEVER spoken.
//   - The 105 practice transcripts: 98 are one voice (announcements, messages, talks), spoken exactly as written. 7 are
//     scenes whose turns are introduced by a label written INLINE ("Afgreiðslumaður: … Viðskiptavinur: …"). Those labels
//     are listed here BY HAND (checked against every sentence-start "Word:" in all 105 transcripts), each mapped to a
//     voice; the text is split at those labels only, and an unlisted scene with a label fails the build.
//   - The 6 Ríkisborgarapróf mock scripts: one turn per line, "Role: text", the role's voice taken from the pack's own
//     speaker list (male → Gunnar, female → Guðrún).
//   - A listening CLOZE whose gapped text is its transcript (CEFR C1 "Ávarp til samstarfsfólks") is spoken with each gap
//     filled by the KEYED option: the clip says what the speaker says; the learner fills the gaps on screen.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { getItems, stableItemId } from "../../src/lib/is/items";
import { PACK_ITEMS, packId } from "../../src/lib/is/mocks";

const GUNNAR = "is-IS-GunnarNeural";
const GUDRUN = "is-IS-GudrunNeural";
type Turn = { voice: string; pitch: number; text: string };
type Job = { name: string; out: string; url: string; rate: number; turns: Turn[]; kind: "practice" | "mock"; title: string };

// Pace by level: A1 slowest; B2, C1 and HÍ at normal speed. The citizenship test is A2.
const RATE: Record<string, number> = { CEFR_A1: -12, CEFR_A2: -8, RIKISBORGARAPROF_A2: -8, CEFR_B1: -5, CEFR_B2: 0, CEFR_C1: 0, HI_ENTRANCE: 0 };

// label → [voice, pitch offset in Hz]
const DIALOGUES: Record<string, Record<string, [string, number]>> = {
  "Samtal í búð": { Afgreiðslumaður: [GUNNAR, 0], Viðskiptavinur: [GUDRUN, 0] },
  "Samtal á kaffihúsi": { Afgreiðslumaður: [GUNNAR, 0], Viðskiptavinur: [GUDRUN, 0] },
  "Útvarpsviðtal við bókmenntafræðing": { Umsjónarmaður: [GUDRUN, 0], Fræðingur: [GUNNAR, 0] },
  "Umræða nemenda um lokaverkefni": { Katla: [GUDRUN, 0], Baldur: [GUNNAR, 0], Sóley: [GUDRUN, -14] },
  "Viðtal við nema í skiptinámi": { Umsjónarmaður: [GUDRUN, 0], Nemi: [GUNNAR, 0] },
  "Umræða um hópverkefni": { Andri: [GUNNAR, 0], Elín: [GUDRUN, 0] },
  // one speaker, introduced by a label: the label is cut, the answer is spoken
  "Viðtal um náttúruvernd": { Viðmælandi: [GUNNAR, 0] },
};
const ALL_LABELS = [...new Set(Object.values(DIALOGUES).flatMap((d) => Object.keys(d)))];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tidy = (s: string) => s.replace(/\s*[—–]\s*$/, "").trim();
function splitDialogue(text: string, labels: Record<string, [string, number]>): Turn[] {
  const names = Object.keys(labels).sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?:^|(?<=[.!?…—–]\\s))(${names.map(esc).join("|")}):\\s*`, "g");
  const marks = [...text.matchAll(re)];
  if (!marks.length || marks[0].index !== 0) throw new Error(`scene does not start with a known label: ${text.slice(0, 40)}`);
  return marks.map((m, i) => {
    const [voice, pitch] = labels[m[1]];
    const end = i + 1 < marks.length ? marks[i + 1].index : text.length;
    return { voice, pitch, text: tidy(text.slice(m.index! + m[0].length, end)) };
  });
}

/** A gapped transcript ({{1}} …) spoken with the keyed option in each gap. */
function fillGaps(text: string, payload: { gaps?: { id: number; options: string[] }[] }, answer: unknown): string {
  if (!/\{\{\d+\}\}/.test(text)) return text;
  const a = answer as { type?: string; correct?: { id: number; index: number }[] } | null;
  if (a?.type !== "CLOZE") throw new Error("a gapped transcript without a cloze key");
  return text.replace(/\{\{(\d+)\}\}/g, (_, n) => {
    const id = Number(n);
    const k = a.correct?.find((c) => c.id === id);
    const word = k ? payload.gaps?.find((g) => g.id === id)?.options[k.index] : undefined;
    if (!word) throw new Error(`gap ${id}: no keyed option`);
    return word;
  });
}

const jobs: Job[] = [];
const seenIds = new Set<string>();
const LABEL_AT_START = /(?:^|[.!?…—–]\s+)[A-ZÁÐÉÍÓÚÝÞÆÖ][\wáðéíóúýþæöÁÐÉÍÓÚÝÞÆÖ]*(?: [A-Z])?:\s/;
let filled = 0;
for (const it of getItems({}).filter((i) => i.skill === "LISTENING")) {
  const id = stableItemId(it);
  if (seenIds.has(id)) throw new Error(`duplicate practice id ${id}`);
  seenIds.add(id);
  const p = it.payload as { transcript?: string; gaps?: { id: number; options: string[] }[] };
  const raw = String(p.transcript ?? "").trim();
  if (!raw) throw new Error(`${it.title}: no transcript`);
  const text = fillGaps(raw, p, it.answer);
  if (text !== raw) filled++;
  if (!DIALOGUES[it.title] && LABEL_AT_START.test(text)) throw new Error(`${it.title}: looks like a labelled scene but is not listed`);
  const turns = DIALOGUES[it.title]
    ? splitDialogue(text, DIALOGUES[it.title])
    : [{ voice: parseInt(id.slice(-1), 36) % 2 ? GUNNAR : GUDRUN, pitch: 0, text }];
  jobs.push({ kind: "practice", title: it.title, name: id, out: `public/audio/is/practice/${id}.mp3`, url: `/audio/is/practice/${id}.mp3`, rate: RATE[it.exam] ?? 0, turns });
}
for (const it of PACK_ITEMS.filter((i) => i.skill === "LISTENING")) {
  const id = packId(it);
  if (seenIds.has(id)) throw new Error(`duplicate clip id ${id} (${it.title})`);
  seenIds.add(id);
  const voiceOf = new Map((it.payload.speakers ?? []).map((s) => [s.role, s.voice === "male" ? GUNNAR : GUDRUN]));
  const turns = String(it.payload.audioScript ?? "").split("\n").filter((l) => l.trim()).map((line) => {
    const m = line.match(/^([^:]{1,20}):\s*(.*)$/);
    if (!m || !voiceOf.has(m[1])) throw new Error(`${it.title}: line without a listed speaker: ${line.slice(0, 40)}`);
    return { voice: voiceOf.get(m[1])!, pitch: 0, text: m[2].trim() };
  });
  jobs.push({ kind: "mock", title: it.title, name: id, out: `public/audio/is/practice/${id}.mp3`, url: `/audio/is/practice/${id}.mp3`, rate: RATE[it.exam], turns });
}
const used = Object.keys(DIALOGUES).filter((t) => jobs.some((j) => j.title === t));
if (used.length !== Object.keys(DIALOGUES).length) throw new Error(`a dialogue title was not found: ${Object.keys(DIALOGUES).filter((t) => !used.includes(t))}`);
const spokenLabel = new RegExp(`^(${[...ALL_LABELS, "Kona", "Karl"].map(esc).join("|")}):`);
for (const j of jobs) for (const t of j.turns) {
  if (spokenLabel.test(t.text)) throw new Error(`${j.title}: a label would be spoken`);
  if (/\{\{\d+\}\}/.test(t.text)) throw new Error(`${j.title}: a gap marker would be spoken`);
  if (!t.text) throw new Error(`${j.title}: an empty turn`);
}
writeFileSync(join(process.cwd(), "scripts", "audio", "audio-jobs.json"), JSON.stringify(jobs, null, 2) + "\n");
const prac = jobs.filter((j) => j.kind === "practice").length;
console.log(`${jobs.length} clips (${prac} practice + ${jobs.length - prac} mock; scenes ${used.length}; gapped transcripts filled ${filled}; Gunnar-led ${jobs.filter((j) => j.turns[0].voice === GUNNAR).length}, Guðrún-led ${jobs.filter((j) => j.turns[0].voice === GUDRUN).length})`);
