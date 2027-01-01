# THE ICELANDIC LISTENER: clips that ear-check.py and short-clips.py could not confirm. The general models write near sounds for right Icelandic
# ("fitla" for "fylla"), so they left most of the clips open. This one was trained on Icelandic speech:
#   language-and-voice-lab/whisper-large-icelandic-62640-steps-967h-ct2 (Reykjavik University, CC BY 4.0). Used only here; it is not part of the site.
# It also repairs small faults by itself: alone it wrote the right text for 68 of 120 clips whose last quarter was gone, and for 11 of 120 with one
# wrong word (1 January 2027). So a clip passes only if ALL THREE hold, for every line:
#   1. LENGTH. The text is rendered once more; a clip shorter than 85% of that was cut off.
#   2. TEXT.   The listener, without any lead-in text, writes the sentence of the pack (compare rule: sounds.py).
#   3. RIVAL.  The nearest wrong text (one word replaced by its closest neighbour in the course) and what the general judge found too near are spoken by
#              the same voice. The clip must favour its own text over each of them by at least LEAN more than the rival's own recording does.
# Nobody has listened to a clip that passes here.
#
#   python scripts/audio/own-listener.py --model <folder>             → results into ear-check.json ("by" and the evidence)
#   python scripts/audio/own-listener.py --model <folder> --red 60    self-test: three faults planted on each of 60 clips must fail
#   python scripts/audio/own-listener.py --model <folder> --retake    for clips still open: the same text at another speed, with other marks or (a word) by
#                                                                     the other approved voice; the first take that passes goes to takes.json
import argparse
import concurrent.futures
import difflib
import importlib.util
import json
import os
import pathlib
import random
import re
import sys

import numpy as np

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
ROOT = pathlib.Path(__file__).resolve().parents[2]
A = ROOT / "scripts/teach/audio"
P = pathlib.Path(__file__).with_name("short-clips.py")
S = {"__file__": str(P), "__name__": "short_clips"}
exec(compile(re.sub(r"\nmain\(\)\s*$", "\n", P.read_text(encoding="utf-8")), str(P), "exec"), S)  # its helpers, not its run
E, load, trim, speak, spoken, NoVoice, LEAN, SR = (S[k] for k in ("E", "load", "trim", "speak", "spoken", "NoVoice", "LEAN", "SR"))
BY = "the Icelandic listener: length, text and nearest rival"
plain = lambda t: " ".join(re.findall(r"[^\W_]+", t.lower()))  # the listener was trained on text without capitals and marks
strip = lambda w: w.strip(".,!?:;—–\"'„“”()")


