import type { MaterialLine } from "../../domain/production/bom";
import { formatLength } from "../../domain/stairs/units";
import type { ProjectState } from "../../domain/stairs/types";

/** The deterministic bill of materials. Quantities are preliminary; cut references are geometric. */
export function MaterialsTable({ lines, units, displayUnit }: { lines: MaterialLine[]; units: ProjectState["units"]; displayUnit: ProjectState["displayUnit"] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line/70">
      <table aria-label="Bill of materials" className="w-full min-w-[680px] border-collapse text-left text-[10px]">
        <thead className="bg-black/25 text-[9px] uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-3 py-2">Item</th>
            <th className="px-3 py-2">Material</th>
            <th className="px-3 py-2 text-right">Qty</th>
            <th className="px-3 py-2">Cut reference</th>
            <th className="px-3 py-2">Stock</th>
            <th className="px-3 py-2">Notes</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-t border-line/60 align-top">
              <td className="px-3 py-2 font-medium text-slate-200">{line.item}</td>
              <td className="px-3 py-2 text-slate-400">{line.material}</td>
              <td className="px-3 py-2 text-right font-mono text-slate-200">
                {line.quantity} {line.unit}
              </td>
              <td className="px-3 py-2 font-mono text-slate-300">{line.cutLength === null ? "—" : formatLength(line.cutLength, units, displayUnit)}</td>
              <td className="px-3 py-2 text-slate-400">{line.stockProfile ?? "—"}</td>
              <td className="max-w-xs px-3 py-2 leading-relaxed text-slate-500">{line.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
