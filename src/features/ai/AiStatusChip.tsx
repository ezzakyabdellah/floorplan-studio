import { useEffect } from "react";
import { useAiStore } from "../../state/aiStore";
import { useSettingsStore } from "../../state/settingsStore";
import { cn } from "../../shared/ui/cn";

export function AiStatusChip() {
  const { status, checking, refreshStatus } = useAiStore();
  const preference = useSettingsStore((s) => s.settings["ai.providerPreference"]);
  const geminiConfigured = useSettingsStore((s) => s.secrets?.geminiConfigured);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus, preference, geminiConfigured]);

  const label = status
    ? `${status.provider === "gemini" ? "Gemini" : "Ollama"} · ${status.online ? "ready" : "offline"}`
    : "AI · checking…";
  return (
    <button
      type="button"
      onClick={() => void refreshStatus()}
      title={status?.error ?? (status?.missingKeys?.length ? "Gemini API key is not configured" : "Click to re-check")}
      className={cn("ml-auto flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs", checking && "opacity-60")}
    >
      <span className={cn("h-2 w-2 rounded-full", status?.online ? "bg-emerald-400" : "bg-amber-400")} />
      {label}
    </button>
  );
}