class Listener:
    def __init__(self, name):
        from faster_whisper import WhisperModel
        from faster_whisper.tokenizer import Tokenizer
        self.m = WhisperModel(name, **(dict(device="cuda", compute_type="int8_float16") if os.environ.get("EAR_DEVICE") == "cuda" else dict(device="cpu", compute_type="int8", cpu_threads=8)))
        self.tk = Tokenizer(self.m.hf_tokenizer, True, task="transcribe", language=E.LANG)

    def encode(self, y):
        from faster_whisper.audio import pad_or_trim
        return self.m.encode(pad_or_trim(self.m.feature_extractor(y)))

    def write(self, x):
        start = [*self.tk.sot_sequence, self.tk.no_timestamps]
        r = self.m.model.generate(self.encode(x), [start], beam_size=5, max_length=len(start) + 120, suppress_blank=True, suppress_tokens=[-1])[0]
        return self.tk.decode([t for t in r.sequences_ids[0] if t < self.tk.eot]).strip()

    def scores(self, x, texts):
        """how well each text fits the sound; a short clip is played three times"""
        n = max(1, min(3, int(28 * SR / (len(x) + 0.45 * SR))))
        g = np.zeros(int(SR * 0.45), dtype=np.float32)
        y = np.concatenate([q for _ in range(n) for q in (x, g)])
        enc, out = self.encode(y), {}
        for t in texts:
            r = self.m.model.align(enc, self.tk.sot_sequence, [self.tk.encode(" " + " ".join([plain(t)] * n))], max(1, int(len(y) / 160)))[0]
            out[t] = float(np.log(np.maximum(r.text_token_probs, 1e-9)).sum()) / n
        return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--red", type=int, default=0)
    ap.add_argument("--retake", action="store_true")
    ap.add_argument("--only", default="", help="id,id")
    a = ap.parse_args()
    read = lambda p: json.loads(p.read_text(encoding="utf-8"))
    jobs, renders, report = read(A / "jobs.json")["jobs"], read(A / "renders.json"), read(A / "ear-check.json")
    clips = report["clips"]
    vocab = sorted({strip(w).lower() for j in jobs for x in j["lines"] for w in x["text"].split() if strip(w).isalpha() and len(strip(w)) > 1})

    SPELL = read(pathlib.Path(__file__).with_name("voice-spelling.json"))
    NAMES = [n for n in SPELL["letters"].values() if " " not in n]
    letters_in = lambda line: bool(re.search(r"(?:^|[,.:!?] )[^\W\d_](?=$|[,.])", line["text"])) and "say" in line
    # a letter is judged by its NAME (S = ess): that is what must be heard
    target = lambda line: line["say"] if letters_in(line) else line["text"]

    def voiced(z):
        """a rival is spoken with the same voice spellings as the clips"""
        return re.sub(r"[^\W\d_]+", lambda m: SPELL["words"].get(m[0], m[0]), z)

    def other_name(text):
        """the row of letters with one letter name replaced by the nearest other one"""
        ws, best = re.findall(r"[^\W\d_]+", text), (-1, None)
        for w in ws:
            if w in NAMES:
                for v in NAMES:
                    r = difflib.SequenceMatcher(None, w, v).ratio() + (0.5 if len(w) == len(v) == 1 else 0)
                    if v != w and r > best[0]:
                        best = (r, re.sub(rf"(?<!\w){w}(?!\w)", v, text, count=1))
        return best[1]

    def nearest(text):
        """the text with one word replaced by its closest neighbour that is another sound"""
        ws, best = text.split(), (0, None)
        for k, w in enumerate(ws):
            c = strip(w)
            if c.lower() not in vocab:
                continue
            for v in difflib.get_close_matches(c.lower(), vocab, 6, 0.3):
                new = " ".join([*ws[:k], w.replace(c, v.capitalize() if c[0].isupper() else v), *ws[k + 1:]])
                r = difflib.SequenceMatcher(None, c.lower(), v).ratio()
                if r > best[0] and v != c.lower() and not E.same(text, new):
                    best = (r, new)
        return best[1]

    def rivals(i, line, old):
        if letters_in(line):
            return [other_name(target(line))]
        found = [nearest(line["text"]), *re.findall(r"against (.+?): clip", old.get("evidence", ""))[:2], *([old["heard"]] if a.retake and not old["pass"] and old.get("heard") else [])]
        return [z for z in dict.fromkeys(found) if z and plain(z) and not E.same(line["text"], z)]

    def fetch(i, q, line, old):
        """everything the voice service has to say for one line"""
        zs = rivals(i, line, old)
        return speak(line.get("say", line["text"]), line), {z: speak(voiced(z), line) for z in zs}

    ear = Listener(a.model)

    def judge(x, line, fresh, control):
        n, m = spoken(x), spoken(fresh)
        if n < 0.85 * m:
            return False, f"{n:.2f} s, rendered again {m:.2f} s CUT SHORT", ""
        heard = ear.write(x)
        if not E.same(line["text"], heard, line["voice"]):
            return False, f"written: {heard}", heard
        if not control:
            return False, "no rival to compare with", heard
        t, ev, good = target(line), f"written: {heard}; {n:.2f} s, rendered again {m:.2f} s", True
        of = ear.scores(x, [t, *control])
        for z, y in control.items():
            c = ear.scores(y, [t, z])
            lean = (of[t] - of[z]) - (c[t] - c[z])
            ok = lean >= LEAN and (c[z] > c[t] or of[t] < of[z] or lean >= 2 * LEAN)
            ev += f"; against {z}: clip {of[t] - of[z]:+.1f}, its own recording {c[t] - c[z]:+.1f}{'' if ok else ' TOO NEAR'}"
            good = good and ok
        return good, ev, heard

    only = set(filter(None, a.only.split(",")))
    lines = [(j["id"], q, x, clips[j["id"]]["lines"][q]) for j in jobs if j["id"] in renders and (not only or j["id"] in only) for q, x in enumerate(j["lines"])]
    piece = lambda i, q: trim(load(ROOT / renders[i]["pieces"][q]))
    voices = concurrent.futures.ThreadPoolExecutor(5)

    if a.red:
        random.seed(31)
        todo = random.sample([l for l in lines if len(l[2]["text"].strip(" .!?")) > 1 and nearest(l[2]["text"])], a.red)

        def plant(l):
            i, q, line, old = l
            faster = {**line, "rate": f"{int(line.get('rate', '+0%').rstrip('%')) + 5:+d}%"}  # not the control recording itself
            ws = line["text"].split()
            x = piece(i, q)
            bad = [("NEAR", nearest(line["text"]), speak(nearest(line["text"]), faster)), ("CUT", "last quarter gone", x[: int(len(x) * 0.75)])]
            if len(ws) > 2:
                bad.append(("LAST", " ".join(ws[:-1]), speak(" ".join(ws[:-1]).rstrip(" ,;:—"), line)))
            return l, x, fetch(i, q, line, old), bad

        right, count, blind = 0, {}, 0
        for f in concurrent.futures.as_completed([voices.submit(plant, l) for l in todo]):
            try:
                (i, q, line, old), x, (fresh, control), bad = f.result()
            except NoVoice as e:
                print("NOT PLANTED", e, flush=True)
                continue
            ok, ev, _ = judge(x, line, fresh, control)
            right += ok
            print(f"{'RIGHT CLIP PASSES' if ok else 'RIGHT CLIP STAYS OPEN'} {i} {line['text']} · {ev}", flush=True)
            for kind, what, y in bad:
                passed, e, _ = judge(y, line, fresh, control)
                c = count.setdefault(kind, [0, 0])
                c[0] += 1
                c[1] += not passed
                if passed:
                    blind += 1
                    print(f"BLIND {kind} {i} {line['text']} ← {what} · {e}", flush=True)
        print(f"right clips confirmed: {right} of {len(todo)}; faults caught: " + ", ".join(f"{k} {c[1]} of {c[0]}" for k, c in sorted(count.items())))
        print("OWN LISTENER --red:", "all planted faults caught" if count and not blind else f"{blind} NOT caught")
        sys.exit(0 if count and not blind else 1)

    if a.retake:
        path = pathlib.Path(__file__).with_name("takes.json")
        takes = read(path) if path.exists() else {}
        roles = dict(re.findall(r'^  ([FM]1): "([\w-]+)"', (ROOT / "src/lib/teach/product.ts").read_text(encoding="utf-8"), re.M))
        letters = lambda t: len(re.findall(r"\b\w\b", t)) >= 3 or len(t) == 1  # names of letters are not words: no listener writes them
        todo = [l for l in lines if not clips[l[0]]["pass"] and l[0] not in takes and not letters(l[2]["text"])]

        def cands(line):
            t = line["text"]
            if line.get("rate") == "-20%":  # a word card
                cap = t[0].upper() + t[1:] + "."
                return [{"role": "M1", "rate": "-20%"}, {"rate": "-35%"}, {"role": "M1", "rate": "-35%"}, {"rate": "-20%", "say": t + "!"}, {"role": "M1", "rate": "-20%", "say": cap}, {"rate": "-5%"}]
            calm = t.replace("!", ".")
            return [{"rate": "-10%"}, {"rate": "-20%"}, {"rate": "+0%"}, *([{"rate": "-10%", "say": calm}] if calm != t else []), {"rate": "-15%", "say": t.replace(", ", " ") if ", " in t else t.rstrip(".!?") + "..."}]

        def take(l, c):
            line = {**l[2], "rate": c["rate"], **({"voice": roles[c["role"]]} if "role" in c else {}), **({"say": voiced(c["say"])} if "say" in c else {})}
            return line, speak(line.get("say", line["text"]), line)

        rival_voices = concurrent.futures.ThreadPoolExecutor(4)
        waiting = [(l, [(c, voices.submit(take, l, c)) for c in cands(l[2]) if c != {"rate": l[2].get("rate", "+0%")}]) for l in todo]
        for n, (l, futures) in enumerate(waiting, 1):
            tried = []
            for c, f in futures:
                if l[0] in takes:
                    f.cancel()
                    continue
                try:
                    line, x = f.result()
                    heard = ear.write(x)
                    if not E.same(line["text"], heard, line["voice"]):  # most takes end here, before any rival has to be spoken
                        tried.append(f"written: {heard}")
                        continue
                    zs = rivals(l[0], line, l[3])
                    ok, ev, _ = judge(x, line, x, dict(zip(zs, rival_voices.map(lambda z: speak(z, line), zs))))  # length: checked when the finished file is heard
                except NoVoice as e:
                    tried.append(f"no voice {e}")
                    continue
                tried.append(ev)
                if ok:
                    takes[l[0]] = {**c, "evidence": ev}
                    path.write_text(json.dumps(takes, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            print(f"{n}/{len(todo)} {'TAKE ' + json.dumps(takes[l[0]], ensure_ascii=False) if l[0] in takes else 'NONE'} {l[0]} {l[2]['text']} · {len(tried)} tried · {tried[0][:120]}", flush=True)
        print("END", len(takes), "takes of", len(todo))
        return

    # kept as it goes, by file: a stopped run carries on
    log = A / "own-listener.heard.jsonl"
    done = {(r[0], r[1], r[2]): r[3] for r in map(json.loads, log.read_text(encoding="utf-8").splitlines())} if log.exists() else {}
    key = lambda l: (l[0], l[1], clips[l[0]]["sha"])
    todo = [l for l in lines if not clips[l[0]]["pass"] and clips[l[0]]["lengthOk"] and not l[3]["pass"]]
    left = [l for l in todo if key(l) not in done]
    print(len(todo), "lines open,", len(left), "to hear", flush=True)
    for c, (l, f) in enumerate([(l, voices.submit(fetch, *l)) for l in left], 1):
        try:
            fresh, control = f.result()
        except NoVoice as e:
            print("SKIP", l[0], e, flush=True)
            continue
        ok, ev, heard = judge(piece(l[0], l[1]), l[2], fresh, control)
        done[key(l)] = {"pass": ok, "evidence": ev, "heard": heard}
        with log.open("a", encoding="utf-8") as out:
            out.write(json.dumps([*key(l), done[key(l)]], ensure_ascii=False) + "\n")
        print(f"{c}/{len(left)} {'PASS' if ok else 'FAIL'} {l[0]} {l[2]['text']} · {ev}", flush=True)
    for l in todo:
        r = done.get(key(l))
        if r:
            l[3].update({"pass": r["pass"], "evidence": r["evidence"], **({"heard": r["heard"]} if r["heard"] else {}), **({"by": BY} if r["pass"] else {})})
            clips[l[0]]["pass"] = clips[l[0]]["lengthOk"] and all(x["pass"] for x in clips[l[0]]["lines"])
    (A / "ear-check.json").write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    ok = sum(c["pass"] for c in clips.values())
    print(f"ear check with the Icelandic listener: {ok}/{len(clips)} pass")


main()
