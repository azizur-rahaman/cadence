"use client";

import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ChartNoAxesCombined,
  Clock,
  Eye,
  History,
  ListChecks,
  Menu,
  Target,
} from "lucide-react";
import { AccessErrorView } from "@/components/layout/AccessErrorView";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AuditTrailDrawer } from "@/components/sections/AuditTrailDrawer";
import { IssuesSection } from "@/components/sections/IssuesSection";
import { RocksSection } from "@/components/sections/RocksSection";
import { ScorecardSection } from "@/components/sections/ScorecardSection";
import { TodosSection } from "@/components/sections/TodosSection";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ApiClientError, fetchHealth, fetchTeam } from "@/lib/api";
import { cn, formatRoleLabel } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

type SectionTab = "scorecard" | "issues" | "todos" | "rocks";

const SECTION_TABS: Array<{
  id: SectionTab;
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { id: "scorecard", label: "Scorecard", icon: ChartNoAxesCombined },
  { id: "issues", label: "Issues", icon: AlertCircle },
  { id: "todos", label: "To-Dos", icon: ListChecks },
  { id: "rocks", label: "Rocks", icon: Target },
];

export default function TeamPage() {
  return (
    <AuthGuard>
      <TeamPageContent />
    </AuthGuard>
  );
}

function TeamPageContent() {
  const {
    token,
    user,
    teams,
    activeTeamId,
    isLoadingSession,
    sessionError,
    setActiveTeamId,
  } = useSession();

  const [activeTab, setActiveTab] = useState<SectionTab>("scorecard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: async () => (await fetchHealth()).data,
  });

  const teamQuery = useQuery({
    queryKey: ["team", activeTeamId, user?.id],
    enabled: Boolean(token && activeTeamId),
    retry: false,
    queryFn: async () => (await fetchTeam(token!, activeTeamId!)).data,
  });

  if (isLoadingSession) {
    return (
      <main className="mx-auto max-w-[1440px] px-6 py-8">
        <Card className="animate-pulse p-6">
          <div className="h-5 w-48 rounded-sm bg-surface-hovered" />
          <div className="mt-3 h-4 w-80 rounded-sm bg-surface-hovered" />
        </Card>
      </main>
    );
  }

  if (sessionError) {
    return (
      <main className="mx-auto max-w-[1440px] px-6 py-8">
        <AccessErrorView status={500} message={sessionError} />
      </main>
    );
  }

  if (teamQuery.isError) {
    const err = teamQuery.error;
    const isApiErr = err instanceof ApiClientError;
    return (
      <main className="mx-auto max-w-[1440px] px-6 py-8">
        <AccessErrorView
          status={isApiErr ? err.status : 500}
          code={isApiErr ? err.code : undefined}
          message={err.message}
          requestId={isApiErr ? err.requestId : undefined}
          onReset={teams[0] ? () => setActiveTeamId(teams[0].id) : undefined}
          resetLabel={teams[0] ? `Switch to ${teams[0].name}` : undefined}
        />
      </main>
    );
  }

  const isObserver = user?.role === "observer";
  const teamName = teamQuery.data?.name ?? "Team Workspace";
  const currentTabMeta = SECTION_TABS.find((t) => t.id === activeTab) ?? SECTION_TABS[0];

  return (
    <div className="flex min-h-[calc(100vh-var(--header-height))] overflow-x-clip">
      {activeTeamId ? (
        <AppSidebar
          items={SECTION_TABS}
          activeId={activeTab}
          onSelect={setActiveTab}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
      ) : null}

      <main className="min-w-0 flex-1 overflow-x-clip bg-surface-sunken px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1360px]">
          {/* Jira-Style Breadcrumb & Page Header */}
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <div className="flex items-center gap-2 text-xs text-text-subtle">
                <button
                  type="button"
                  aria-label="Open navigation menu"
                  onClick={() => setMobileNavOpen(true)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-subtle hover:bg-neutral-alpha hover:text-text lg:hidden"
                >
                  <Menu className="h-4 w-4" aria-hidden="true" />
                </button>
                <nav aria-label="Breadcrumb" className="flex items-center gap-1.5">
                  <span>Teams</span>
                  <span aria-hidden="true" className="text-text-subtlest">
                    /
                  </span>
                  <span>{teamName}</span>
                  <span aria-hidden="true" className="text-text-subtlest">
                    /
                  </span>
                  <span className="font-medium text-text">{currentTabMeta.label}</span>
                </nav>
              </div>
              <h1 className="mt-1 text-2xl font-semibold leading-7 tracking-tight text-text">
                {teamName}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-text-subtle">
              {healthQuery.data ? (
                <Badge variant="neutral" appearance="subtle" className="tabular-nums">
                  <Clock className="h-3.5 w-3.5 text-text-subtlest" aria-hidden="true" />
                  Server clock: {healthQuery.data.now}
                </Badge>
              ) : null}
              {user ? (
                <Badge variant="info" appearance="subtle">
                  Signed in as {user.name} ({formatRoleLabel(user.role)})
                </Badge>
              ) : null}
              {activeTeamId ? (
                <Button
                  size="compact"
                  variant="outline"
                  onClick={() => setActivityOpen(true)}
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  Activity
                </Button>
              ) : null}
            </div>
          </div>

          {/* Observer Read-Only Banner */}
          {isObserver ? (
            <div
              role="status"
              className="mt-4 flex items-center gap-2.5 rounded-sm border border-warning-lozenge border-l-4 border-l-warning bg-warning-bg px-3.5 py-2.5 text-sm text-warning-text"
            >
              <Eye className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>
                <strong>Read-only Observer mode:</strong> You can view this team&apos;s data and
                join live meetings, but editing scores, managing Issues/To-Dos, facilitating, and
                rating are disabled (and enforced server-side).
              </span>
            </div>
          ) : null}

          {/* Mobile / Quick-Switch ADS Text Tabs (hidden on lg where left sidebar leads) */}
          <div className="mt-4 border-b border-border lg:hidden">
            <div className="flex items-center justify-between gap-2 overflow-x-auto sm:justify-start sm:gap-5">
              {SECTION_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-1 text-[13px] font-medium transition-colors sm:px-0 sm:text-sm",
                      active
                        ? "border-brand text-brand"
                        : "border-transparent text-text-subtle hover:text-text",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Section Workspace */}
          <section className="mt-5">
            {activeTab === "scorecard" && activeTeamId ? (
              <ScorecardSection teamId={activeTeamId} readOnly={isObserver} />
            ) : activeTab === "issues" && activeTeamId ? (
              <IssuesSection teamId={activeTeamId} readOnly={isObserver} />
            ) : activeTab === "todos" && activeTeamId ? (
              <TodosSection teamId={activeTeamId} readOnly={isObserver} />
            ) : activeTab === "rocks" && activeTeamId ? (
              <RocksSection teamId={activeTeamId} readOnly={isObserver} />
            ) : null}
          </section>
        </div>
      </main>

      {activeTeamId ? (
        <AuditTrailDrawer
          teamId={activeTeamId}
          teamName={teamName}
          open={activityOpen}
          onClose={() => setActivityOpen(false)}
        />
      ) : null}
    </div>
  );
}
