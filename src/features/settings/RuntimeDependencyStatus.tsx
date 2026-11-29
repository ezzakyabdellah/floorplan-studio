import { ExternalLink } from "lucide-react";
import { OLLAMA_DOWNLOAD_URL, openOllamaDownload } from "../../services/settingsService";

export function RuntimeDependencyStatus() {
  return (
    <section className="space-y-1 text-xs text-slate-400">
      <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Local AI runtime (Ollama)</h3>
      <p>
        Install Ollama, then run <code className="font-mono">ollama pull llama3.2</code>.
      </p>
      <button
        type="button"
        onClick={() => void openOllamaDownload()}
        className="flex items-center gap-1 text-accent hover:underline"
        title={OLLAMA_DOWNLOAD_URL}
      >
        <ExternalLink className="h-3 w-3" /> Download Ollama
      </button>
    </section>
  );
}
