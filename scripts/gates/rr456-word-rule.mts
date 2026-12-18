// RR-456 gate: a word must contain a letter or a digit, the same rule as AlmiGoethe #38, in every word counter.
//
//   R1 RULE     countWords() counts only whitespace-separated pieces with a letter or digit: a lone dash, dot or bullet is
//               not a word ("Ég bý í Reykjavík — það er gott." = 7)
//   R2 NO COPY  no file under src counts words its own way: no split(/\s+/)…length, no match(/\S+/g) (RR-456 found
//               exactly that in src/components/is/MockFormRunner.tsx)
//   R3 USES     src/components/is/MockFormRunner.tsx counts with countWords() from @/lib/is/word-count
//
//   npx tsx scripts/gates/rr456-word-rule.mts              → GREEN or RED with the rule that failed
//   npx tsx scripts/gates/rr456-word-rule.mts --red=all    → each injected fault must turn the gate RED by its own rule
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { countWords } from "../../src/lib/is/word-count";

const ROOT = join(import.meta.dirname, "..", "..");
const COUNTER = "src/components/is/MockFormRunner.tsx";
interface World { files: Map<string, string>; count: (s: string) => number }

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(relative(ROOT, p).replace(/\\/g, "/"));
  }
  return out;
}
function load(): World {
  const files = new Map(walk(join(ROOT, "src")).map((p) => [p, readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n")] as [string, string]));
  return { files, count: countWords };
}

// a whitespace word count that keeps every piece: what RR-456 removed
const INLINE = /split\(\/\\s\+\/\)(\.filter\(Boolean\))?\.length|match\(\/\\S\+\/g\)/;

function check(w: World): [string, string][] {
  const bad: [string, string][] = [];
  const cases: [string, number][] = [
    ["", 0], ["   ", 0], ["Ég bý í Reykjavík — það er gott.", 7], ["— – - … • *", 0], ["a - b", 2],
    ["e-mail 12 kr.", 3], ["1) ok", 2], ["  two\n\nlines  ", 2],
  ];
  for (const [t, n] of cases) if (w.count(t) !== n) bad.push(["R1", `countWords(${JSON.stringify(t)}) = ${w.count(t)}, expected ${n}`]);
  for (const [p, s] of w.files) {
    if (p === "src/lib/is/word-count.ts") continue;
    for (const line of s.split("\n")) if (INLINE.test(line)) bad.push(["R2", `${p} counts words its own way: ${line.trim().slice(0, 80)}`]);
  }
  const c = w.files.get(COUNTER);
  if (!c) bad.push(["R3", `${COUNTER} is gone: update this gate`]);
  else {
    if (!c.includes(`from "@/lib/is/word-count"`) || !/\bcountWords\b/.test(c.replace(/^import[^\n]*\n/gm, ""))) bad.push(["R3", `${COUNTER} does not count with countWords() from @/lib/is/word-count`]);
  }
  return bad;
}

const FAULTS: Record<string, [string, (w: World) => void]> = {
  "count-dash": ["R1", (w) => { w.count = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0); }],
  "count-chars": ["R1", (w) => { w.count = (s) => s.trim().length; }],
  "inline-copy": ["R2", (w) => { w.files.set("src/x-fault.tsx", "const n = text.trim().split(/\\s+/).length;"); }],
  "inline-match": ["R2", (w) => { w.files.set("src/x-fault.ts", "const n = t.match(/\\S+/g)?.length ?? 0;"); }],
  "counter-own": ["R3", (w) => { const s = w.files.get(COUNTER)!; w.files.set(COUNTER, s.split("\n").filter((l) => !l.includes('from "@/lib/is/word-count"')).join("\n")); }],
};

const red = process.argv.find((a) => a.startsWith("--red="))?.slice(6);
if (red) {
  const names = red === "all" ? Object.keys(FAULTS) : red.split(",");
  let ok = 0;
  for (const n of names) {
    const [rule, inject] = FAULTS[n];
    const w = load();
    inject(w);
    const hit = check(w).filter(([r]) => r === rule);
    if (hit.length) { ok++; console.log(`RED   --red=${n.padEnd(13)} → ${rule}  ${hit[0][1]}`); } else console.log(`✗ --red=${n} did NOT turn ${rule} red`);
  }
  if (ok !== names.length) process.exit(1);
  console.log(`✓ all ${ok} injected fault(s) turned the gate RED by their own rule`);
} else {
  const w = load();
  console.log(`=== RR-456 word-rule gate — ${w.files.size} source files ===`);
  const bad = check(w);
  if (bad.length) { for (const [r, m] of bad.slice(0, 20)) console.error(`✗ ${r}  ${m}`); console.error(`RED — ${bad.length} problem(s)`); process.exit(1); }
  console.log("✓ R1 a word holds a letter or digit · R2 no file counts words its own way · R3 the counter uses the shared rule");
}
