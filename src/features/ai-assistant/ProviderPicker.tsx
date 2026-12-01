import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { AiModelCatalog } from "../../domain/ai/ai.schema";
import { loadModelCatalog } from "../../services/ai/aiAdminService";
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

  const geminiModel = useSettingsStore((s) => s.settings["ai.geminiModel"]);
  const ollamaModel = useSettingsStore((s) => s.settings["ai.ollamaModel"]);
  const hasKey = useSettingsStore((s) => s.secrets?.geminiConfigured);
  const [catalog, setCatalog] = useState<AiModelCatalog | null>(null);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus, preference]);

  useEffect(() => {
    void loadModelCatalog().then((r) => setCatalog(r.ok ? r.value : null));
  }, [hasKey, preference]);

  // The model of whichever provider is in use. Gemini lists what the account offers; Ollama lists installed models.
  const gemini = status?.provider === "gemini";
  const listed = (gemini ? catalog?.gemini : catalog?.ollama) ?? [];
  const models = listed.length ? listed : (status?.models ?? []);
  const current = gemini ? geminiModel : ollamaModel;
  const options = current && !models.includes(current) ? [current, ...models] : models;
  const changeModel = async (value: string) => {
    await setSetting(gemini ? "ai.geminiModel" : "ai.ollamaModel", value);
    await refreshStatus();
  };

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
      {status ? (
        <label className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          Model
          <select
            aria-label="Model"
            value={current}
            onChange={(e) => void changeModel(e.target.value)}
            className="max-w-[14rem] rounded-md border border-line bg-black/25 px-2 py-1 text-[11px] text-slate-200"
          >
            {gemini ? null : <option value="">Automatic (best installed)</option>}
            {options.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <p role="status" className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", status?.online ? "bg-emerald-400" : "bg-amber-400")} />
        {status
          ? `${status.provider === "gemini" ? "Gemini" : "Ollama"} · ${status.online ? "ready" : status.error ?? "offline"}${current ? ` · ${current}` : status.models.length ? ` · ${status.models[0]}` : ""}`
          : "Checking…"}
      </p>
    </div>
  );
}
