import { FurnishControl } from "../furniture/FurnishControl";
import { ScaleSlider } from "../furniture/ScaleSlider";

/** Furnish tab: the AI proposes placements for every room; each is checked locally before it is used. */
export function FurnishTab() {
  return (
    <section aria-label="Furnish" className="space-y-4">
      <p className="text-[11px] leading-relaxed text-slate-400">
        The AI suggests one primary piece per room. Every placement is validated against room bounds, walls and door clearances, and the app falls back to a geometry-based layout if the AI is unavailable.
      </p>
      <FurnishControl />
      <ScaleSlider />
    </section>
  );
}
