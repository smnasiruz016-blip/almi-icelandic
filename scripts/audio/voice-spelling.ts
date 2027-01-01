// THE ONE PLACE WHERE THE VOICE IS GIVEN OTHER LETTERS THAN THE SCREEN SHOWS (the list: voice-spelling.json).
//   letters  a capital letter that stands alone or in a row ("Ð", "A, Á, B.") is read by its Icelandic name; a word of one letter is not touched
//            ("Á hvaða hæð", "Í gær")
//   words    a word the voice says wrongly
// It runs on the text of EVERY clip, so a new sentence with one of these words cannot be forgotten. The screen always shows the written text.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const LIST = JSON.parse(readFileSync(join(process.cwd(), "scripts/audio/voice-spelling.json"), "utf8")) as { letters: Record<string, string>; words: Record<string, string> };
export const forVoice = (text: string): string =>
  text
    .replace(/(?<=^|[,.:!?] )\p{Lu}(?=$|[,.])/gu, (c) => LIST.letters[c] ?? c)
    .replace(/\p{L}+/gu, (w) => (Object.hasOwn(LIST.words, w) ? LIST.words[w] : w));
