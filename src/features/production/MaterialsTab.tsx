import { useMemo, useState } from "react";
import { Download, Layers3 } from "lucide-react";
import { materialManifestCsv } from "../../domain/production/bom";
import { cutOptimizationCsv } from "../../domain/production/cutOptimizer";
import { saveFile } from "../../services/exportService";
import { selectProduction } from "../../state/stairSelectors";
import { useStairStore } from "../../state/stairStore";
import { Button } from "../../shared/ui/Button";
import { AdvisorsCard } from "./AdvisorsCard";
import { ExportsCard } from "./ExportsCard";
import { CostCard } from "./CostCard";
import { CutPlan } from "./CutPlan";
import { MaterialsTable } from "./MaterialsTable";

/** Bill of materials, stock cutting plan and illustrative cost for the open design, with CSV export. */
export function MaterialsTab() {
  const design = useStairStore((s) => s.design);
  const plan = useMemo(() => selectProduction(design), [design]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const exportCsv = async (filename: string, csv: string) => {
    setBusy(true);
    const r = await saveFile(filename, "csv", csv);
    setBusy(false);
    // A cancelled dialog says nothing.
    setMessage(!r.ok ? r.error.message : r.value ? `Saved ${r.value}.` : null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 rounded-lg border border-accent/20 bg-accent/10 p-2 text-accent">
          <Layers3 className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-[13px] font-semibold text-slate-100">Bill of materials &amp; cut optimization</h2>
          <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">
            Deterministic preliminary quantities with geometric cut references. Verify stock grade, finish dimensions, allowances, fasteners, and connections before procurement.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy} onClick={() => void exportCsv("stairs-ladders-bom.csv", materialManifestCsv(plan.materials, design.units))}>
          <Download className="mr-1 inline h-3.5 w-3.5" />
          BOM CSV
        </Button>
        <Button disabled={busy} onClick={() => void exportCsv("stairs-ladders-cut-plan.csv", cutOptimizationCsv(plan.cuts, design))}>
          <Download className="mr-1 inline h-3.5 w-3.5" />
          Cut-plan CSV
        </Button>
        {message ? (
          <span role="status" className="text-[10px] text-slate-400">
            {message}
          </span>
        ) : null}
      </div>

      <MaterialsTable lines={plan.materials} units={design.units} displayUnit={design.displayUnit} />
      <CutPlan result={plan.cuts} units={design.units} displayUnit={design.displayUnit} />
      <CostCard estimate={plan.cost} />
      <ExportsCard />
      <AdvisorsCard />
    </div>
  );
}
