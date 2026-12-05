import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { cn } from "./cn";

export type MenuItem =
  | { separator: true }
  | { label: string; onSelect: () => void; Icon?: ComponentType<{ className?: string }>; shortcut?: string; disabled?: boolean; checked?: boolean };

/** Click-to-open dropdown for the top menu bar. Closes on outside click, Escape or selection. */
export function Menu({ label, items }: { label: ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn("rounded-md px-2.5 py-1 text-xs text-slate-300 transition hover:bg-white/5 hover:text-slate-100", open && "bg-white/10 text-slate-100")}
      >
        {label}
      </button>
      {open ? (
        <div role="menu" className="animate-rise absolute left-0 top-full z-50 mt-1 min-w-52 rounded-lg border border-line bg-panel-raised p-1 shadow-xl shadow-black/40">
          {items.map((item, i) =>
            "separator" in item ? (
              <div key={i} role="separator" className="my-1 h-px bg-line" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-accent/10 hover:text-accent disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-200"
              >
                {item.Icon ? <item.Icon className="h-3.5 w-3.5 shrink-0" /> : <span className="w-3.5" />}
                <span className="flex-1">{item.label}</span>
                {item.checked ? <span className="text-accent">✓</span> : null}
                {item.shortcut ? <kbd className="text-[10px] text-slate-500">{item.shortcut}</kbd> : null}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}
