// The course pages. The shared teaching engine (src/teach) is a copy and is never changed here; where it names a fill colour for text,
// globals.css gives that class this site's readable text colour (checked by scripts/seo/health-gate.mjs).
import { AccentBar } from "./AccentBar";

export default function LearnLayout({ children }: { children: React.ReactNode }) {
  return <><div className="teach">{children}</div><AccentBar /></>;
}
