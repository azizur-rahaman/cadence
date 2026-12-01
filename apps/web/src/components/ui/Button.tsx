import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "subtle" | "danger" | "destructive" | "ghost" | "outline" | "link";
type ButtonSize = "compact" | "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-brand text-text-inverse hover:bg-brand-hover active:bg-brand-pressed border border-transparent",
  secondary:
    "bg-neutral-alpha text-text hover:bg-neutral-alpha-hover active:bg-surface-pressed border border-transparent",
  subtle:
    "bg-transparent text-text hover:bg-neutral-alpha active:bg-neutral-alpha-hover border border-transparent",
  ghost:
    "bg-transparent text-text-subtle hover:bg-neutral-alpha hover:text-text active:bg-neutral-alpha-hover border border-transparent",
  outline:
    "bg-surface text-text border border-border hover:bg-surface-hovered active:bg-surface-pressed",
  danger:
    "bg-danger text-text-inverse hover:bg-danger-hover border border-transparent",
  destructive:
    "bg-danger text-text-inverse hover:bg-danger-hover border border-transparent",
  link: "bg-transparent text-link hover:underline px-0 h-auto border border-transparent",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  compact: "h-6 px-2 text-xs",
  sm: "h-8 px-3 text-sm",
  md: "h-8 px-3 text-sm",
  lg: "h-10 px-4 text-sm",
};

export function buttonClassName({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return cn(
    "inline-flex items-center justify-center gap-1.5 rounded-sm font-medium leading-none transition-colors duration-150",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focused focus-visible:ring-offset-2",
    "disabled:cursor-not-allowed disabled:bg-surface-hovered disabled:text-text-disabled disabled:hover:bg-surface-hovered",
    VARIANT_CLASSES[variant],
    variant !== "link" && "shrink-0 whitespace-nowrap",
    variant !== "link" && SIZE_CLASSES[size],
    className,
  );
}

export function Button({
  className,
  variant = "primary",
  size = "md",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClassName({ variant, size, className })}
      {...props}
    />
  );
}
