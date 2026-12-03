import { useEffect, useState } from "react";
import { Button } from "../../shared/ui/Button";
import { clearHfToken, loadHfStatus, saveHfToken, type HfStatus } from "../../services/hfImageProvider";

/** Hugging Face token for room images. The token is stored in the system keyring and is never shown again. */
export function HfTokenField() {
  const [status, setStatus] = useState<HfStatus | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadHfStatus().then((r) => r.ok && setStatus(r.value));
  }, []);

  const save = async () => {
    const r = await saveHfToken(value);
    if (r.ok) {
      setStatus(r.value);
      setValue("");
      setError(null);
    } else setError(r.error.message);
  };
  const clear = async () => {
    const r = await clearHfToken();
    if (r.ok) setStatus(r.value);
    else setError(r.error.message);
  };

  return (
    <section className="space-y-2" aria-label="Hugging Face image generation">
      <h3 className="text-sm font-medium">Room images (Hugging Face)</h3>
      <p className="text-xs text-slate-400">
        {status?.configured ? `Token set (${status.source}). Model: ${status.model}.` : "Add a Hugging Face access token (any read token works) to generate room images for free with Z-Image-Turbo."}
      </p>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-900 px-2 py-1 text-sm"
          placeholder="hf_…"
          aria-label="Hugging Face access token"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button onClick={() => void save()} disabled={!value.trim()}>
          Save
        </Button>
        {status?.source === "keyring" ? <Button onClick={() => void clear()}>Remove</Button> : null}
      </div>
      {error ? <p role="alert" className="text-xs text-red-400">{error}</p> : null}
    </section>
  );
}
