import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Eraser, Loader2, Send, ShieldCheck, Square } from "lucide-react";
import type { ChatMessage } from "../../domain/assistant/messages";
import { TIMEOUT_RESPONSE_SECONDS, useAssistantStore, type TimeoutPrompt } from "../../state/assistantStore";
import { useUiStore } from "../../state/uiStore";
import { Button } from "../../shared/ui/Button";
import { cn } from "../../shared/ui/cn";

/** Counts down from `seconds` to 0, once per second. */
function useCountdown(seconds: number | undefined, key: unknown): number {
  const [left, setLeft] = useState(seconds ?? 0);
  useEffect(() => {
    setLeft(seconds ?? 0);
    if (!seconds) return;
    const timer = window.setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [seconds, key]);
  return left;
}

function RetryAfter({ seconds, id }: { seconds: number; id: string }) {
  const left = useCountdown(seconds, id);
  return <p className="mt-1 text-[11px] text-amber-200">{left > 0 ? `You can retry in ${left}s.` : "You can retry now."}</p>;
}

function Bubble({ message }: { message: ChatMessage }) {
  const setScreen = useUiStore((s) => s.setScreen);
  const mine = message.role === "user";
  const advisory = message.kind === "audit";
  return (
    <li className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[92%] rounded-xl border px-3 py-2 text-xs leading-relaxed",
          mine ? "border-accent/30 bg-accent/10 text-slate-100" : message.status === "error" ? "border-rose-500/30 bg-rose-500/[0.07] text-rose-100" : "border-line bg-panel-raised text-slate-200",
        )}
      >
        {advisory ? <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-amber-200">AI audit · advisory (the Compliance panel is the source of truth)</p> : null}
        {message.kind === "offline-audit" ? <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Local rules · no AI provider reachable</p> : null}
        {/* AI output is plain text: never HTML or Markdown. */}
        <p className="whitespace-pre-wrap break-words">
          {message.text}
          {message.status === "streaming" && !message.text ? <Loader2 className="inline h-3.5 w-3.5 animate-spin" aria-label="Waiting for the model" /> : null}
        </p>
        {message.status === "cancelled" ? <p className="mt-1 text-[10px] text-slate-500">Stopped.</p> : null}
        {message.hint?.action === "open-settings" ? (
          <button type="button" onClick={() => setScreen("settings")} className="mt-1.5 rounded border border-line px-2 py-0.5 text-[11px] text-accent hover:bg-white/5">
            Open Settings
          </button>
        ) : null}
        {message.hint?.retryAfterSeconds ? <RetryAfter seconds={message.hint.retryAfterSeconds} id={message.id} /> : null}
        {message.role === "assistant" && message.status === "done" && message.model ? (
          <p className="mt-1 text-[10px] text-slate-500">
            {message.provider} · {message.model}
          </p>
        ) : null}
      </div>
    </li>
  );
}

function TimeoutNotice({ prompt }: { prompt: TimeoutPrompt }) {
  const answer = useAssistantStore((s) => s.answerTimeout);
  const left = useCountdown(TIMEOUT_RESPONSE_SECONDS, prompt.deadline);
  return (
    <div role="alertdialog" aria-label="Request is taking long" className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.07] p-3 text-xs text-amber-100">
      <p>The model is taking a long time. Keep waiting? The request is cancelled in {left}s if you do not answer.</p>
      <div className="flex gap-2">
        <Button onClick={() => answer(true)}>Keep waiting</Button>
        <Button onClick={() => answer(false)}>Stop</Button>
      </div>
    </div>
  );
}

export function ChatTab() {
  const { messages, busy, timeoutPrompt, ask, audit, cancel, clear } = useAssistantStore();
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages]);

  const send = async () => {
    const question = draft;
    if (!question.trim() || busy) return;
    setDraft("");
    await ask(question);
  };

  return (
    <section aria-label="Chat" className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex gap-2">
        <Button onClick={() => void audit()} disabled={busy} className="flex flex-1 items-center justify-center gap-1.5" title="Ask the AI for an advisory compliance audit">
          <ShieldCheck className="h-3.5 w-3.5" />
          AI compliance audit
        </Button>
        <Button onClick={clear} disabled={busy || messages.length === 0} aria-label="Clear conversation" title="Clear conversation">
          <Eraser className="h-3.5 w-3.5" />
        </Button>
      </div>

      <ul aria-label="Conversation" className="min-h-0 flex-1 space-y-2 overflow-y-auto">
        {messages.length === 0 ? (
          <li className="rounded-lg border border-line/70 bg-black/20 p-3 text-[11px] leading-relaxed text-slate-500">
            <AlertTriangle className="mr-1 inline h-3 w-3" />
            Ask about walls, doors, egress or circulation. Answers are advisory and use only the data in your plan.
          </li>
        ) : null}
        {messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
        <div ref={endRef} />
      </ul>

      {timeoutPrompt ? <TimeoutNotice prompt={timeoutPrompt} /> : null}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
          aria-label="Ask a question about the floor plan"
          placeholder="Ask about the floor plan…"
          className="min-w-0 flex-1 rounded border border-line bg-panel-raised px-2 py-1.5 text-xs text-slate-100"
        />
        {busy ? (
          <Button type="button" onClick={cancel} aria-label="Cancel request" className="flex items-center gap-1">
            <Square className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <Button type="submit" disabled={!draft.trim()} aria-label="Send" className="flex items-center gap-1">
            <Send className="h-3.5 w-3.5" />
          </Button>
        )}
      </form>
    </section>
  );
}
