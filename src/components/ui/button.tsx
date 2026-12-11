import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-bold tracking-[0.01em] transition-all duration-150 disabled:pointer-events-none disabled:opacity-45 cursor-pointer active:scale-[0.985]",
  {
    variants: {
      variant: {
        default:
          "atelier-cta border border-white/25 text-[var(--primary-foreground)] hover:brightness-105",
        destructive:
          "bg-[var(--destructive)] text-white shadow-[0_8px_20px_rgba(180,70,59,0.28)] hover:brightness-110",
        outline:
          "border border-[var(--border-strong)] bg-[rgba(18,28,22,0.72)] text-[var(--foreground)] backdrop-blur-md hover:border-[var(--primary)]/60 hover:bg-[rgba(29,44,34,0.88)]",
        secondary:
          "border border-[var(--border)] bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:border-[var(--border-strong)] hover:brightness-110",
        ghost:
          "text-[#c9d4cb] hover:bg-white/[0.06] hover:text-[var(--foreground)]",
        link:
          "text-[var(--primary)] font-semibold underline-offset-4 hover:underline",
        pill:
          "rounded-full border border-[var(--border)] bg-[rgba(18,27,21,0.82)] text-[#cdd8cf] hover:border-[var(--border-strong)] hover:text-white",
        pillActive:
          "rounded-full border border-[var(--border-active)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-[0_0_18px_rgba(184,220,159,0.3)]",
        glassIcon:
          "rounded-full border border-[var(--border-strong)] bg-[rgba(18,27,21,0.78)] text-[#e4ece4] backdrop-blur-md hover:border-[var(--primary)]/60 hover:bg-[rgba(29,43,33,0.92)] hover:text-white",
      },
      size: {
        default: "min-h-11 px-5 py-2.5",
        sm: "min-h-10 px-3.5 py-2 text-xs",
        lg: "min-h-[3.25rem] px-7 py-3.5 text-[0.9375rem]",
        icon: "h-11 w-11 shrink-0 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
