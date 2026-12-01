"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, LogOut, ShieldCheck, Video } from "lucide-react";
import { ActiveSessionsModal } from "@/components/auth/ActiveSessionsModal";
import { Avatar } from "@/components/ui/Avatar";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button, buttonClassName } from "@/components/ui/Button";
import { fetchActiveMeeting, startMeeting } from "@/lib/api";
import type { RoleType } from "@/lib/types";
import { formatRoleLabel } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

function roleBadgeVariant(role: RoleType): BadgeVariant {
  if (role === "admin") return "info";
  if (role === "observer") return "warning";
  return "neutral";
}

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    token,
    user,
    teams,
    activeTeamId,
    isLoadingSession,
    logout,
    setActiveTeamId,
  } = useSession();

  const [menuOpen, setMenuOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    window.addEventListener("mousedown", handleOutside);
    return () => window.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const isLoginRoute = pathname?.startsWith("/login");
  const isObserver = user?.role === "observer";

  const activeMeetingQuery = useQuery({
    queryKey: ["active-meeting", activeTeamId, user?.id],
    enabled: Boolean(!isLoginRoute && token && activeTeamId),
    refetchInterval: 5000,
    queryFn: async () => (await fetchActiveMeeting(token!, activeTeamId!)).data.meeting,
  });

  const startMeetingMutation = useMutation({
    mutationFn: async () => (await startMeeting(token!, activeTeamId!)).data,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["active-meeting", activeTeamId] });
      router.push(`/meetings/${created.id}`);
    },
  });

  if (isLoginRoute) {
    return (
      <header className="sticky top-0 z-30 h-header border-b border-border bg-surface">
        <div className="flex h-full items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-sm bg-brand text-xs font-bold tracking-tight text-text-inverse">
              L10
            </span>
            <span className="text-sm font-semibold tracking-tight text-text">Cadence</span>
            <span className="text-xs font-medium text-text-subtlest">Level 10</span>
          </div>
          <span className="text-xs text-text-subtlest">Secure Workspace</span>
        </div>
      </header>
    );
  }

  const activeMeeting = activeMeetingQuery.data ?? null;

  return (
    <>
      <header className="sticky top-0 z-30 h-header border-b border-border bg-surface">
        <div className="flex h-full items-center justify-between gap-3 px-4">
          {/* Left: Product Mark, Team Switcher, and Primary Meeting CTA */}
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2 rounded-sm px-1 py-1 transition-colors hover:bg-surface-hovered"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-sm bg-brand text-xs font-bold tracking-tight text-text-inverse">
                L10
              </span>
              <div className="hidden items-baseline gap-1.5 sm:flex">
                <span className="text-sm font-semibold tracking-tight text-text">Cadence</span>
                <span className="text-xs font-medium text-text-subtlest">Level 10</span>
              </div>
            </Link>

            <div className="h-5 w-px bg-border" aria-hidden="true" />

            <div className="flex items-center gap-2">
              <label htmlFor="team-switcher" className="sr-only">
                Select Team
              </label>
              <select
                id="team-switcher"
                aria-label="Team Switcher"
                disabled={isLoadingSession || teams.length === 0}
                value={teams.some((t) => t.id === activeTeamId) ? (activeTeamId ?? "") : ""}
                onChange={(e) => setActiveTeamId(e.target.value)}
                className="ads-select max-w-[170px] font-medium"
              >
                {!teams.some((t) => t.id === activeTeamId) && activeTeamId ? (
                  <option value="" disabled>
                    Unauthorized ({activeTeamId})
                  </option>
                ) : null}
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>

            {activeMeeting ? (
              pathname === `/meetings/${activeMeeting.id}` ? (
                <Badge variant="success" className="px-2 py-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  In Live Meeting
                </Badge>
              ) : (
                <Link
                  href={`/meetings/${activeMeeting.id}`}
                  className={buttonClassName({
                    variant: "primary",
                    size: "sm",
                    className: "bg-success text-text-inverse hover:bg-success-hover",
                  })}
                >
                  <span className="h-2 w-2 rounded-full bg-text-inverse" aria-hidden="true" />
                  Join Live Meeting
                </Link>
              )
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={
                  isLoadingSession ||
                  isObserver ||
                  !activeTeamId ||
                  startMeetingMutation.isPending
                }
                title={
                  isObserver
                    ? "Observers cannot start a Level 10 Meeting (join when active)"
                    : "Start a live Level 10 Meeting for this team"
                }
                onClick={() => startMeetingMutation.mutate()}
              >
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                {startMeetingMutation.isPending ? "Starting..." : "Start Level 10"}
              </Button>
            )}
          </div>

          {/* Right: Authenticated User Account Menu */}
          {user ? (
            <div ref={menuRef} className="relative flex shrink-0 items-center gap-2.5">
              <Badge variant={roleBadgeVariant(user.role)} className="hidden md:inline-flex">
                {formatRoleLabel(user.role)}
              </Badge>

              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Account menu"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 rounded-sm border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text transition-colors hover:bg-surface-hovered"
              >
                <Avatar name={user.name} seed={user.id} size="sm" />
                <span className="hidden max-w-[140px] truncate sm:inline">{user.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-text-subtlest" aria-hidden="true" />
              </button>

              {menuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+6px)] z-40 w-64 rounded-sm border border-border bg-surface py-1.5 shadow-raised"
                >
                  <div className="border-b border-border px-3.5 py-2">
                    <div className="truncate text-xs font-semibold text-text">{user.name}</div>
                    <div className="truncate text-[11px] text-text-subtlest">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setSessionsOpen(true);
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-text transition-colors hover:bg-surface-hovered"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    Active Sessions & Security
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void logout();
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-danger-text transition-colors hover:bg-surface-hovered"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      <ActiveSessionsModal open={sessionsOpen} onClose={() => setSessionsOpen(false)} />
    </>
  );
}
