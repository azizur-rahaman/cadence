"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock, Link2, XCircle } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import {
  ApiClientError,
  fetchScorecard,
  makeIssueFromMeasurable,
  upsertScore,
} from "@/lib/api";
import type { IssueDto, MeasurableStatus, ScoreCellDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

export interface ScorecardSectionProps {
  teamId: string;
  highlightWeek?: string;
  readOnly?: boolean;
  onIssueCreated?: (issue: IssueDto, created: boolean) => void;
  onMutated?: () => void;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortWeek(weekIso: string): string {
  const parts = weekIso.split("-");
  if (parts.length !== 3) return weekIso;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  return `${MONTHS[monthIdx] ?? parts[1]} ${day}`;
}

function formatScoreValue(val: number | null): string {
  if (val === null) return "—";
  return Number.isInteger(val) ? String(val) : String(val);
}

function statusMeta(status: MeasurableStatus) {
  if (status === "on_track") {
    return {
      cellClass: "bg-success-bg text-success-text border-success-lozenge",
      label: "On track",
      Icon: CheckCircle2,
    };
  }
  if (status === "off_track") {
    return {
      cellClass: "bg-danger-bg text-danger-text border-danger-lozenge",
      label: "Off track",
      Icon: XCircle,
    };
  }
  return {
    cellClass: "bg-surface-sunken text-text-subtle border-border",
    label: "Pending",
    Icon: Clock,
  };
}

export function ScorecardSection({
  teamId,
  highlightWeek,
  readOnly = false,
  onIssueCreated,
  onMutated,
}: ScorecardSectionProps) {
  const { token, user } = useSession();
  const queryClient = useQueryClient();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastAutoScrolledKeyRef = useRef<string | null>(null);

  const [editingCell, setEditingCell] = useState<{
    measurableId: string;
    weekStart: string;
    draft: string;
    expectedVersion: number;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const scorecardQuery = useQuery({
    queryKey: ["scorecard", teamId, user?.id],
    enabled: Boolean(token && teamId),
    queryFn: async () => (await fetchScorecard(token!, teamId)).data,
  });

  const upsertMutation = useMutation({
    mutationFn: async (vars: {
      measurableId: string;
      weekStart: string;
      value: number;
      expectedVersion: number;
    }) =>
      (
        await upsertScore(
          token!,
          teamId,
          vars.measurableId,
          vars.weekStart,
          vars.value,
          vars.expectedVersion,
        )
      ).data,
    onSuccess: (updated) => {
      setEditingCell(null);
      setFeedback({
        tone: "success",
        text: `Saved score ${updated.value} for week of ${formatShortWeek(updated.week_start)} (${statusMeta(updated.status).label}).`,
      });
      void queryClient.invalidateQueries({ queryKey: ["scorecard", teamId] });
      onMutated?.();
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.code === "STALE_VERSION") {
        setEditingCell(null);
        void queryClient.invalidateQueries({ queryKey: ["scorecard", teamId] });
        setFeedback({
          tone: "error",
          text: "Updated by another teammate — refreshed to the latest score version.",
        });
        return;
      }
      setFeedback({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to save score.",
      });
    },
  });

  const makeIssueMutation = useMutation({
    mutationFn: async (vars: { measurableId: string; weekStart: string }) =>
      (await makeIssueFromMeasurable(token!, teamId, vars.measurableId, vars.weekStart)).data,
    onSuccess: (res) => {
      setFeedback({
        tone: res.created ? "success" : "info",
        text: res.created
          ? `Created Issue: "${res.issue.title}"`
          : `Already linked to unsolved Issue: "${res.issue.title}"`,
      });
      void queryClient.invalidateQueries({ queryKey: ["scorecard", teamId] });
      void queryClient.invalidateQueries({ queryKey: ["issues", teamId] });
      onIssueCreated?.(res.issue, res.created);
      onMutated?.();
    },
    onError: (err) => {
      setFeedback({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to create Issue.",
      });
    },
  });

  function startEdit(measurableId: string, cell: ScoreCellDto) {
    if (readOnly) return;
    setFeedback(null);
    setEditingCell({
      measurableId,
      weekStart: cell.week_start,
      draft: cell.value !== null ? String(cell.value) : "",
      expectedVersion: cell.version ?? 0,
    });
  }

  function commitEdit() {
    if (!editingCell) return;
    const trimmed = editingCell.draft.trim();
    if (trimmed === "") {
      setEditingCell(null);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      setFeedback({ tone: "error", text: "Please enter a valid number." });
      return;
    }
    upsertMutation.mutate({
      measurableId: editingCell.measurableId,
      weekStart: editingCell.weekStart,
      value: num,
      expectedVersion: editingCell.expectedVersion,
    });
  }

  const scorecard = scorecardQuery.data;

  // Auto-scroll once per team/view load to the most recent / current weeks on the right.
  useEffect(() => {
    if (!scorecard || !scrollContainerRef.current) return;
    const autoScrollKey = `${teamId}:${highlightWeek ?? scorecard.current_week_start}`;
    if (lastAutoScrolledKeyRef.current === autoScrollKey) return;
    lastAutoScrolledKeyRef.current = autoScrollKey;

    const el = scrollContainerRef.current;
    requestAnimationFrame(() => {
      el.scrollLeft = el.scrollWidth - el.clientWidth;
    });
  }, [scorecard, teamId, highlightWeek]);

  if (scorecardQuery.isLoading) {
    return (
      <Card className="animate-pulse p-5">
        <div className="h-5 w-40 rounded-sm bg-surface-hovered" />
        <div className="mt-4 h-48 w-full rounded-sm bg-surface-hovered" />
      </Card>
    );
  }

  if (scorecardQuery.isError) {
    return (
      <Card className="border-l-4 border-l-danger bg-danger-bg p-4">
        <p className="text-sm font-medium text-danger-text">
          Unable to load Scorecard: {scorecardQuery.error.message}
        </p>
      </Card>
    );
  }

  if (!scorecard) return null;

  const effectiveHighlight = highlightWeek ?? scorecard.last_closed_week_start;

  return (
    <Card className="overflow-hidden p-0">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-base font-semibold leading-5 text-text">13-Week Scorecard</h2>
          <p className="mt-0.5 text-xs text-text-subtlest">
            {readOnly
              ? "Read-only view. Statuses are computed server-side."
              : "Click any cell to enter or update a score. Turn off-track cells into Issues in one click."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="success">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            On track
          </Badge>
          <Badge variant="danger">
            <XCircle className="h-3 w-3" aria-hidden="true" />
            Off track
          </Badge>
          <Badge variant="neutral">
            <Clock className="h-3 w-3" aria-hidden="true" />
            Pending
          </Badge>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {feedback ? (
        <div
          role="status"
          className={cn(
            "flex items-center justify-between border-b border-l-4 px-4 py-2 text-xs font-medium",
            feedback.tone === "success" &&
              "border-b-success-lozenge border-l-success bg-success-bg text-success-text",
            feedback.tone === "info" &&
              "border-b-info-lozenge border-l-info bg-info-bg text-info-text",
            feedback.tone === "error" &&
              "border-b-danger-lozenge border-l-danger bg-danger-bg text-danger-text",
          )}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="ml-4 font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Scrollable 13-Week Compact ADS Table */}
      <div
        ref={scrollContainerRef}
        className="relative w-full max-w-full overflow-x-auto overscroll-x-contain"
      >
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr className="bg-surface-sunken text-text-subtle">
              <th className="sticky left-0 z-30 w-[132px] min-w-[132px] max-w-[132px] border-b border-r border-border bg-surface-sunken px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.03em] shadow-[2px_0_6px_-2px_rgba(9,30,66,0.12)] sm:w-[190px] sm:min-w-[190px] sm:max-w-[220px] sm:px-3">
                Measurable
              </th>
              <th className="min-w-[116px] border-b border-r border-border px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.03em] sm:min-w-[120px]">
                Owner
              </th>
              <th className="min-w-[74px] border-b border-r border-border px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.03em]">
                Goal
              </th>
              {scorecard.weeks.map((week) => {
                const isHighlighted = week === effectiveHighlight;
                const isCurrent = week === scorecard.current_week_start;
                return (
                  <th
                    key={week}
                    className={cn(
                      "min-w-[82px] border-b border-r border-border px-1.5 py-2 text-center text-[11px] font-semibold tabular-nums last:border-r-0 sm:min-w-[88px]",
                      isHighlighted && "bg-brand-subtle text-brand",
                    )}
                  >
                    <div>{formatShortWeek(week)}</div>
                    {highlightWeek && week === highlightWeek ? (
                      <span className="mt-0.5 inline-block rounded-xs bg-brand px-1 py-px text-[10px] font-bold uppercase text-text-inverse">
                        Review
                      </span>
                    ) : isCurrent ? (
                      <span className="mt-0.5 inline-block rounded-xs bg-surface-pressed px-1 py-px text-[10px] font-bold uppercase text-text-subtle">
                        Current
                      </span>
                    ) : null}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {scorecard.measurables.map((row, rowIdx) => {
              const isLastRow = rowIdx === scorecard.measurables.length - 1;
              return (
                <tr key={row.id} className="group transition-colors hover:bg-surface-hovered">
                  <td
                    className={cn(
                      "sticky left-0 z-20 w-[132px] min-w-[132px] max-w-[132px] border-r border-border bg-surface px-2.5 py-2 shadow-[2px_0_6px_-2px_rgba(9,30,66,0.12)] group-hover:bg-surface-hovered sm:w-[190px] sm:min-w-[190px] sm:max-w-[220px] sm:px-3",
                      !isLastRow && "border-b",
                    )}
                  >
                    <div className="text-xs font-medium leading-4 text-text sm:text-sm sm:leading-5">
                      {row.name}
                    </div>
                    <div className="text-[10px] text-text-subtlest sm:text-[11px]">
                      {row.unit} · Goal {row.goal.label}
                    </div>
                  </td>
                  <td
                    className={cn(
                      "border-r border-border px-3 py-2 text-text-subtle",
                      !isLastRow && "border-b",
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <Avatar name={row.owner_name} seed={row.owner_id} size="xs" />
                      <span className="truncate">{row.owner_name}</span>
                    </div>
                  </td>
                  <td
                    className={cn(
                      "border-r border-border px-2.5 py-2 font-semibold tabular-nums text-text",
                      !isLastRow && "border-b",
                    )}
                  >
                    {row.goal.label}
                  </td>
                  {row.cells.map((cell) => {
                    const meta = statusMeta(cell.status);
                    const Icon = meta.Icon;
                    const isEditing =
                      editingCell?.measurableId === row.id &&
                      editingCell?.weekStart === cell.week_start;
                    const isHighlighted = cell.week_start === effectiveHighlight;
                    const isMakingIssue =
                      makeIssueMutation.isPending &&
                      makeIssueMutation.variables?.measurableId === row.id &&
                      makeIssueMutation.variables?.weekStart === cell.week_start;

                    return (
                      <td
                        key={cell.week_start}
                        className={cn(
                          "border-r border-border p-1 text-center align-middle last:border-r-0",
                          !isLastRow && "border-b",
                          isHighlighted && "bg-brand-subtle",
                        )}
                      >
                      <div
                        className={cn(
                          "relative flex min-h-[44px] flex-col items-center justify-center rounded-xs border px-1 py-1 transition-colors duration-150",
                          meta.cellClass,
                          !readOnly && !isEditing && "cursor-pointer hover:brightness-95",
                        )}
                        onClick={() => {
                          if (!isEditing) startEdit(row.id, cell);
                        }}
                      >
                        {isEditing ? (
                          <input
                            type="number"
                            step="any"
                            autoFocus
                            aria-label={`Score for ${row.name}, week of ${cell.week_start}`}
                            value={editingCell.draft}
                            onChange={(e) =>
                              setEditingCell({ ...editingCell, draft: e.target.value })
                            }
                            onClick={(e) => e.stopPropagation()}
                            onBlur={commitEdit}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitEdit();
                              } else if (e.key === "Escape") {
                                setEditingCell(null);
                              }
                            }}
                            className="ads-input h-6 w-14 px-1 text-center text-xs font-semibold tabular-nums"
                          />
                        ) : (
                          <>
                            <div className="flex items-center gap-1 text-xs font-semibold tabular-nums">
                              <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{formatScoreValue(cell.value)}</span>
                            </div>
                            <span className="sr-only">{meta.label}</span>
                          </>
                        )}

                        {/* Off-track Make it an Issue / Linked lozenge */}
                        {cell.status === "off_track" && !isEditing ? (
                          cell.unsolved_issue_id ? (
                            <button
                              type="button"
                              title={`Linked to unsolved Issue ${cell.unsolved_issue_id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFeedback({
                                  tone: "info",
                                  text: `Linked to unsolved Issue ${(cell.unsolved_issue_id ?? "").toUpperCase()} (${row.name}, week of ${formatShortWeek(cell.week_start)}). View or solve it in Issues.`,
                                });
                              }}
                              className="mt-0.5 inline-flex items-center gap-0.5 rounded-xs bg-surface/90 px-1 py-px text-[10px] font-bold uppercase text-danger-text transition-colors hover:bg-surface"
                            >
                              <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                              Issue
                            </button>
                          ) : !readOnly ? (
                            <button
                              type="button"
                              disabled={isMakingIssue}
                              onClick={(e) => {
                                e.stopPropagation();
                                makeIssueMutation.mutate({
                                  measurableId: row.id,
                                  weekStart: cell.week_start,
                                });
                              }}
                              className="mt-0.5 inline-flex items-center gap-0.5 whitespace-nowrap rounded-xs bg-surface px-1.5 py-px text-[10px] font-semibold text-danger-text ring-1 ring-danger-lozenge transition-colors hover:bg-danger hover:text-text-inverse hover:ring-danger disabled:opacity-50"
                            >
                              <AlertCircle className="h-2.5 w-2.5" aria-hidden="true" />
                              {isMakingIssue ? "..." : "Make Issue"}
                            </button>
                          ) : null
                        ) : null}
                      </div>
                    </td>
                  );
                })}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
