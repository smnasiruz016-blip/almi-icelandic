// ARABIC ADDRESS GATE. An Arabic instruction must not speak to men only: "اختر" (choose, to a man) is written "المطلوب: اختيار …".
// Reads the served bundle, every Arabic text of it except what quotes the lesson's own English (word meanings, answer choices, «…», the word after "تعني", means).
// RED when a masculine command from the list stands in such a text, or when the bundle holds no Arabic at all.
// Run: node scripts/gates/arabic-address.mjs [--red] [--pack=<folder of a pack>]
import { readFileSync } from "node:fs";
import { join } from "node:path";

const COMMANDS = ("اختر اكتب استمع رتّب رتب اقرأ قل استعمل احفظ ضع انظر أكمل أجب تذكّر لاحظ انتبه كرّر كرر ادفع اسحب استخدم أضف احذف تحذف غيّر ابدأ "
  + "اسأل قارن راجع اتصل اذهب افتح أغلق اضغط حاول تكلّم تحدّث فكّر انطق اجعل خذ املأ ابحث تعلّم اعلم اعرف انتقل اطلب").split(" ");
// a letter or a vowel mark on either side makes it another word; و and ف may be joined to the front
const RULE = new RegExp(`(?:^|[^\\p{L}\\p{M}])[وف]?(${COMMANDS.join("|")})(?![\\p{L}\\p{M}])`, "u");
// the same letters, not a command: "the site that REVIEWED the page", "this course TEACHES …"
const NOT_A_COMMAND = /الذي راجع |تعلّم المدارس |تعلّم هذه الدورة|هذه الدورة تعلّم|وتعلّم\s+(?:«[^»]*»\s*)?للفهم/gu;
// "THE SCHOOLS TEACH …" (unit 3) is a statement, too.
/** Said to a man and to a woman: "خذ / خذي". */
const BOTH = /(\p{L}[\p{L}\p{M}]*) \/ \1ي/gu;
// "وانتبه" (take care, to a man): a real fault of pack 2026-12-29.2, reported to the coordinator. When a new pack mends it, this gate asks for the line to go.
const KNOWN = [{ where: ".lessons[a1-04-dagur].grammar[g4-morgunn].explain", word: "انتبه" }];
const QUOTES = new Set(["gloss", "options", "choices", "translation", "meaning"]);

const texts = (o, path = "", out = []) => {
  if (Array.isArray(o)) o.forEach((x, i) => texts(x, `${path}[${o[i]?.id ?? i}]`, out));
  else if (o && typeof o === "object") for (const k in o) {
    if (QUOTES.has(k)) continue;
    if (k === "ar" && typeof o[k] === "string") out.push([path, o[k]]); else texts(o[k], `${path}.${k}`, out);
  }
  return out;
};
const check = (data) => {
  const all = texts(data);
  if (!all.length) return ["the bundle holds no Arabic text"];
  return all.flatMap(([p, s]) => { const m = RULE.exec(s.replace(/«[^»]*»/g, " ").replace(/تعني \p{L}[\p{L}\p{M}]*/gu, " ").replace(NOT_A_COMMAND, " ").replace(BOTH, " ")); return m ? [`${p}: "${m[1]}" in "${s.slice(0, 90)}"`] : []; });
};

const pack = process.argv.find((a) => a.startsWith("--pack="))?.slice(7);
const j = (f) => JSON.parse(readFileSync(f, "utf8"));
const data = pack ? ["a1.json", "placement.json", "placement-policy.json"].map((f) => j(join(pack, f))) : j(join(process.cwd(), "src/data/teach/bundle.json"));
const all = check(data), hit = (k, f) => f.includes(`${k.where}: "${k.word}"`);
const found = [...all.filter((f) => !KNOWN.some((k) => hit(k, f))), ...(texts(data).length ? KNOWN.filter((k) => !all.some((f) => hit(k, f))).map((k) => `the known fault ${k.where} "${k.word}" is gone from the pack: take it off the list`) : [])];
if (!process.argv.includes("--red")) {
  for (const f of found.slice(0, 20)) console.log(`FAIL ${f}`);
  console.log(found.length ? `ARABIC ADDRESS: RED, ${found.length} text(s)` : `ARABIC ADDRESS: GREEN, ${texts(data).length} Arabic texts, no masculine-only command${KNOWN.length ? ` (${KNOWN.length} known fault of the pack, reported)` : ""}`);
  process.exit(found.length ? 1 : 0);
}
if (found.length) { console.log("ARABIC ADDRESS --red: FAIL, the clean run is not green"); process.exit(1); }
const PLANTS = [
  ["a plain command", { ar: "اختر الكلمة الصحيحة." }, true],
  ["a command after a full stop", { ar: "الجواب صحيح. اكتب الجملة." }, true],
  ["a command joined to «and»", { ar: "المطلوب قراءة الجملة واكتب الجواب." }, true],
  ["an empty bundle", {}, true],
  ["CONTROL: the neutral form", { ar: "المطلوب: اختيار الكلمة الصحيحة." }, false],
  ["CONTROL: a site that reviewed its page", { ar: "يقول الموقع (الذي راجع الصفحة في مايو) ذلك." }, false],
  ["CONTROL: this course teaches", { ar: "وتعلّم هذه الدورة صيغ فرنسا." }, false],
  ["CONTROL: the schools teach", { ar: "تعلّم المدارس اللغة للأجانب." }, false],
  ["CONTROL: said to both", { ar: "«Tire a senha» (خذ / خذي رقم الدور)." }, false],
  ["«learn» as a command", { ar: "تعلّم الكلمات." }, true],
  ["«review» as a command", { ar: "راجع الصفحة." }, true],
  ["CONTROL: a quoted sentence", { ar: "المطلوب ترجمة «افتح الباب»." }, false],
  ["CONTROL: a meaning inside a sentence", { ar: "كلمة PUSH تعني ادفع الباب." }, false],
  ["CONTROL: «you mention» and «clause» are other words", { ar: "أن تذكر اسمك. أيّ فصل يأتي هنا؟" }, false],
  ["CONTROL: the meaning of a sign", { ar: "على الباب", gloss: { ar: "ادفع (الباب إلى الأمام)" } }, false],
];
let blind = 0;
for (const [name, plant, bad] of PLANTS) if ((check({ prompt: plant }).length > 0) !== bad) { blind++; console.log(`BLIND ${name}`); }
console.log(blind ? `ARABIC ADDRESS --red: FAIL, ${blind} wrong` : `ARABIC ADDRESS --red: 6 planted faults caught, 9 controls pass`);
process.exit(blind ? 1 : 0);
