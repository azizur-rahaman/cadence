"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Link2,
  Target,
  XCircle,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ApiClientError, fetchRocks, makeIssueFromRock } from "@/lib/api";
import type { RockStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

export interface RocksSectionProps {
  teamId: string;
  readOnly?: boolean;
}

function rockStatusBadge(status: RockStatus) {
  if (status === "complete") {
    return { variant: "info" as const, label: "Complete", Icon: CheckCircle2 };
  }
  if (status === "off_track") {
    return { variant: "danger" as const, label: "Off track", Icon: XCircle };
  }
  return { variant: "success" as const, label: "On track", Icon: CheckCircle2 };
}

export function RocksSection({ teamId, readOnly = false }: RocksSectionProps) {
  const { token, user } = useSession();
  const queryClient = useQueryClient();
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{
    tone: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const rocksQuery = useQuery({
    queryKey: ["rocks", teamId, user?.id],
    enabled: Boolean(token && teamId),
    queryFn: async () => (await fetchRocks(token!, teamId)).data,
  });

  const makeIssueMutation = useMutation({
    mutationFn: async (rockId: string) =>
      (await makeIssueFromRock(token!, teamId, rockId)).data,
    onSuccess: (res) => {
      setFeedback({
        tone: res.created ? "success" : "info",
        text: res.created
          ? `Created Issue: "${res.issue.title}"`
          : `Already linked to unsolved Issue: "${res.issue.title}"`,
      });
      void queryClient.invalidateQueries({ queryKey: ["rocks", teamId] });
      void queryClient.invalidateQueries({ queryKey: ["issues", teamId] });
    },
    onError: (err) => {
      setFeedback({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to escalate Rock.",
      });
    },
  });

  function toggleExpand(rockId: string) {
    setExpandedIds((prev) => ({ ...prev, [rockId]: !prev[rockId] }));
  }

  if (rocksQuery.isLoading) {
    return (
      <Card className="animate-pulse p-5">
        <div className="h-5 w-40 rounded-sm bg-surface-hovered" />
        <div className="mt-4 h-40 w-full rounded-sm bg-surface-hovered" />
      </Card>
    );
  }

  if (rocksQuery.isError) {
    return (
      <Card className="border-l-4 border-l-danger bg-danger-bg p-4">
        <p className="text-sm font-medium text-danger-text">
          Unable to load Rocks: {rocksQuery.error.message}
        </p>
      </Card>
    );
  }

  const data = rocksQuery.data;
  if (!data) return null;

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold leading-5 text-text">Quarterly Rocks</h2>
            <Badge variant="info">{data.quarter}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-text-subtlest">
            Read-only 90-day priorities. Status and progress % are computed server-side from
            Milestones.
          </p>
        </div>
        <Badge appearance="counter">{data.items.length} Rocks</Badge>
      </div>

      {feedback ? (
        <div
          role="status"
          className={cn(
            "border-b border-l-4 px-4 py-2 text-xs font-medium",
            feedback.tone === "error"
              ? "border-danger-lozenge border-l-danger bg-danger-bg text-danger-text"
              : feedback.tone === "info"
                ? "border-info-lozenge border-l-info bg-info-bg text-info-text"
                : "border-success-lozenge border-l-success bg-success-bg text-success-text",
          )}
        >
          {feedback.text}
        </div>
      ) : null}

      <ul className="divide-y divide-border">
        {data.items.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-text-subtlest">
            No Rocks scheduled for {data.quarter}.
          </li>
        ) : (
          data.items.map((rock) => {
            const badge = rockStatusBadge(rock.status);
            const StatusIcon = badge.Icon;
            const expanded = Boolean(expandedIds[rock.id]);
            const hasMilestones = rock.milestones.length > 0;

            return (
              <li
                key={rock.id}
                className="px-4 py-3 transition-colors duration-150 hover:bg-surface-hovered"
              >
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <button
                      type="button"
                      disabled={!hasMilestones}
                      aria-expanded={expanded}
                      aria-label={`Toggle milestones for ${rock.title}`}
                      onClick={() => toggleExpand(rock.id)}
                      className={cn(
                        "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-xs text-text-subtle transition-colors",
                        hasMilestones ? "hover:bg-neutral-alpha hover:text-text" : "opacity-30",
                      )}
                    >
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Target className="h-4 w-4 shrink-0 text-discovery" aria-hidden="true" />
                        <span className="font-mono text-xs text-text-subtlest">
                          {rock.id.toUpperCase()}
                        </span>
                        <span className="text-sm font-medium text-text">{rock.title}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-subtlest">
                        <span className="inline-flex items-center gap-1.5">
                          <Avatar name={rock.owner_name} seed={rock.owner_id} size="xs" />
                          {rock.owner_name}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {hasMilestones
                            ? `${rock.milestones.length} milestones`
                            : "No milestones"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pl-7 sm:shrink-0 sm:gap-4 sm:pl-0">
                    {/* Thin 4px ADS Progress Bar */}
                    <div className="flex min-w-[110px] max-w-[156px] flex-1 items-center gap-2 sm:w-36 sm:flex-none">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-pressed">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-200",
                            rock.status === "off_track"
                              ? "bg-danger"
                              : rock.status === "complete"
                                ? "bg-brand"
                                : "bg-success",
                          )}
                          style={{ width: `${rock.progress_percent}%` }}
                        />
                      </div>
                      <span className="w-9 text-right text-xs font-semibold tabular-nums text-text">
                        {rock.progress_percent}%
                      </span>
                    </div>

                    <Badge variant={badge.variant}>
                      <StatusIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {badge.label}
                    </Badge>

                    {rock.status === "off_track" ? (
                      rock.unsolved_issue_id ? (
                        <Badge
                          variant="danger"
                          appearance="subtle"
                          title={`Linked to unsolved Issue ${rock.unsolved_issue_id}`}
                        >
                          <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Issue
                        </Badge>
                      ) : !readOnly ? (
                        <Button
                          size="compact"
                          variant="outline"
                          disabled={
                            makeIssueMutation.isPending && makeIssueMutation.variables === rock.id
                          }
                          onClick={() => makeIssueMutation.mutate(rock.id)}
                          className="border-danger-lozenge text-danger-text hover:bg-danger hover:text-text-inverse"
                        >
                          <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Make Issue
                        </Button>
                      ) : null
                    ) : null}
                  </div>
                </div>

                {/* Expandable Milestones */}
                {expanded && hasMilestones ? (
                  <ul className="mt-2.5 ml-3 space-y-1 border-l-2 border-border pl-2.5 sm:ml-7 sm:pl-3.5">
                    {rock.milestones.map((ms) => (
                      <li
                        key={ms.id}
                        className="flex flex-col gap-1.5 rounded-xs bg-surface-sunken px-3 py-1.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-2"
                      >
                        <div className="flex items-center gap-2">
                          {ms.done ? (
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0 text-success"
                              aria-hidden="true"
                            />
                          ) : (
                            <Circle
                              className="h-3.5 w-3.5 shrink-0 text-text-disabled"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className={cn(
                              "font-medium text-text",
                              ms.done && "line-through opacity-75",
                            )}
                          >
                            {ms.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums text-text-subtlest">
                            Due {ms.due_date}
                          </span>
                          {ms.is_past_due ? (
                            <Badge variant="danger">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              Past due
                            </Badge>
                          ) : ms.done ? (
                            <Badge variant="success">Done</Badge>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </Card>
  );
}
