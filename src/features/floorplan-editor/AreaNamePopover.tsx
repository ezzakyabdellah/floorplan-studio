import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Trash2 } from "lucide-react";
import { MAX_AREA_NAME_LENGTH } from "../../domain/floorplan/areas";
import { Button } from "../../shared/ui/Button";

type Props = {
  /** Screen position (px, relative to the canvas) the popover opens next to. */
  x: number;
  y: number;
  /** Canvas size, used to keep the popover inside the view. */
  bounds: { width: number; height: number };
  title: string;
  initial: string;
  /** Shown while the field is empty, e.g. the auto-guessed room name. */
  placeholder?: string;
  saveLabel?: string;
  onSave: (name: string) => void;
  onDelete?: () => void;
  deleteLabel?: string;
  onCancel: () => void;
};

const WIDTH = 248;
const HEIGHT = 128;

/** Small inline editor for naming a room or zone. Enter saves, Esc cancels. */
export function AreaNamePopover({ x, y, bounds, title, initial, placeholder, saveLabel = "Save", onSave, onDelete, deleteLabel = "Remove", onCancel }: Props) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const left = Math.max(8, Math.min(x + 12, bounds.width - WIDTH - 8));
  const top = Math.max(8, Math.min(y + 12, bounds.height - HEIGHT - 8));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onSave(value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div
      role="dialog"
      aria-label={title}
      style={{ left, top, width: WIDTH }}
      className="absolute z-10 space-y-2 rounded-lg border border-line bg-panel p-3 text-xs shadow-xl shadow-black/40"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <label className="block space-y-1">
        <span className="font-medium text-slate-200">{title}</span>
        <input
          ref={input}
          value={value}
          maxLength={MAX_AREA_NAME_LENGTH}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label={title}
          className="w-full rounded border border-line bg-panel-raised px-2 py-1 text-slate-100 outline-none focus:border-accent"
        />
      </label>
      <div className="flex items-center gap-2">
        <Button onClick={() => onSave(value)}>{saveLabel}</Button>
        <button type="button" onClick={onCancel} className="rounded px-2 py-1 text-slate-400 hover:text-slate-200">
          Cancel
        </button>
        {onDelete && (
          <button type="button" onClick={onDelete} className="ml-auto flex items-center gap-1 rounded px-2 py-1 text-slate-400 hover:text-red-300">
            <Trash2 className="h-3.5 w-3.5" />
            {deleteLabel}
          </button>
        )}
      </div>
    </div>
  );
}
