import { cn } from "@/lib/utils";

export type AvatarSize = "xs" | "sm" | "md" | "lg";
export type AvatarShape = "circle" | "square";

interface AvatarProps {
  name: string;
  seed?: string;
  size?: AvatarSize;
  shape?: AvatarShape;
  online?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "h-4 w-4 text-[9px]",
  sm: "h-6 w-6 text-[10px]",
  md: "h-8 w-8 text-xs",
  lg: "h-10 w-10 text-sm",
};

const TONE_VARS = [
  "var(--avatar-blue)",
  "var(--avatar-teal)",
  "var(--avatar-purple)",
  "var(--avatar-green)",
  "var(--avatar-amber)",
  "var(--avatar-red)",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function pickTone(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return TONE_VARS[hash % TONE_VARS.length];
}

export function Avatar({
  name,
  seed,
  size = "sm",
  shape = "circle",
  online,
  className,
}: AvatarProps) {
  const bg = pickTone(seed ?? name);

  return (
    <span
      title={name}
      style={{ backgroundColor: bg }}
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center font-semibold text-text-inverse",
        shape === "circle" ? "rounded-full" : "rounded-sm",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {getInitials(name)}
      {online !== undefined ? (
        <span
          aria-hidden="true"
          className={cn(
            "absolute rounded-full ring-surface",
            size === "xs"
              ? "-bottom-0.5 -right-0.5 h-1.5 w-1.5 ring-1"
              : size === "sm"
                ? "-bottom-0.5 -right-0.5 h-2 w-2 ring-[1.5px]"
                : "-bottom-0.5 -right-0.5 h-2.5 w-2.5 ring-2",
            online ? "bg-success" : "bg-text-disabled",
          )}
        />
      ) : null}
    </span>
  );
}
