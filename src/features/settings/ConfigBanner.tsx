import { useState } from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import { shouldWarnGeminiMissing } from "../../domain/settings/settings.schema";
import { useSettingsStore } from "../../state/settingsStore";

export function ConfigBanner() {
  const { settings, secrets, load } = useSettingsStore();
  const [dismissed, setDismissed] = useState(false);
  const [reloading, setReloading] = useState(false);

  if (!secrets || dismissed || !shouldWarnGeminiMissing(settings, secrets)) return null;

  const reload = async () => {
    setReloading(true);
    await load();
    setReloading(false);
  };

  return (
    <div role="alert" className="flex items-start gap-3 border-b border-amber-400/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-100">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1">
        Gemini is selected but no API key is configured. Add one in Settings, or set the GEMINI_API_KEY environment variable.
      </p>
      <button type="button" onClick={() => void reload()} disabled={reloading} className="flex items-center gap-1 hover:underline">
        <RefreshCw className={reloading ? "h-3 w-3 animate-spin" : "h-3 w-3"} /> Reload
      </button>
      <button type="button" aria-label="Dismiss configuration warning" onClick={() => setDismissed(true)}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
