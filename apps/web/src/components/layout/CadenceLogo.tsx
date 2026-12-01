import { cn } from "@/lib/utils";

interface CadenceLogoProps {
  size?: "sm" | "md";
  hideTextOnMobile?: boolean;
  className?: string;
}

export function CadenceLogo({
  size = "sm",
  hideTextOnMobile = false,
  className,
}: CadenceLogoProps) {
  const iconClass = size === "md" ? "h-6 w-auto" : "h-5 w-auto";
  const textClass = size === "md" ? "text-lg" : "text-base";

  return (
    <span className={cn("inline-flex shrink-0 items-center gap-2", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/cadence-logo.png"
        alt="Cadence logo"
        className={cn(iconClass, "shrink-0 object-contain")}
      />
      <span
        className={cn(
          textClass,
          "font-bold leading-none tracking-tight text-text",
          hideTextOnMobile && "hidden sm:inline",
        )}
      >
        Cadence
      </span>
    </span>
  );
}
