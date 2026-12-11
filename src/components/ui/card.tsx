import * as React from "react";
import { cn } from "@/lib/utils";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "active" | "hero" | "subtle";
}

const CARD_VARIANTS: Record<NonNullable<CardProps["variant"]>, string> = {
  default:
    "rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--card-foreground)] backdrop-blur-md shadow-[0_12px_32px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.05)]",
  active:
    "rounded-2xl border border-[var(--border-active)] bg-[linear-gradient(155deg,rgba(35,58,42,0.78)_0%,rgba(19,30,23,0.9)_100%)] text-[var(--card-foreground)] backdrop-blur-md shadow-[0_0_24px_rgba(184,220,159,0.18),0_14px_36px_rgba(0,0,0,0.36),inset_0_1px_0_rgba(255,255,255,0.09)]",
  hero:
    "rounded-2xl border border-[var(--border-strong)] bg-[linear-gradient(160deg,rgba(28,44,33,0.88)_0%,rgba(16,24,19,0.92)_100%)] text-[var(--card-foreground)] backdrop-blur-lg shadow-[0_18px_44px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.08)]",
  subtle:
    "rounded-2xl border border-[var(--border)] bg-[rgba(15,23,18,0.68)] text-[var(--card-foreground)] backdrop-blur-sm",
};

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = "default", ...props }, ref) => (
    <div ref={ref} className={cn(CARD_VARIANTS[variant], className)} {...props} />
  )
);
Card.displayName = "Card";

const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("flex flex-col space-y-1.5 p-5 sm:p-6", className)} {...props} />
  )
);
CardHeader.displayName = "CardHeader";

type CardTitleProps = React.HTMLAttributes<HTMLHeadingElement> & {
  as?: "h2" | "h3";
};

const CardTitle = React.forwardRef<HTMLHeadingElement, CardTitleProps>(
  ({ as: Tag = "h3", className, ...props }, ref) => (
    <Tag ref={ref} className={cn("font-bold leading-tight tracking-tight text-[var(--foreground)]", className)} {...props} />
  )
);
CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p ref={ref} className={cn("text-sm text-[var(--muted-foreground)]", className)} {...props} />
  )
);
CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
  )
);
CardContent.displayName = "CardContent";

const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("flex items-center p-6 pt-0", className)} {...props} />
  )
);
CardFooter.displayName = "CardFooter";

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
