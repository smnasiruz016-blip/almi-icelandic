// RR-446 · render gate: EVERY bank item renders without throwing, through the same components practice uses
// (ObjectiveTask in PracticeRunner, ProductiveComposer), and every mock form's runner renders.
//
//   npx tsx scripts/gates/rr446-render.tsx            GREEN, or exit 1 listing each item that throws
//   npx tsx scripts/gates/rr446-render.tsx --red      renders the objective items with ObjectiveTask as it was on main
//                                                     before RR-446 (git show c70cd20); exit 0 only if that copy CRASHES
//                                                     on the C1 listening cloze and on the 8 option-less TRUE_FALSE items
//
// Why: the CEFR C1 listening cloze "Ávarp til samstarfsfólks" has no passage (its gapped text is the transcript) and
// threw undefined.split; 8 TRUE_FALSE items have no options and threw undefined.map. Both broke practice pages.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { getItems, stableItemId, type IcelandicItemSeed } from "../../src/lib/is/items";
import { isObjectiveTask } from "../../src/lib/is/types";
import { MOCK_FORMS, LISTEN_READ_SECONDS, mockItemsOf, toClientItem } from "../../src/lib/is/mocks";
import { ObjectiveTask } from "../../src/components/is/ObjectiveTask";
import { PracticeRunner } from "../../src/components/is/PracticeRunner";
import { ProductiveComposer } from "../../src/components/is/ProductiveComposer";
import { MockFormRunner } from "../../src/components/is/MockFormRunner";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BEFORE = "c70cd20";
const runnerItem = (it: IcelandicItemSeed) => ({
  id: stableItemId(it), title: it.title, prompt: it.prompt, exam: it.exam, skill: it.skill, taskType: it.taskType,
  cefr: it.cefr, payload: it.payload, maxPoints: it.maxPoints,
});
const items = getItems({});
const tryRender = (label: string, el: () => unknown, fails: string[]) => {
  try {
    const html = renderToString(el() as never);
    if (!html) fails.push(`${label}: rendered nothing`);
  } catch (e) {
    fails.push(`${label}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  }
};

async function main() {
  const red = process.argv.includes("--red");
  const fails: string[] = [];
  let Objective: ComponentType<never> = ObjectiveTask as never;
  const tmp = join(ROOT, "scripts", "gates", ".rr446-red");
  if (red) {
    // ObjectiveTask as it was before RR-446; its TtsAudio import becomes a stub (the crash is in the task bodies)
    const old = execFileSync("git", ["show", `${BEFORE}:src/components/is/ObjectiveTask.tsx`], { cwd: ROOT, encoding: "utf8", windowsHide: true })
      .replace(/^import \{ TtsAudio \} from "\.\/TtsAudio";$/m, "const TtsAudio = (_: { transcript: string }) => null;");
    // the temp copy sits outside the tsconfig, so it compiles with classic JSX: React must be in scope
    const withReact = `import * as React from "react";\n${old}`;
    mkdirSync(tmp, { recursive: true });
    writeFileSync(join(tmp, "ObjectiveTask.tsx"), withReact);
  }
  try {
    if (red) Objective = (await import(pathToFileURL(join(tmp, "ObjectiveTask.tsx")).href)).ObjectiveTask;
    const typesSeen = new Set<string>();
    for (const it of items) {
      typesSeen.add(`${it.skill}/${it.taskType}`);
      const label = `${it.exam} ${it.skill} ${it.taskType} "${it.title}"`;
      if (isObjectiveTask(it.taskType)) {
        tryRender(label, () => createElement(Objective, { item: runnerItem(it), disabled: false, onChange: () => {} } as never), fails);
        if (!red) tryRender(`${label} (PracticeRunner)`, () => createElement(PracticeRunner, { examName: it.exam, skill: it.skill, items: [runnerItem(it)] }), fails);
      } else if (!red) {
        tryRender(label, () => createElement(ProductiveComposer, { examName: it.exam, skill: it.skill, items: [runnerItem(it)] as never }), fails);
      }
    }
    if (red) {
      const c1 = fails.some((f) => f.includes("Ávarp til samstarfsfólks") && /split/.test(f));
      const tf = fails.filter((f) => / TRUE_FALSE /.test(f) && /map/.test(f)).length;
      for (const x of fails) console.log(`  RED  ${x}`);
      if (c1 && tf === 8 && fails.length === 9) { console.log(`\n✓ the pre-RR-446 ObjectiveTask crashes on the C1 listening cloze and on ${tf} TRUE_FALSE items: this gate catches it`); return; }
      console.error(`\n✗ the old ObjectiveTask did not crash as expected (C1 cloze ${c1}, TRUE_FALSE ${tf} of 8, ${fails.length} failures in all, expected 9)`);
      process.exitCode = 1;
      return;
    }
    for (const f of MOCK_FORMS)
      tryRender(`mock ${f.slug}`, () => createElement(MockFormRunner, { form: f, items: mockItemsOf(f).map(toClientItem), readSeconds: LISTEN_READ_SECONDS }), fails);
    console.log(`\n=== RR-446 render gate — ${items.length} bank items (${[...typesSeen].length} skill/task types) · ${MOCK_FORMS.length} mock forms ===`);
    if (fails.length) { for (const x of fails) console.error(`  ✗ ${x}`); console.error(`\n✗ ${fails.length} render failure(s)`); process.exitCode = 1; return; }
    console.log(`✓ every bank item renders (objective through ObjectiveTask and PracticeRunner, writing/speaking through ProductiveComposer); every mock form renders`);
  } finally {
    if (red) rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
