import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-[0.01em] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-[var(--primary)]/40 bg-[var(--primary)]/15 text-[var(--primary)]",
        secondary: "border-[var(--border)] bg-[rgba(22,33,26,0.85)] text-[#d3ddd5]",
        destructive: "border-rose-400/35 bg-[var(--destructive)]/85 text-white",
        outline: "border-[var(--border-strong)] bg-transparent text-[var(--foreground)]",
        success: "border-[var(--primary)]/50 bg-[var(--primary)] text-[var(--primary-foreground)] shadow-[0_0_12px_rgba(184,220,159,0.22)]",
        warning: "border-[var(--accent)]/40 bg-[var(--accent)]/14 text-[var(--accent)]",
        gold: "border-[var(--accent)]/45 bg-[var(--accent)]/16 text-[#f0d39a]",
        live: "border-[var(--primary)]/60 bg-[var(--primary)] text-[var(--primary-foreground)] font-bold shadow-[0_0_14px_rgba(184,220,159,0.3)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
