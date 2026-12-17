"use client";

// RR-446 · practice listening audio: a clip pre-rendered ONCE with a free Edge voice (scripts/audio/render-edge.py) and
// bundled at /audio/is/practice/<item id>.mp3. It replaces TtsAudio (the browser's own speech voice, which sounded
// different on every device and was missing on some). Nothing is rendered at runtime.
// Practice may be replayed and the transcript may be shown on request (the timed mock plays once: PlayOnceFragment).
import { useState } from "react";

export const practiceClipUrl = (itemId: string) => `/audio/is/practice/${itemId}.mp3`;

export function PracticeAudio({ itemId, transcript }: { itemId: string; transcript: string }) {
  const [showText, setShowText] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div className="rounded-xl border border-almi-bg-peach bg-almi-bg-peach/40 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden className="text-lg">🎧</span>
        {failed ? (
          <span className="text-sm text-almi-text-muted">The audio could not load. Read the transcript below.</span>
        ) : (
          <audio
            controls
            preload="none"
            src={practiceClipUrl(itemId)}
            onError={() => setFailed(true)}
            className="min-h-[40px] w-full max-w-md"
          />
        )}
        <button
          type="button"
          onClick={() => setShowText((v) => !v)}
          className="text-sm font-semibold text-almi-coral hover:underline"
        >
          {showText ? "Hide transcript" : "Show transcript"}
        </button>
      </div>
      {/* a gapped transcript (listening cloze) shows its gaps as blanks, never the answers */}
      {(showText || failed) && <p className="mt-3 whitespace-pre-wrap text-sm text-almi-text">{transcript.replace(/\{\{\d+\}\}/g, "_____")}</p>}
    </div>
  );
}
