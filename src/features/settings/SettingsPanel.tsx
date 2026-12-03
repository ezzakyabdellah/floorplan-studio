import { useState } from "react";
import type { SettingKey, Settings } from "../../domain/settings/settings.schema";
import { useSettingsStore } from "../../state/settingsStore";
import { Button } from "../../shared/ui/Button";
import { Panel } from "../../shared/ui/Panel";
import { HfTokenField } from "./HfTokenField";
import { ModelSettings } from "./ModelSettings";
import { RuntimeDependencyStatus } from "./RuntimeDependencyStatus";

function SelectRow<K extends SettingKey>({ label, k, options }: { label: string; k: K; options: Settings[K][] }) {
  const value = useSettingsStore((s) => s.settings[k]);
  const set = useSettingsStore((s) => s.set);
  return (
    <label className="flex items-center justify-between gap-4 text-sm">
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
    <Panel className="max-w-xl space-y-4">
      <h2 className="text-base font-semibold">Settings</h2>
      <SelectRow label="Display unit" k="floorplan.displayUnit" options={["ft", "in", "mm", "cm", "m"]} />
      <SelectRow label="Scene environment" k="floorplan.environment" options={["sunny", "night"]} />
      <SelectRow label="AI provider" k="ai.providerPreference" options={["auto", "gemini", "ollama"]} />

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Gemini API key</h3>
        <p className="text-xs text-slate-400">
          {secrets?.geminiConfigured ? `Configured (${secrets.source}).` : "Not configured."} The key is stored in your
          system keyring and is never shown again.
        </p>
        <div className="flex gap-2">
          <input
            type="password"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Paste a new key"
            className="flex-1 rounded border border-line bg-panel-raised px-2 py-1 text-sm"
          />
          <Button onClick={() => void submit()} disabled={!draft.trim()}>
            Save
          </Button>
          <Button onClick={() => void clearKey()} disabled={secrets?.source !== "keyring"}>
            Remove
          </Button>
        </div>
      </section>

      <ModelSettings />
      <HfTokenField />

      {error ? <p className="text-xs text-red-300">{error}</p> : null}
      <RuntimeDependencyStatus />
    </Panel>
  );
}
