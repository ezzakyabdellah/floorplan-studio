import type { ComponentType, CSSProperties, ReactNode } from "react";
import { cn } from "./cn";

/** Titled surface used by the settings and studio screens. `index` staggers the entrance animation. */
export function Card({
  title,
  description,
  Icon,
  action,
  index = 0,
  className,
  children,
}: {
  title?: string;
  description?: string;
  Icon?: ComponentType<{ className?: string }>;
  action?: ReactNode;
  index?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section style={{ "--i": index } as CSSProperties} className={cn("animate-rise rounded-xl border border-line bg-panel p-5", className)}>
      {title ? (
        <header className="mb-4 flex items-start gap-3">
          {Icon ? (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
              <Icon className="h-4 w-4" />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">{title}</h2>
            {description ? <p className="mt-0.5 text-xs text-slate-500">{description}</p> : null}
          </div>
          {action}
        </header>
      ) : null}
      <div className="space-y-4">{children}</div>
    </section>
  );
}
