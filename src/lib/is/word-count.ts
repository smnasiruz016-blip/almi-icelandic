// RR-456 · a word must contain a letter or a digit (the Goethe #38 rule). Before, the mock counter split on spaces and
// counted every piece, so a lone dash was a word: "Ég bý í Reykjavík — það er gott." showed 8 words for 7.
// Gate: scripts/gates/rr456-word-rule.mts.
//
// RR-458b D1 · every writing target in AlmiIcelandic is in WORDS. The bank's `charBand` (named for characters) holds word
// numbers: A1 20–60, A2 40–120, B2 150–300, C1 250–450, HÍ 150–300; as characters a C1 argumentative essay would be about
// 60 words. The real Ríkisborgarapróf sets no word or character limit: each of its two writing tasks asks for "at least 5
// sentences" (sample test, island.is, read 18 Dec 2026). So the counters count words, and the targets say "words".
// RR-458b D2 · the AI feedback floor counts real words only (as almi-danish #22): a row of dashes never reaches the AI.
// Gate: scripts/gates/rr458-words.mts.

const IS_WORD = /[\p{L}\p{N}]/u;
const realWords = (text: string) => text.split(/\s+/).filter((t) => IS_WORD.test(t));

/** The unit of every writing target (bank `charBand`, pack `wordRange`). */
export const BAND_UNIT = "words";

/** Words as a learner counts them: whitespace-separated pieces that contain a letter or a digit. */
export function countWords(text: string): number {
  return realWords(text).length;
}

/** The AI feedback floor: at least this many characters of real words (dashes, dots and extra spaces do not count). */
export const MIN_GRADE_CHARS = 20;

/** Characters of the answer's real words, joined by one space: what the AI floor measures. */
export function gradableLength(text: string): number {
  return realWords(text).join(" ").length;
}

/** True when an answer is long enough, in real words, to be sent for AI feedback. */
export const isGradable = (text: string) => gradableLength(text) >= MIN_GRADE_CHARS;

/** The real Ríkisborgarapróf's own writing rule, for each of its two tasks (shown beside the practice target). */
export const CITIZENSHIP_WRITING_RULE = "The real test asks for at least 5 sentences in each writing task.";
