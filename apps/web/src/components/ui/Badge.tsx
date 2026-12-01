import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant = "neutral" | "success" | "warning" | "danger" | "info" | "discovery";
export type BadgeAppearance = "lozenge" | "counter" | "subtle";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  appearance?: BadgeAppearance;
}

const LOZENGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-surface-pressed text-text-subtle",
  success: "bg-success-lozenge text-success-text",
  warning: "bg-warning-bg text-warning-text ring-1 ring-inset ring-warning-lozenge",
  danger: "bg-danger-lozenge text-danger-text",
  info: "bg-info-lozenge text-info-text",
  discovery: "bg-discovery-bg text-discovery-text",
};

const SUBTLE_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-surface-hovered text-text-subtle border border-border",
  success: "bg-success-bg text-success-text border border-success-lozenge",
  warning: "bg-warning-bg text-warning-text border border-warning-lozenge",
  danger: "bg-danger-bg text-danger-text border border-danger-lozenge",
  info: "bg-info-bg text-info-text border border-info-lozenge",
  discovery: "bg-discovery-bg text-discovery-text border border-discovery/20",
};

/**
 * Jira / Atlassian Design System Lozenge (default) & Counter Badge.
 */
export function Badge({
  className,
  variant = "neutral",
  appearance = "lozenge",
  ...props
}: BadgeProps) {
  if (appearance === "counter") {
    return (
      <span
        className={cn(
          "inline-flex min-w-[20px] shrink-0 items-center justify-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-xs font-medium leading-none tabular-nums",
          variant === "danger"
            ? "bg-danger text-text-inverse"
            : variant === "info"
              ? "bg-brand text-text-inverse"
              : "bg-neutral-alpha text-text-subtle",
          className,
        )}
        {...props}
      />
    );
  }

  if (appearance === "subtle") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-xs font-medium leading-4",
          SUBTLE_CLASSES[variant],
          className,
        )}
        {...props}
      />
    );
  }

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xs px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.02em] leading-4",
        LOZENGE_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
