import { useState } from "react";
import type { SettingKey, Settings } from "../../domain/settings/settings.schema";
import { useSettingsStore } from "../../state/settingsStore";
import { Button } from "../../shared/ui/Button";
import { KeyRound, Ruler, Sparkles, Terminal } from "lucide-react";
import { Card } from "../../shared/ui/Card";
import { AiLogViewer } from "../ai/AiLogViewer";
import { HfTokenField } from "./HfTokenField";
import { ModelSettings } from "./ModelSettings";
import { RuntimeDependencyStatus } from "./RuntimeDependencyStatus";

function SelectRow<K extends SettingKey>({ label, k, options }: { label: string; k: K; options: Settings[K][] }) {
  const value = useSettingsStore((s) => s.settings[k]);
  const set = useSettingsStore((s) => s.set);
  return (
    <label className="flex items-center justify-between gap-4 text-sm text-slate-300">
      {label}
      <select
        className="rounded border border-line bg-panel-raised px-2 py-1"
        value={String(value)}
        onChange={(e) => void set(k, options.find((o) => String(o) === e.target.value) as Settings[K])}
      >
        {options.map((o) => (
          <option key={String(o)} value={String(o)}>
            {String(o)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SettingsPanel() {
  const { secrets, error, saveKey, clearKey } = useSettingsStore();
  const [draft, setDraft] = useState("");

  const submit = async () => {
    if (await saveKey(draft)) setDraft("");
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="animate-rise">
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">Units, AI providers and keys. Changes apply immediately.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card index={1} Icon={Ruler} title="General" description="How plans are displayed.">
            <SelectRow label="Display unit" k="floorplan.displayUnit" options={["ft", "in", "mm", "cm", "m"]} />
            <SelectRow label="Scene environment" k="floorplan.environment" options={["sunny", "night"]} />
          </Card>

          <Card index={2} Icon={Sparkles} title="AI" description="Provider and models used by the assistant.">
            <SelectRow label="AI provider" k="ai.providerPreference" options={["auto", "gemini", "ollama"]} />
            <ModelSettings />
            <RuntimeDependencyStatus />
          </Card>
        </div>

        <div className="space-y-4">
          <Card index={3} Icon={KeyRound} title="Gemini API key" description="Stored in your system keyring.">
            <p className="flex items-center gap-2 text-xs text-slate-400">
              <span className={secrets?.geminiConfigured ? "h-2 w-2 rounded-full bg-emerald-400" : "h-2 w-2 rounded-full bg-amber-400"} />
              {secrets?.geminiConfigured ? `Configured (${secrets.source}).` : "Not configured."} The key is never shown again.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                autoComplete="off"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Paste a new key"
                className="min-w-0 flex-1 rounded-md border border-line bg-panel-raised px-2.5 py-1.5 text-sm focus:border-accent focus:outline-none"
              />
              <Button onClick={() => void submit()} disabled={!draft.trim()}>
                Save
              </Button>
              <Button onClick={() => void clearKey()} disabled={secrets?.source !== "keyring"}>
                Remove
              </Button>
            </div>
            {error ? <p className="text-xs text-red-300">{error}</p> : null}
          </Card>

          <Card index={4} Icon={Sparkles} title="Room images">
            <HfTokenField />
          </Card>

          <Card index={5} Icon={Terminal} title="AI activity" description="Recent requests and their outcomes.">
            <AiLogViewer />
          </Card>
        </div>
      </div>
    </div>
  );
}
