// RR-456 · a word must contain a letter or a digit (the Goethe #38 rule). Before, the mock counter split on spaces and
// counted every piece, so a lone dash was a word: "Ég bý í Reykjavík — það er gott." showed 8 words for 7.
// Gate: scripts/gates/rr456-word-rule.mts.

/** Words as a learner counts them: whitespace-separated pieces that contain a letter or a digit. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}
