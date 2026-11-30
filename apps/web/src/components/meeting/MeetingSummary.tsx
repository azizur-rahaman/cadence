"use client";

import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock, Star, Users, XCircle } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { MeetingStateDto } from "@/lib/types";

interface MeetingSummaryProps {
  meeting: MeetingStateDto;
}

export function MeetingSummary({ meeting }: MeetingSummaryProps) {
  const summary = meeting.summary;
  if (!summary) return null;

  const measurableEntries = Object.entries(summary.measurable_status);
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
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-sm border border-border bg-surface px-3.5 py-2 shadow-card">
            <Star className="h-4 w-4 text-warning" aria-hidden="true" />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-text-subtlest">
                Avg Rating
              </div>
              <div className="text-base font-bold leading-5 tabular-nums text-text">
                {summary.rating !== null ? `${summary.rating.toFixed(1)} / 10` : "No ratings"}
              </div>
            </div>
          </div>
          <Link href="/">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Team Page
            </Button>
          </Link>
        </div>
      </Card>

      {/* Jira Two-Column Detail View: Left Scorecard Snapshot, Right Details Panel */}
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        {/* Left: Scorecard Snapshot */}
        <Card>
          <h3 className="text-xs font-bold uppercase tracking-[0.03em] text-text-subtle">
            Scorecard Status ({summary.scorecard_week})
          </h3>
          <ul className="mt-3 divide-y divide-border rounded-sm border border-border">
            {measurableEntries.map(([mid, st]) => (
              <li
                key={mid}
                className="flex items-center justify-between px-3 py-2 text-xs transition-colors hover:bg-surface-hovered"
              >
                <span className="font-mono font-medium text-text">{mid.toUpperCase()}</span>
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
            ))}
          </ul>
        </Card>

        {/* Right: Jira Details Panel */}
        <div className="space-y-5">
          <Card>
            <h3 className="text-xs font-bold uppercase tracking-[0.03em] text-text-subtle">
              Outcomes
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-sm border border-border bg-surface-sunken p-3">
                <div className="text-xs text-text-subtlest">Issues Solved</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-text">
                  {summary.issues_solved.length}
                </div>
                {summary.issues_solved.length > 0 ? (
                  <p className="mt-1 font-mono text-[11px] text-text-subtle">
                    {summary.issues_solved.join(", ")}
                  </p>
                ) : null}
              </div>
              <div className="rounded-sm border border-border bg-surface-sunken p-3">
                <div className="text-xs text-text-subtlest">To-Dos Created</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-text">
                  {summary.todos_created.length}
                </div>
                {summary.todos_created.length > 0 ? (
                  <p className="mt-1 font-mono text-[11px] text-text-subtle">
                    {summary.todos_created.join(", ")}
                  </p>
                ) : null}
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
