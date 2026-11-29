import { Panel } from "../shared/ui/Panel";

export function FatalScreen({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <Panel className="max-w-xl space-y-3 border-red-500/40">
        <h1 className="text-lg font-semibold">FloorPlan Studio could not start</h1>
        <p className="text-sm text-slate-400">The local database could not be opened.</p>
        <pre className="whitespace-pre-wrap break-words text-xs text-red-300">{message}</pre>
      </Panel>
    </div>
  );
}
