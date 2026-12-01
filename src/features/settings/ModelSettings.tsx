import { useCallback, useEffect, useState } from "react";
import type { AiModelCatalog } from "../../domain/ai/ai.schema";
import type { SettingKey } from "../../domain/settings/settings.schema";
import { loadModelCatalog } from "../../services/ai/aiAdminService";
import { useSettingsStore } from "../../state/settingsStore";
import { Button } from "../../shared/ui/Button";

const AUTOMATIC = "";

/** The installed list plus the saved value, so a model that is currently unavailable is never silently dropped. */
function withCurrent(models: string[], current: string): string[] {
  return current && !models.includes(current) ? [current, ...models] : models;
}

function ModelSelect({ label, k, models, automatic }: { label: string; k: SettingKey & ("ai.geminiModel" | "ai.geminiFastModel" | "ai.ollamaModel"); models: string[]; automatic?: string }) {
  const value = useSettingsStore((s) => s.settings[k]);
  const set = useSettingsStore((s) => s.set);
  const options = withCurrent(models, value);
  return (
    <label className="flex items-center justify-between gap-4 text-sm">
      {label}
      <select aria-label={label} className="max-w-[16rem] rounded border border-line bg-panel-raised px-2 py-1" value={value} onChange={(e) => void set(k, e.target.value)}>
        {automatic !== undefined ? <option value={AUTOMATIC}>{automatic}</option> : null}
        {options.map((m) => (
          <option key={m} value={m}>
            {m}
            {models.includes(m) ? "" : " (not listed)"}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Choose the Gemini models and the local model. The lists come from the providers themselves. */
export function ModelSettings() {
  const hasKey = useSettingsStore((s) => s.secrets?.geminiConfigured);
  const [catalog, setCatalog] = useState<AiModelCatalog | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    const r = await loadModelCatalog();
    setLoading(false);
    setCatalog(r.ok ? r.value : { gemini: [], geminiError: r.error.message, ollama: [], ollamaError: r.error.message });
  }, []);

  // The Gemini list depends on the key, so reload when it is added or removed.
  useEffect(() => {
    void refresh();
  }, [refresh, hasKey]);

  return (
    <section className="space-y-2" aria-label="AI models">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">AI models</h3>
        <Button onClick={() => void refresh()} disabled={loading}>
          {loading ? "Loading…" : "Refresh list"}
        </Button>
      </div>
      <ModelSelect label="Gemini model" k="ai.geminiModel" models={catalog?.gemini ?? []} />
      <ModelSelect label="Gemini fast model" k="ai.geminiFastModel" models={catalog?.gemini ?? []} />
      {catalog?.geminiError ? <p className="text-xs text-slate-400">{catalog.geminiError}</p> : null}
      <ModelSelect label="Local model (Ollama)" k="ai.ollamaModel" models={catalog?.ollama ?? []} automatic="Automatic (best installed)" />
      {catalog?.ollamaError ? <p className="text-xs text-slate-400">{catalog.ollamaError}</p> : null}
      {catalog && !catalog.ollamaError && catalog.ollama.length === 0 ? <p className="text-xs text-slate-400">No local models installed. Run `ollama pull llama3.2` to get started.</p> : null}
    </section>
  );
}
