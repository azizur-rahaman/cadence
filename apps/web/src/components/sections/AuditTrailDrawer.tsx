"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { fetchAuditLogs } from "@/lib/api";
import type { AuditEntityType, AuditLogDto } from "@/lib/types";
import { cn, formatCompanyDateTime } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

interface AuditTrailDrawerProps {
  teamId: string;
  teamName: string;
  open: boolean;
  onClose: () => void;
}

const ENTITY_FILTERS: Array<{ id: AuditEntityType | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "score", label: "Scores" },
  { id: "issue", label: "Issues" },
  { id: "todo", label: "To-Dos" },
  { id: "meeting", label: "Meetings" },
];

const ACTION_LABELS: Record<string, string> = {
  "score.upserted": "Updated score",
  "issue.created": "Created issue",
  "issue.escalated_from_measurable": "Escalated off-track Measurable to Issue",
  "issue.escalated_from_rock": "Escalated off-track Rock to Issue",
  "issue.escalated_from_todo": "Escalated overdue To-Do to Issue",
  "issue.priority_updated": "Changed issue priority",
  "issue.solved": "Solved issue",
  "todo.created": "Created To-Do",
  "todo.completed": "Completed To-Do",
  "todo.reopened": "Reopened To-Do",
  "meeting.started": "Started Level 10 meeting",
  "meeting.advanced": "Advanced meeting section",
  "meeting.ended": "Ended meeting",
  "meeting.rated": "Rated meeting",
};

function summarizeDiff(entry: AuditLogDto): string {
  const before = entry.before_state ?? {};
  const after = entry.after_state;
  if (entry.action === "score.upserted") {
    const prev = before.value !== undefined ? `${String(before.value)} → ` : "";
    return `${String(after.measurable_id)} (${String(after.week_start)}): ${prev}${String(after.value)}`;
  }
  if (entry.action === "issue.priority_updated") {
    const prevP = before.priority ? `P${String(before.priority)}` : "Unranked";
    const nextP = after.priority ? `P${String(after.priority)}` : "Unranked";
    return `"${String(after.title ?? entry.entity_id)}": ${prevP} → ${nextP}`;
  }
  if (entry.action === "issue.solved") {
    return `"${String(after.title ?? entry.entity_id)}" — ${String(after.resolution_note ?? "")}`;
  }
  if (entry.action === "meeting.advanced" || entry.action === "meeting.ended") {
    const prevS = before.section ? `${String(before.section)} → ` : "";
    return `Section: ${prevS}${String(after.section)}`;
  }
  if (entry.action === "meeting.rated") {
    const prevR = before.rating !== undefined ? `${String(before.rating)}/10 → ` : "";
    return `Rating: ${prevR}${String(after.rating)}/10`;
  }
  if (typeof after.title === "string") {
    return `"${after.title}"`;
  }
  return entry.entity_id;
}

export function AuditTrailDrawer({ teamId, teamName, open, onClose }: AuditTrailDrawerProps) {
  const { token, user } = useSession();
  const [filter, setFilter] = useState<AuditEntityType | "all">("all");

  const auditQuery = useQuery({
    queryKey: ["audit-logs", teamId, filter, user?.id],
    enabled: open && Boolean(token && teamId),
    queryFn: async () =>
      (
        await fetchAuditLogs(token!, teamId, {
          entityType: filter === "all" ? null : filter,
          limit: 50,
        })
      ).data,
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Team Audit Trail"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-lg flex-col border-l border-border bg-surface shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-brand" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-text">Activity & Audit Trail</h2>
              <p className="text-xs text-text-subtlest">
                Append-only history for {teamName} ({auditQuery.data?.total ?? 0} events)
              </p>
            </div>
          </div>
          <Button variant="ghost" size="compact" aria-label="Close activity drawer" onClick={onClose}>
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-border bg-surface-sunken px-5 py-2.5">
          {ENTITY_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={cn(
                "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
                filter === item.id
                  ? "bg-brand text-text-inverse"
                  : "bg-surface text-text-subtle hover:bg-neutral-alpha hover:text-text",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {auditQuery.isLoading ? (
            <p className="text-xs text-text-subtlest">Loading audit events...</p>
          ) : auditQuery.isError ? (
            <p className="text-xs text-danger-text">{auditQuery.error.message}</p>
          ) : !auditQuery.data || auditQuery.data.items.length === 0 ? (
            <div className="rounded-sm border border-dashed border-border px-4 py-8 text-center text-xs text-text-subtlest">
              No audit events recorded yet for this filter. Make an edit or run a meeting to see
              who changed what and when.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {auditQuery.data.items.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-sm border border-border bg-surface p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Avatar name={entry.actor_name} seed={entry.actor_id} size="xs" />
                      <div>
                        <span className="font-semibold text-text">{entry.actor_name}</span>{" "}
                        <span className="text-text-subtle">
                          {ACTION_LABELS[entry.action] ?? entry.action}
                        </span>
                      </div>
                    </div>
                    <Badge variant="neutral" appearance="subtle">
                      {entry.entity_type}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-text">{summarizeDiff(entry)}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-text-subtlest tabular-nums">
                    <span>{formatCompanyDateTime(entry.created_at)}</span>
                    {entry.request_id ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{entry.request_id}</span>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
