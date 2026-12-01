"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Clock, Star, Users, XCircle } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { buttonClassName } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { fetchIssues, fetchScorecard } from "@/lib/api";
import type { IssueDto, MeasurableRowDto, MeetingStateDto } from "@/lib/types";
import { useSession } from "@/providers/AppProviders";

interface MeetingSummaryProps {
  meeting: MeetingStateDto;
}

export function MeetingSummary({ meeting }: MeetingSummaryProps) {
  const { token } = useSession();
  const summary = meeting.summary;

  const scorecardQuery = useQuery({
    queryKey: ["scorecard", meeting.team_id, "summary-lookup"],
    enabled: Boolean(token && summary),
    queryFn: async () => (await fetchScorecard(token!, meeting.team_id)).data,
  });

  const issuesQuery = useQuery({
    queryKey: ["issues", meeting.team_id, "summary-lookup"],
    enabled: Boolean(token && summary),
    queryFn: async () => (await fetchIssues(token!, meeting.team_id)).data,
  });

  if (!summary) return null;

  const measurableEntries = Object.entries(summary.measurable_status);
  const measurableMap = new Map<string, MeasurableRowDto>(
    (scorecardQuery.data?.measurables ?? []).map((m) => [m.id, m]),
  );

  const issueMap = new Map<string, IssueDto>();
  if (issuesQuery.data) {
    for (const iss of [...issuesQuery.data.unsolved, ...issuesQuery.data.solved]) {
      issueMap.set(iss.id, iss);
    }
  }

  const todoMap = new Map(meeting.todos_created.map((td) => [td.id, td]));
  const attendeeNameMap = new Map(meeting.attendees.map((a) => [a.user_id, a.name]));

  return (
    <div className="space-y-5" data-testid="meeting-summary">
      {/* Top Banner */}
      <Card className="flex flex-wrap items-center justify-between gap-4 border-l-4 border-l-success bg-success-bg">
        <div>
          <Badge variant="success">Immutable Meeting Summary</Badge>
          <h2 className="mt-1.5 text-lg font-semibold leading-6 text-text">
            Level 10 Meeting Complete
          </h2>
          <p className="mt-0.5 text-xs text-text-subtle">
            Reviewed Scorecard week <strong className="tabular-nums">{summary.scorecard_week}</strong>{" "}
            · Facilitated by {meeting.facilitator_name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-sm border border-border bg-surface px-3.5 py-2 shadow-card">
            <Star className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <div className="whitespace-nowrap text-[11px] font-medium uppercase tracking-wide text-text-subtlest">
                Avg Rating
              </div>
              <div className="whitespace-nowrap text-base font-bold leading-5 tabular-nums text-text">
                {summary.rating !== null ? `${summary.rating.toFixed(1)} / 10` : "No ratings"}
              </div>
            </div>
          </div>
          <Link href="/" className={buttonClassName({ variant: "secondary", size: "sm" })}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Team Page
          </Link>
        </div>
      </Card>

      {/* Jira Two-Column Detail View: Left Scorecard Snapshot, Right Details Panel */}
      <div className="grid gap-5 lg:grid-cols-[1fr_420px]">
        {/* Left: Scorecard Snapshot */}
        <Card>
          <h3 className="text-xs font-bold uppercase tracking-[0.03em] text-text-subtle">
            Scorecard Status ({summary.scorecard_week})
          </h3>
          <ul className="mt-3 divide-y divide-border rounded-sm border border-border">
            {measurableEntries.map(([mid, st]) => {
              const measurable = measurableMap.get(mid);
              return (
                <li
                  key={mid}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs transition-colors hover:bg-surface-hovered"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-medium text-text-subtlest">
                        {mid.toUpperCase()}
                      </span>
                      <span className="truncate text-sm font-medium text-text">
                        {measurable ? measurable.name : mid.toUpperCase()}
                      </span>
                    </div>
                    {measurable ? (
                      <div className="mt-0.5 text-[11px] text-text-subtlest">
                        {measurable.owner_name} · Goal {measurable.goal.label} {measurable.unit}
                      </div>
                    ) : null}
                  </div>
                  {st === "on_track" ? (
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      On track
                    </Badge>
                  ) : st === "off_track" ? (
                    <Badge variant="danger">
                      <XCircle className="h-3 w-3" aria-hidden="true" />
                      Off track
                    </Badge>
                  ) : (
                    <Badge variant="neutral">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Pending
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>

        {/* Right: Jira Details Panel */}
        <div className="space-y-5">
          <Card>
            <h3 className="text-xs font-bold uppercase tracking-[0.03em] text-text-subtle">
              Outcomes
            </h3>
            <div className="mt-3 space-y-3">
              {/* Issues Solved */}
              <div className="rounded-sm border border-border bg-surface-sunken p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-subtle">Issues Solved</span>
                  <Badge appearance="counter">{summary.issues_solved.length}</Badge>
                </div>
                {summary.issues_solved.length > 0 ? (
                  <ul className="mt-2 space-y-1.5">
                    {summary.issues_solved.map((iid) => {
                      const iss = issueMap.get(iid);
                      return (
                        <li
                          key={iid}
                          className="rounded-sm border border-border bg-surface px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-text-subtlest">
                              {iid.toUpperCase()}
                            </span>
                            <span className="font-medium text-text">
                              {iss ? iss.title : iid}
                            </span>
                          </div>
                          {iss?.resolution_note ? (
                            <p className="mt-0.5 text-[11px] text-text-subtle">
                              Resolution: {iss.resolution_note}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] text-text-subtlest">
                    No Issues solved during this meeting.
                  </p>
                )}
              </div>

              {/* To-Dos Created */}
              <div className="rounded-sm border border-border bg-surface-sunken p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-subtle">To-Dos Created</span>
                  <Badge appearance="counter">{summary.todos_created.length}</Badge>
                </div>
                {summary.todos_created.length > 0 ? (
                  <ul className="mt-2 space-y-1.5">
                    {summary.todos_created.map((tid) => {
                      const td = todoMap.get(tid);
                      return (
                        <li
                          key={tid}
                          className="rounded-sm border border-border bg-surface px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-text-subtlest">
                              {tid.toUpperCase()}
                            </span>
                            <span className="font-medium text-text">{td ? td.title : tid}</span>
                          </div>
                          {td ? (
                            <p className="mt-0.5 text-[11px] text-text-subtlest tabular-nums">
                              {td.owner_name} · Due {td.due_date}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] text-text-subtlest">
                    No To-Dos created during this meeting.
                  </p>
                )}
              </div>
            </div>
          </Card>

          <Card>
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-brand" aria-hidden="true" />
              <h3 className="text-xs font-bold uppercase tracking-[0.03em] text-text-subtle">
                Attendees ({summary.attendee_ids.length})
              </h3>
            </div>
            <ul className="mt-3 space-y-1.5">
              {summary.attendee_ids.map((uid) => {
                const name = attendeeNameMap.get(uid) ?? uid;
                return (
                  <li
                    key={uid}
                    className="flex items-center gap-2 rounded-sm bg-surface-sunken px-2.5 py-1.5 text-xs font-medium text-text"
                  >
                    <Avatar name={name} seed={uid} size="xs" />
                    <span>{name}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
