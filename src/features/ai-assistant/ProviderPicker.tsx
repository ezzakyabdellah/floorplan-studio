import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { useAiStore } from "../../state/aiStore";
import { useSettingsStore } from "../../state/settingsStore";
import { cn } from "../../shared/ui/cn";

const OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "gemini", label: "Gemini" },
  { value: "ollama", label: "Ollama" },
] as const;

/** Provider preference (persisted) with the live status of whichever provider is in use. */
export function ProviderPicker() {
  const preference = useSettingsStore((s) => s.settings["ai.providerPreference"]);
  const setSetting = useSettingsStore((s) => s.set);
  const { status, checking, refreshStatus } = useAiStore();

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus, preference]);

  return (
    <div className="space-y-1.5 border-b border-line px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <div role="group" aria-label="AI provider" className="flex gap-1 rounded-lg border border-line bg-black/25 p-0.5">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={preference === o.value}
              onClick={() => void setSetting("ai.providerPreference", o.value)}
              className={cn("rounded-md px-2.5 py-1 text-[11px] font-medium", preference === o.value ? "bg-accent/15 text-accent" : "text-slate-400 hover:text-slate-200")}
            >
              {o.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void refreshStatus()} aria-label="Re-check AI status" className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-slate-200">
          <RefreshCw className={cn("h-3.5 w-3.5", checking && "animate-spin")} />
        </button>
      </div>
      <p role="status" className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", status?.online ? "bg-emerald-400" : "bg-amber-400")} />
        {status
          ? `${status.provider === "gemini" ? "Gemini" : "Ollama"} · ${status.online ? "ready" : status.error ?? "offline"}${status.models.length ? ` · ${status.models[0]}` : ""}`
          : "Checking…"}
      </p>
    </div>
  );
}
