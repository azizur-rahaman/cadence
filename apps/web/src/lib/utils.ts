import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { RoleType } from "./types";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatRoleLabel(role: RoleType): string {
  switch (role) {
    case "admin":
      return "Admin";
    case "team_member":
      return "Team Member";
    case "observer":
      return "Observer";
  }
}

const COMPANY_DATETIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatCompanyDateTime(isoString: string | null | undefined): string {
  if (!isoString) {
    return "";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return COMPANY_DATETIME_FORMATTER.format(date);
}
