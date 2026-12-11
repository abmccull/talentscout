import * as React from "react";
import { cn } from "@/lib/utils";

interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  "aria-label": string;
  value: number;
  max?: number;
  indicatorClassName?: string;
}

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value, max = 100, indicatorClassName, ...props }, ref) => {
    const limit = Number.isFinite(max) && max > 0 ? max : 100;
    const current = Number.isFinite(value) ? Math.max(0, Math.min(limit, value)) : 0;
    const percentage = (current / limit) * 100;
    return (
      <div
        ref={ref}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={current}
        className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]", className)}
        {...props}
      >
        <div
          className={cn("h-full rounded-full transition-all duration-300 shadow-[0_0_12px_rgba(184,220,159,0.35)]", indicatorClassName)}
          style={{ width: `${percentage}%`, backgroundImage: "var(--bar-gradient)" }}
        />
      </div>
    );
  }
);
Progress.displayName = "Progress";

export { Progress };
