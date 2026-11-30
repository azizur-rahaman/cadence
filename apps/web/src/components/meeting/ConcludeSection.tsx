"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Eye, ListChecks, Star } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { ApiClientError, submitMeetingRating } from "@/lib/api";
import type { MeetingStateDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

interface ConcludeSectionProps {
  meeting: MeetingStateDto;
  readOnly?: boolean;
}

const RATING_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function ConcludeSection({ meeting, readOnly = false }: ConcludeSectionProps) {
  const { token, user } = useSession();
  const queryClient = useQueryClient();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const myRating = meeting.ratings.find((r) => r.user_id === user?.id)?.rating ?? null;

  const rateMutation = useMutation({
    mutationFn: async (rating: number) =>
      (await submitMeetingRating(token!, meeting.id, rating)).data,
    onSuccess: (updated) => {
      setErrorMsg(null);
      queryClient.setQueryData(["meeting", meeting.id], updated);
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to submit rating.");
    },
  });

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {/* Recap New To-Dos */}
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-brand" aria-hidden="true" />
            <h2 className="text-base font-semibold leading-5 text-text">New To-Dos Recap</h2>
          </div>
          <Badge appearance="counter">{meeting.todos_created.length} created</Badge>
        </div>
        <p className="mt-1 text-xs text-text-subtlest">
          Review every commitment created during this meeting before rating and closing.
        </p>

        <ul className="mt-3 space-y-1.5">
          {meeting.todos_created.length === 0 ? (
            <li className="rounded-sm border border-dashed border-border px-4 py-6 text-center text-xs text-text-subtlest">
              No new To-Dos were created during this meeting.
            </li>
          ) : (
            meeting.todos_created.map((td) => (
              <li
                key={td.id}
                className="flex items-center justify-between gap-3 rounded-sm border border-border bg-surface-sunken px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                  <span className="truncate font-medium text-text">{td.title}</span>
                </div>
                <span className="shrink-0 text-text-subtlest tabular-nums">
                  {td.owner_name} · Due {td.due_date}
                </span>
              </li>
            ))
          )}
        </ul>
      </Card>

      {/* Rate the Meeting (1–10) */}
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 text-warning" aria-hidden="true" />
            <h2 className="text-base font-semibold leading-5 text-text">
              Rate This Meeting (1–10)
            </h2>
          </div>
          <Badge variant="info" appearance="subtle" className="tabular-nums">
            Average: {meeting.average_rating !== null ? meeting.average_rating.toFixed(1) : "—"}
          </Badge>
        </div>

        {readOnly ? (
          <div className="mt-3 flex items-center gap-2 rounded-sm border border-warning-lozenge border-l-4 border-l-warning bg-warning-bg px-3 py-2 text-xs text-warning-text">
            <Eye className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>Observers cannot submit a meeting rating.</span>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-xs text-text-subtlest">
              Select a score from 1 to 10. You can update your rating until the facilitator ends
              the meeting.
            </p>
            <div className="mt-3 grid grid-cols-5 gap-1.5 sm:grid-cols-10">
              {RATING_VALUES.map((val) => {
                const selected = myRating === val;
                return (
                  <button
                    key={val}
                    type="button"
                    disabled={rateMutation.isPending}
                    aria-pressed={selected}
                    aria-label={`Rate meeting ${val} out of 10`}
                    onClick={() => rateMutation.mutate(val)}
                    className={cn(
                      "h-9 rounded-sm border text-sm font-semibold tabular-nums transition-colors duration-150",
                      selected
                        ? "border-brand bg-brand text-text-inverse"
                        : "border-border bg-surface text-text hover:border-brand hover:bg-brand-subtle hover:text-brand",
                    )}
                  >
                    {val}
                  </button>
                );
              })}
            </div>
            {errorMsg ? (
              <p role="alert" className="mt-2 text-xs font-medium text-danger-text">
                {errorMsg}
              </p>
            ) : null}
          </div>
        )}

        {/* Submitted Ratings List */}
        <div className="mt-4 border-t border-border pt-3.5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.03em] text-text-subtle">
            Submitted Ratings ({meeting.ratings.length})
          </h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {meeting.ratings.length === 0 ? (
              <li className="text-xs text-text-subtlest">No ratings submitted yet.</li>
            ) : (
              meeting.ratings.map((r) => (
                <li
                  key={r.user_id}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-sunken px-2.5 py-1 text-xs font-medium text-text"
                >
                  <Avatar name={r.name} seed={r.user_id} size="xs" />
                  <span>{r.name}</span>
                  <span className="font-bold text-brand tabular-nums">{r.rating}/10</span>
                </li>
              ))
            )}
          </ul>
        </div>
      </Card>
    </div>
  );
}
