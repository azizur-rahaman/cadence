"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Link2,
  Square,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ApiClientError, fetchTodos, makeIssueFromTodo, toggleTodoDone } from "@/lib/api";
import { cn, formatCompanyDateTime } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

export interface TodosSectionProps {
  teamId: string;
  readOnly?: boolean;
  onMutated?: () => void;
}

export function TodosSection({ teamId, readOnly = false, onMutated }: TodosSectionProps) {
  const { token, user } = useSession();
  const queryClient = useQueryClient();

  const [showCompleted, setShowCompleted] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const todosQuery = useQuery({
    queryKey: ["todos", teamId, user?.id],
    enabled: Boolean(token && teamId),
    queryFn: async () => (await fetchTodos(token!, teamId)).data,
  });

  const toggleMutation = useMutation({
    mutationFn: async (vars: { todoId: string; done: boolean }) =>
      (await toggleTodoDone(token!, vars.todoId, vars.done)).data,
    onSuccess: () => {
      setFeedback(null);
      void queryClient.invalidateQueries({ queryKey: ["todos", teamId] });
      onMutated?.();
    },
    onError: (err) => {
      setFeedback({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to update To-Do.",
      });
    },
  });

  const makeIssueMutation = useMutation({
    mutationFn: async (todoId: string) =>
      (await makeIssueFromTodo(token!, teamId, todoId)).data,
    onSuccess: (res) => {
      setFeedback({
        tone: res.created ? "success" : "info",
        text: res.created
          ? `Created Issue: "${res.issue.title}"`
          : `Already linked to unsolved Issue: "${res.issue.title}"`,
      });
      void queryClient.invalidateQueries({ queryKey: ["todos", teamId] });
      void queryClient.invalidateQueries({ queryKey: ["issues", teamId] });
      onMutated?.();
    },
    onError: (err) => {
      setFeedback({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to escalate To-Do.",
      });
    },
  });

  if (todosQuery.isLoading) {
    return (
      <Card className="animate-pulse p-5">
        <div className="h-5 w-36 rounded-sm bg-surface-hovered" />
        <div className="mt-4 h-40 w-full rounded-sm bg-surface-hovered" />
      </Card>
    );
  }

  if (todosQuery.isError) {
    return (
      <Card className="border-l-4 border-l-danger bg-danger-bg p-4">
        <p className="text-sm font-medium text-danger-text">
          Unable to load To-Dos: {todosQuery.error.message}
        </p>
      </Card>
    );
  }

  const data = todosQuery.data;
  if (!data) return null;

  const openItems = data.items.filter((t) => t.done_at === null);
  const doneItems = data.items.filter((t) => t.done_at !== null);
  const closedComp = data.last_closed_week_completion;
  const currComp = data.current_week_completion;

  return (
    <Card className="overflow-hidden p-0">
      {/* Header + 90% Target KPI Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold leading-5 text-text">To-Dos</h2>
            <Badge appearance="counter">{openItems.length} open</Badge>
            {data.overdue_count > 0 ? (
              <Badge variant="danger">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {data.overdue_count} overdue
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-text-subtlest">
            7-day commitments. Weekly target is ≥ 90% completed by Sunday 23:59 company time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {closedComp ? (
            <Badge
              variant={closedComp.meets_target ? "success" : "danger"}
              appearance="subtle"
              className="tabular-nums"
            >
              Last week ({closedComp.week_start}): {closedComp.done}/{closedComp.due} (
              {closedComp.rate_percent}%) ·{" "}
              {closedComp.meets_target ? "90% Target Met" : "Below 90%"}
            </Badge>
          ) : null}
          {currComp ? (
            <Badge variant="neutral" appearance="subtle" className="tabular-nums">
              This week: {currComp.done}/{currComp.due} ({currComp.rate_percent}%)
            </Badge>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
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

      {/* Structured Jira-Style Task List Header */}
      {openItems.length > 0 ? (
        <div className="hidden grid-cols-[1fr_170px_115px_108px] items-center gap-2 border-b border-border bg-surface-sunken px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.03em] text-text-subtle sm:grid">
          <span>Action Item</span>
          <span>Owner</span>
          <span className="text-right">Due Date</span>
          <span className="text-right">Escalate</span>
        </div>
      ) : null}

      {/* Open To-Dos */}
      <ul className="divide-y divide-border">
        {openItems.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-text-subtlest">
            All To-Dos are completed!
          </li>
        ) : (
          openItems.map((todo) => (
            <li
              key={todo.id}
              className="grid grid-cols-1 items-center gap-2 px-4 py-2.5 transition-colors duration-150 hover:bg-surface-hovered sm:grid-cols-[1fr_170px_115px_108px]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  disabled={readOnly || toggleMutation.isPending}
                  aria-label={`Mark "${todo.title}" done`}
                  onClick={() => toggleMutation.mutate({ todoId: todo.id, done: true })}
                  className={cn(
                    "shrink-0 rounded-xs text-border-input transition-colors",
                    !readOnly && "hover:text-brand",
                    readOnly && "cursor-not-allowed opacity-50",
                  )}
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                </button>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-text-subtlest">
                    {todo.id.toUpperCase()}
                  </span>
                  <span className="truncate text-sm font-medium text-text">{todo.title}</span>
                  {todo.is_overdue ? (
                    <Badge variant="danger">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      Overdue
                    </Badge>
                  ) : null}
                  {todo.source_issue_id ? (
                    <Badge variant="info" appearance="subtle" className="max-w-xs truncate">
                      <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {todo.source_issue_title ?? todo.source_issue_id.toUpperCase()}
                      </span>
                    </Badge>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center gap-2 pl-6 text-xs text-text-subtle sm:pl-0">
                <Avatar name={todo.owner_name} seed={todo.owner_id} size="xs" />
                <span className="truncate">{todo.owner_name}</span>
              </div>

              <div
                className={cn(
                  "pl-6 text-xs font-medium tabular-nums sm:pl-0 sm:text-right",
                  todo.is_overdue ? "text-danger-text" : "text-text-subtle",
                )}
              >
                {todo.due_date}
              </div>

              <div className="flex justify-start pl-6 sm:justify-end sm:pl-0">
                {todo.is_overdue ? (
                  todo.unsolved_issue_id ? (
                    <Badge
                      variant="danger"
                      appearance="subtle"
                      title={`Linked to unsolved Issue ${todo.unsolved_issue_id}`}
                    >
                      <Link2 className="h-3 w-3" aria-hidden="true" />
                      Issue
                    </Badge>
                  ) : !readOnly ? (
                    <Button
                      size="compact"
                      variant="outline"
                      disabled={
                        makeIssueMutation.isPending && makeIssueMutation.variables === todo.id
                      }
                      onClick={() => makeIssueMutation.mutate(todo.id)}
                      className="border-danger-lozenge text-danger-text hover:bg-danger hover:text-text-inverse"
                    >
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      Make Issue
                    </Button>
                  ) : null
                ) : null}
              </div>
            </li>
          ))
        )}
      </ul>

      {/* Collapsible Completed To-Dos */}
      <div className="border-t border-border bg-surface-sunken px-4 py-2.5">
        <button
          type="button"
          onClick={() => setShowCompleted((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-subtle transition-colors hover:text-text"
        >
          {showCompleted ? (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Completed To-Dos ({doneItems.length})
        </button>

        {showCompleted ? (
          <ul className="mt-2.5 space-y-1.5">
            {doneItems.map((todo) => (
              <li
                key={todo.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-surface px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={readOnly || toggleMutation.isPending}
                    aria-label={`Undo "${todo.title}"`}
                    onClick={() => toggleMutation.mutate({ todoId: todo.id, done: false })}
                    className={cn(
                      "shrink-0 text-success",
                      !readOnly && "hover:opacity-75",
                      readOnly && "cursor-not-allowed opacity-50",
                    )}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="font-medium text-text line-through opacity-75">
                    {todo.title}
                  </span>
                  {todo.source_issue_id ? (
                    <Badge variant="info" appearance="subtle" className="max-w-xs truncate">
                      <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {todo.source_issue_title ?? todo.source_issue_id.toUpperCase()}
                      </span>
                    </Badge>
                  ) : null}
                  <span className="text-text-subtlest tabular-nums">
                    {todo.owner_name} · Due {todo.due_date}
                    {todo.done_at ? ` · Done ${formatCompanyDateTime(todo.done_at)}` : ""}
                  </span>
                </div>
                <Badge variant="success">Done</Badge>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}
