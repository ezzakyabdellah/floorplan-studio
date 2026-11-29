import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

export function Button({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={cn(
        "rounded-md border border-line bg-panel-raised px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
