import { useEffect, useState } from "react";
import { useAiStore } from "../../state/aiStore";
import { Button } from "../../shared/ui/Button";
import { Panel } from "../../shared/ui/Panel";

export function AiLogViewer() {
  const { log, error, refreshLog, exportLog } = useAiStore();
  const [exported, setExported] = useState<string | null>(null);

  useEffect(() => {
    void refreshLog();
  }, [refreshLog]);

  return (
    <Panel className="max-w-3xl space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">AI activity log</h2>
        <div className="flex gap-2">
          <Button onClick={() => void refreshLog()}>Refresh</Button>
          <Button onClick={async () => setExported(await exportLog())}>Export JSONL</Button>
        </div>
      </div>
      {exported ? <p className="text-xs text-slate-400">Exported to {exported}</p> : null}
      {error ? <p className="text-xs text-red-300">{error}</p> : null}
      {log.length === 0 ? (
        <p className="text-sm text-slate-500">No AI activity yet.</p>
      ) : (
        <ul className="max-h-96 space-y-1 overflow-auto text-xs">
          {log.map((e) => (
            <li key={e.id} className="rounded border border-line bg-panel-raised px-2 py-1">
              <div className="flex justify-between gap-2 text-slate-400">
                <span>
                  {e.operation} · {e.provider}/{e.model}
                </span>
                <span>{new Date(e.ts).toLocaleString()}</span>
              </div>
              {/* AI output is rendered as plain text, never HTML. */}
              <p className={e.outcome === "error" ? "whitespace-pre-wrap text-red-300" : "line-clamp-3 whitespace-pre-wrap"}>
                {e.outcome === "error" ? e.error : e.output}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
