import { useState } from "react";
import { LoaderCircle, Send, Sparkles, Square, Undo2 } from "lucide-react";
import { useCopilotStore, type CopilotMessage } from "../../state/copilotStore";
import { useStairStore } from "../../state/stairStore";
import { cn } from "../../shared/ui/cn";

const EXAMPLE = "“Set rise to 108 inches, run to 120 inches, L-shaped”";

function Message({ message, canUndo, onUndo }: { message: CopilotMessage; canUndo: boolean; onUndo: () => void }) {
  return (
    <li className="space-y-1.5">
      <p className="ml-auto max-w-[92%] rounded-xl border border-accent/30 bg-accent/10 px-2.5 py-1.5 text-[11px] text-slate-100">{message.request}</p>
      <div
        className={cn(
          "max-w-[96%] space-y-1.5 rounded-xl border px-2.5 py-2 text-[11px] leading-relaxed",
          message.status === "error" ? "border-rose-500/30 bg-rose-500/[0.07] text-rose-100" : "border-line bg-panel-raised text-slate-200",
        )}
      >
        {message.status === "working" ? (
          <p className="flex items-center gap-1.5 text-slate-400">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            Working…
          </p>
        ) : (
          // Model output is plain text, never HTML or Markdown.
          <p className="whitespace-pre-wrap break-words">{message.response}</p>
        )}
        {message.chips.length > 0 ? (
          <ul aria-label="Applied changes" className="flex flex-wrap gap-1">
            {message.chips.map((chip) => (
              <li key={chip} className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-200">
                {chip}
              </li>
            ))}
          </ul>
        ) : null}
        {message.summary ? <p className="text-slate-400">{message.summary}</p> : null}
        {message.auditCounts ? (
          <p className="text-slate-400">
            Audit: {message.auditCounts.passed} passed · {message.auditCounts.failed} failed · {message.auditCounts.warnings} warning{message.auditCounts.warnings === 1 ? "" : "s"} (details in the audit panel).
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
          <span>{message.source === "local-model" ? `${message.model} via ${message.provider === "gemini" ? "Gemini" : "Ollama"}` : message.source === "offline-parser" ? "Offline command parser" : ""}</span>
          {canUndo ? (
            <button type="button" onClick={onUndo} className="flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-slate-300 hover:border-accent/40 hover:text-accent">
              <Undo2 className="h-3 w-3" />
              Undo this change
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** Natural-language parameter entry. The copilot only sets parameters or asks for the audit; the math is never delegated to AI. */
export function CopilotPanel() {
  const { messages, busy, submit, cancel, undoLast, clear } = useCopilotStore();
  const design = useStairStore((s) => s.design);
  const [draft, setDraft] = useState("");

  // The newest applied patch can be undone only while the design is still exactly what it produced.
  const undoable = [...messages].reverse().find((m) => m.undo);
  const undoableId = undoable?.undo && undoable.undo.after === design ? undoable.id : null;

  const send = async () => {
    const text = draft;
    if (!text.trim() || busy) return;
    setDraft("");
    await submit(text);
  };

  return (
    <aside aria-label="Design copilot" className="rounded-xl border border-line bg-panel/70">
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-3">
        <Sparkles className="h-4 w-4 text-violet-300" />
        <div className="min-w-0 flex-1">
          <h3 className="text-[11px] font-semibold text-slate-100">Design Copilot</h3>
          <p className="text-[9px] text-slate-500">Sets parameters only · geometry and code checks stay deterministic</p>
        </div>
        {messages.length > 0 ? (
          <button type="button" onClick={clear} disabled={busy} className="text-[10px] text-slate-500 hover:text-slate-200 disabled:opacity-40">
            Clear
          </button>
        ) : null}
      </div>

      <div className="space-y-3 p-3">
        {messages.length === 0 ? (
          <p className="rounded-lg border border-line/70 bg-black/20 p-2.5 text-[10px] leading-relaxed text-slate-500">
            Describe the change you want, for example {EXAMPLE}. It works offline too.
          </p>
        ) : (
          <ul aria-label="Copilot conversation" className="max-h-80 space-y-3 overflow-y-auto">
            {messages.map((m) => (
              <Message key={m.id} message={m} canUndo={m.id === undoableId} onUndo={undoLast} />
            ))}
          </ul>
        )}

        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            disabled={busy}
            rows={2}
            aria-label="Describe a design change"
            placeholder={EXAMPLE}
            className="min-h-[42px] flex-1 resize-y rounded-lg border border-line bg-black/25 px-2.5 py-2 text-[11px] text-slate-100 outline-none placeholder:text-slate-600 focus:border-accent/50"
          />
          {busy ? (
            <button type="button" onClick={cancel} aria-label="Cancel copilot request" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border border-line text-slate-300 hover:bg-white/5">
              <Square className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button type="submit" disabled={!draft.trim()} aria-label="Send copilot request" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border border-accent/25 bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-40">
              <Send className="h-3.5 w-3.5" />
            </button>
          )}
        </form>
      </div>
    </aside>
  );
}
