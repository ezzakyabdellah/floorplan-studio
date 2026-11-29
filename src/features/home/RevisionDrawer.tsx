import { useState } from "react";
import { useProjectStore } from "../../state/projectStore";
import { Button } from "../../shared/ui/Button";
import { Panel } from "../../shared/ui/Panel";

export function RevisionDrawer() {
  const { current, revisions, saveRevision, restoreRevision, saveError } = useProjectStore();
  const [label, setLabel] = useState("");

  if (!current) return null;

  return (
    <Panel className="max-w-md space-y-3">
      <h2 className="text-base font-semibold">Revisions — {current.summary.name}</h2>
      {saveError ? <p className="text-xs text-red-300">{saveError}</p> : null}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void saveRevision(label).then(() => setLabel(""));
        }}
      >
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={`Revision ${revisions.length + 1}`}
          aria-label="Revision label"
          className="flex-1 rounded border border-line bg-panel-raised px-2 py-1 text-sm"
        />
        <Button type="submit">Save revision</Button>
      </form>
      <ul className="space-y-1">
        {[...revisions].reverse().map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate">
              {r.label} <span className="text-[11px] text-slate-500">{new Date(r.savedAt).toLocaleString()}</span>
            </span>
            <Button
              onClick={() => {
                if (window.confirm(`Restore "${r.label}"? Unsaved work since then is replaced.`)) void restoreRevision(r.id);
              }}
            >
              Restore
            </Button>
          </li>
        ))}
        {revisions.length === 0 ? <li className="text-sm text-slate-500">No revisions yet.</li> : null}
      </ul>
    </Panel>
  );
}
