import { useState } from "react";
import { Box, FileCode2 } from "lucide-react";
import { buildDxf } from "../../domain/production/cad/dxf";
import { buildStl } from "../../domain/production/cad/stl";
import { saveFile, type ExportExtension } from "../../services/exportService";
import { useStairStore } from "../../state/stairStore";
import { Button } from "../../shared/ui/Button";

/** CAD/CAM hand-off: 2D DXF (plan and elevation) and 3D STL, both in project-native units. */
export function ExportsCard() {
  const design = useStairStore((s) => s.design);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const exportFile = async (filename: string, extension: ExportExtension, build: () => string) => {
    setBusy(true);
    setMessage(null);
    setError(null);
    const r = await saveFile(filename, extension, build());
    setBusy(false);
    if (!r.ok) setError(r.error.message);
    else if (r.value) setMessage(`Saved ${r.value}.`);
  };

  const unit = design.units === "imperial" ? "inches" : "millimetres";
  return (
    <section aria-label="CAD export" className="rounded-xl border border-line/70 bg-black/15 p-3">
      <h3 className="text-[11px] font-semibold text-slate-200">CAD / CAM export</h3>
      <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
        Coordinates are written in project units ({unit}). DXF carries plan and elevation geometry; STL is a closed 3D mesh with no embedded units.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button disabled={busy} onClick={() => void exportFile("stairs-ladders.dxf", "dxf", () => buildDxf(design))}>
          <FileCode2 className="mr-1 inline h-3.5 w-3.5" />
          Export DXF
        </Button>
        <Button disabled={busy} onClick={() => void exportFile("stairs-ladders.stl", "stl", () => buildStl(design))}>
          <Box className="mr-1 inline h-3.5 w-3.5" />
          Export STL
        </Button>
        {message ? (
          <span role="status" className="text-[10px] text-slate-400">
            {message}
          </span>
        ) : null}
        {error ? (
          <span role="alert" className="text-[10px] text-rose-300">
            {error}
          </span>
        ) : null}
      </div>
    </section>
  );
}
